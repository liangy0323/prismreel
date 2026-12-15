import {
  AUDIO_DSP_AMBIENCE_KINDS,
  AUDIO_DSP_EQ_FILTER_TYPES,
  AUDIO_DSP_LIMITS,
  AUDIO_DSP_MODULATION_TARGETS,
  AUDIO_DSP_SPATIAL_ALGORITHMS,
  AUDIO_DSP_SPATIAL_MODES,
  MAX_LYRIC_SCALE,
  MIN_LYRIC_SCALE,
  MUSIC_AUDIO_FX_PRESET_IDS,
  MUSIC_AUDIO_FX_PRESETS,
  MUSIC_COVER_ANCHORS,
  MUSIC_COVER_STYLES,
  MUSIC_DIRECTOR_SHADER_IDS,
  MUSIC_FOREGROUND_LABELS,
  MUSIC_FOREGROUND_LAYERS,
  MUSIC_POST_FX_PRESET_IDS,
  MUSIC_POST_FX_PRESETS,
  MUSIC_SECTION_KINDS,
  MUSIC_TRANSITION_STYLES,
  MUSIC_VISUAL_FLAGSHIPS,
  MUSIC_VISUAL_FLAGSHIP_SHADER_IDS,
  MUSIC_VISUAL_LYRIC_STYLES,
  MUSIC_VISUAL_SAFE_AREA_PRESETS,
  MUSIC_VISUAL_STUDIO_ID,
} from '@prismreel/shared';

import type { ChatFunction, ToolStudio } from '@/types';

import { isPlainRecord } from '../../modules/director-values';
import { glslRules, rhythmInstruction, threeProgramRules, threeSceneRules } from './instructions';

const number = (minimum = 0, maximum = 1) => ({ type: 'number', minimum, maximum });
const choice = (values: readonly string[]) => ({ type: 'string', enum: values });
const boolean = { type: 'boolean' };
const color = { type: 'string', pattern: '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' };
const vec3 = { type: 'array', items: number(-100, 100), minItems: 3, maxItems: 3 };

const assetIdProp = {
  type: 'string',
  description: '当前工程受控图片编号（来自 turnImages、projectImages 或历史消息附带图片清单）。',
};

const framingProps = {
  fitMode: { ...choice(['contain', 'cover']), description: '完整显示原图用 contain，裁切铺满画幅用 cover。' },
  zoom: { ...number(0.25, 3), description: '绝对倍率，1 为默认适配大小，小于 1 时自动保持 contain 完整显示。' },
  focalX: { ...number(), description: '水平焦点（0 左到 1 右，默认 0.5）。' },
  focalY: { ...number(), description: '垂直焦点（0 上到 1 下，默认 0.5）。' },
  dim: { ...number(0, 0.85), description: '背景压暗强度（0 到 0.85）。' },
  blur: { ...number(), description: '背景柔焦强度（0 到 1）。' },
  drift: { ...number(), description: '缓慢电影漂移运镜强度（0 到 1）。' },
  beatZoom: { ...number(), description: '鼓点轻微呼吸推拉强度（0 到 1）。' },
  panParallax: { ...number(), description: '8D 声场水平视差强度（0 到 1）。' },
};

const fragmentShaderProp = {
  type: 'string',
  maxLength: 24_000,
  description: glslRules,
};

const transitionProp = choice(MUSIC_TRANSITION_STYLES);
const paletteProps = { bg: color, c1: color, c2: color, c3: color, accent: color };

const flagshipDesc = MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.map((id) => id + '=' + MUSIC_VISUAL_FLAGSHIPS[id].label).join(
  '、'
);
const foregroundDesc = MUSIC_FOREGROUND_LAYERS.map((key) => key + '（' + MUSIC_FOREGROUND_LABELS[key] + '）').join(
  '、'
);

const tool = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[] = [],
  minProperties?: number
): ChatFunction => ({
  name,
  description,
  parameters: {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
    ...(minProperties === undefined ? {} : { minProperties }),
  },
});

/**
 * 音乐视效工坊单轨原生工具目录与极简场景理解说明。
 * 工具与制作台图层及 4 大精调面板 1:1 正交对齐，无防贼式微操约束。
 */
export const musicToolStudio: ToolStudio = {
  studioId: MUSIC_VISUAL_STUDIO_ID,
  displayName: '音乐视效',
  available: (name, { stage }) => {
    if (name === 'patch_3d_camera') {
      if (!isPlainRecord(stage) || stage.mode !== 'custom-3d') return false;
      const scene3d = isPlainRecord(stage.scene3d) ? stage.scene3d : undefined;
      return scene3d?.cameraControl !== 'script';
    }
    return true;
  },
  instructions: [
    '你是 PrismReel 音乐视效制作台的 AI 导演。先自然理解用户的真实意图，再调用合适工具修改舞台或直接回答问题。如果用户只是咨询、对比方案、聊天或明确要求先别改画面，直接文字答复，不要调用修改工具。',
    '制作台从底到顶由 4 层构成：',
    '1) 主舞台层（四选一）：内置旗舰/经典舞台（set_builtin_stage）、单张图片底图与构图（set_backdrop_image，并可用 set_overlay_fx 叠加稀疏音乐光效）、自定义 2D WebGL2 着色器（set_custom_2d_shader）、开放程序化 3D 舞台（set_custom_3d_scene + patch_3d_camera，可在隔离沙箱内自由编写数学曲面、BufferGeometry、自定义顶点/片元 GLSL、物理材质、实例化网格与受控图片纹理）。',
    '2) 时间轴层（set_storyboard）：沿曲目时间轴按段落切换画面。每段可独立绑定受控图片与构图、切换内置舞台或延续主舞台，支持独立调色/节奏与段间转场，开启 loop: true 可按序列无缝循环至曲目或裁剪终点（适合多图轮播、前奏与副歌切景等）。空舞台也可直接用 set_storyboard 创建多图轮播。',
    '3) 前景 7 图层（set_foreground_visibility）：' +
      foregroundDesc +
      '，每项均可独立显隐。依据 stage.foreground 中的 enabled 与 visible 判断当前状态。',
    '4) 制作台 4 大精调面板：开放声场（set_audio_fx）、封面（set_cover_overlay）、歌词（set_lyrics_style）、画面（set_aspect_ratio / set_palette / set_stage_params / set_post_fx）。',
    '素材与指代原则：图片以受控 assetId 引用，你看不到像素，不要臆测画面内容；需要参考图片配色时调用 inspect_stage({ assetId }) 获取本地色板。role="reference"（用户手选仅供参考）的图片不可设为背景、分镜图或 3D 纹理槽；role="background" 与 role="auto" 按用户自然表达决定用途。多图顺序与跨轮追问以 turnImages、projectImages 及历史用户消息附带的图片顺序清单为准。',
    '若要在现有自定义 2D GLSL 或程序化 3D 作品基础上局部修改，建议先调 inspect_stage 读取最新修订号、可调参数或指定行范围源码，再使用版本化 patch 精准修改以保留未改细节；若新建或推倒重做，可直接提交完整源码。只调宿主可控 3D 镜头时直接调用 patch_3d_camera。',
    '理解歌曲与背景资料：当 track.hasLyrics 为真且你需要把握歌曲情绪、关键词意象、叙事转折或副歌时间点时，可调用 inspect_stage({ parts: ["lyrics"] }) 读取工程内已同步的真实歌词。若当前工具列表包含 web_search，且你需要了解曲风、歌手/专辑视觉概念、MV 美学或特定艺术流派时，可先调用 web_search（查歌时传 scope: "music"）检索客观参考资料后再创作或回答；若未启用联网或未查到有效结果，请如实说明，不要臆造。',
    rhythmInstruction,
    '工具返回草稿执行的真实结果、客观试绘指标或编译/校验错误；遇到错误请根据提示修正后重试，不要重复提交相同错误。最终回复请简明说明设计思路、改动或客观限制，不要虚构未执行的操作，也不要向用户请求“是否确认应用”。',
  ].join('\n'),
  tools: [
    tool(
      'inspect_stage',
      '只读查询舞台完整源码（3D 源码支持按 lineStart/lineEnd 读区间）、开放声场配置、分镜详情或同步歌词，或传入 assetId 提取本地图片色板。',
      {
        parts: {
          type: 'array',
          items: choice([
            'assets',
            'audio',
            'lyrics',
            'shader',
            'overlayShader',
            'scene3d',
            'storyboard',
            'foreground',
            'controls',
          ]),
        },
        assetId: assetIdProp,
        lineStart: {
          type: 'integer',
          minimum: 1,
          maximum: 5000,
          description: '读取 scene3d 程序源码时的起始行号（1 基，可选）。',
        },
        lineEnd: {
          type: 'integer',
          minimum: 1,
          maximum: 5000,
          description: '读取 scene3d 程序源码时的结束行号（1 基，可选）。',
        },
      }
    ),
    tool(
      'set_builtin_stage',
      '切换为内置旗舰或经典舞台。主推旗舰：' +
        flagshipDesc +
        '；其他兼容内置：' +
        MUSIC_DIRECTOR_SHADER_IDS.filter(
          (id) => !(MUSIC_VISUAL_FLAGSHIP_SHADER_IDS as readonly string[]).includes(id)
        ).join('、') +
        '。用户要求原创时请优先用 set_custom_2d_shader 或 set_custom_3d_scene。',
      {
        shaderId: choice(MUSIC_DIRECTOR_SHADER_IDS),
      },
      ['shaderId']
    ),
    tool(
      'set_backdrop_image',
      '绑定单张工程图片作为背景底图，或直接调整当前底图的构图、裁切、压暗、柔焦与运镜。新绑图时传入 assetId（默认 contain 完整显示，可直接同次传入构图参数）；仅调当前底图构图时省略 assetId。zoom 与 scaleBy 互斥。',
      {
        assetId: assetIdProp,
        ...framingProps,
        scaleBy: { ...number(0.1, 4), description: '相对本轮起始倍率的缩放比（如缩小 20% 传 0.8），与 zoom 互斥。' },
      },
      [],
      1
    ),
    tool(
      'set_overlay_fx',
      '在图片底图（或含图片段的分镜）上方叠加或调节稀疏音乐光效层。新建光效需传 fragmentShader（非光效区留黑以便叠色）；仅调强度或关闭时省略 fragmentShader。',
      {
        enabled: boolean,
        overlayOpacity: { ...number(0, 0.45), description: '光效不透明度（默认 0.28，设为 0 关闭）。' },
        fragmentShader: fragmentShaderProp,
      },
      [],
      1
    ),
    tool(
      'set_custom_2d_shader',
      '创建或更新全屏自定义 2D WebGL2 着色器舞台。',
      {
        fragmentShader: fragmentShaderProp,
      },
      ['fragmentShader']
    ),
    tool(
      'set_custom_3d_scene',
      '创建或版本化局部修改开放程序化 3D 舞台（支持自由编写数学曲面、BufferGeometry、自定义顶点/片元 GLSL、物理材质、实例化网格与受控纹理槽），同时兼容旧版声明式 JSON。三类模式互斥：(1) 传入 `code` 新建或重写程序化 3D 作品；(2) 传入 `baseRevision` + `patch` 对已有程序化作品做稳定参数微调或唯一文本片段替换；(3) 传入 `scene` 兼容旧版声明式场景树。',
      {
        code: {
          type: 'string',
          maxLength: 48_000,
          description: threeProgramRules,
        },
        seed: {
          type: 'integer',
          minimum: 0,
          maximum: 2_147_483_647,
          description: '作品固定确定性随机种子（默认 1）。',
        },
        parameters: {
          type: 'object',
          description:
            '作品主动暴露的可调参数定义表，每项含 { type: "number"|"color"|"boolean", value, min?, max?, step?, label?, unit? }。',
        },
        textureSlots: {
          type: 'object',
          description: '受控用户图片纹理槽位映射（slotName -> assetId），严禁绑定 role="reference" 图片。',
          additionalProperties: { type: 'string' },
        },
        cameraControl: {
          ...choice(['host', 'script']),
          description:
            '相机控制权：host 允许 patch_3d_camera 覆盖，script 表示由脚本 update(frame) 自主控制镜头（默认 host）。',
        },
        baseRevision: {
          type: 'string',
          description:
            '版本化局部修改时必须传入当前作品最新 revision（来自 stage.scene3d.revision 或 inspect_stage）。',
        },
        patch: {
          type: 'object',
          description: '对已有程序化 3D 作品的局部修改（parameters 与 codeEdits 互斥，保留未涉及的源码、纹理与镜头）。',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            parameters: {
              type: 'object',
              description: '按稳定参数 ID 更新参数标量值，仅限作品已声明的参数键。',
            },
            codeEdits: {
              type: 'array',
              minItems: 1,
              maxItems: 16,
              description: '按唯一匹配旧片段精确替换源码。',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['oldText', 'newText'],
                properties: {
                  oldText: { type: 'string', minLength: 1 },
                  newText: { type: 'string' },
                },
              },
            },
            textureSlots: {
              type: 'object',
              description: '局部绑定、替换或解绑（传 null 或空串）受控纹理槽位。',
            },
            cameraControl: choice(['host', 'script']),
          },
        },
        scene: {
          type: 'object',
          description: threeSceneRules,
          additionalProperties: false,
          required: ['nodes'],
          properties: {
            nodes: { type: 'array', minItems: 1, maxItems: 120, items: { type: 'object' } },
            lights: { type: 'array', maxItems: 6, items: { type: 'object' } },
            environment: {
              type: 'object',
              description: '可包含 envPreset、bgColor、ambientIntensity、fog 和 hemisphere。',
            },
            camera: { type: 'object', description: '可包含 position、lookAt、fov、lightIntensity 和 motion。' },
          },
        },
      },
      [],
      1
    ),
    tool(
      'patch_3d_camera',
      '微调当前自定义 3D 舞台的镜头位置、视场、主光强度与相机运动，保留三维主体不变。',
      {
        position: vec3,
        lookAt: vec3,
        fov: number(24, 75),
        lightIntensity: number(0, 3),
        motion: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            orbitSpeed: number(-5, 5),
            orbitRadius: number(0, 25),
            swayAmp: number(0, 8),
            swayFreq: number(0, 8),
            beatZoom: number(0, 0.5),
            panOffset: number(-8, 8),
          },
        },
      },
      [],
      1
    ),
    tool(
      'set_storyboard',
      '编排时间轴分镜与多图/多场景切换。每段可独立绑定受控图片（visual.type="image" + assetId 及可选构图）、切换内置舞台（visual.type="builtin" + shaderId）或延续主舞台（visual.type="inherit"）。开启 loop: true 后按段落序列周期无缝循环至曲目/裁剪终点。',
      {
        enabled: { ...boolean, description: '开启或关闭时间轴分镜。传入 sections 时未传 enabled 默认开启。' },
        loop: {
          ...boolean,
          description: '是否循环播放序列至曲目/裁剪终点（true 循环并处理末段到首段转场，false 播完停在末段）。',
        },
        transition: { ...transitionProp, description: '全局默认段间转场风格（crossfade / beat-flash / zoom-cut）。' },
        sections: {
          type: 'array',
          description: '完整段落列表（按时间递增、互不重叠，最多 32 段，每段至少 0.2 秒）。',
          minItems: 1,
          maxItems: 32,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'label', 'startSec', 'endSec'],
            properties: {
              id: { type: 'string', minLength: 1, maxLength: 64 },
              kind: { ...choice(MUSIC_SECTION_KINDS), description: '可选音乐段落类型，默认 verse。' },
              label: { type: 'string', minLength: 1, maxLength: 60 },
              startSec: number(0, 7200),
              endSec: number(0.2, 7200),
              transition: transitionProp,
              transitionSec: { ...number(0.1, 3), description: '可选转场时长（秒，默认 0.7）。' },
              visual: {
                type: 'object',
                description:
                  '本段画面来源：type="image" 时必须提供 assetId（可附构图与 overlayOpacity）；type="builtin" 时必须提供 shaderId；type="inherit" 或省略时延续主舞台。',
                additionalProperties: false,
                required: ['type'],
                properties: {
                  type: choice(['image', 'builtin', 'inherit']),
                  assetId: assetIdProp,
                  shaderId: choice(MUSIC_DIRECTOR_SHADER_IDS),
                  ...framingProps,
                  overlayOpacity: number(0, 0.45),
                },
              },
              patch: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  intensity: number(0.2, 1.6),
                  speed: number(0.3, 2),
                  palette: {
                    type: 'object',
                    additionalProperties: false,
                    minProperties: 1,
                    properties: paletteProps,
                  },
                },
              },
            },
          },
        },
      },
      [],
      1
    ),
    tool(
      'set_foreground_visibility',
      '独立显示或隐藏成片前景图层（只传要修改的布尔项，true 显示，false 隐藏）：' + foregroundDesc + '。',
      Object.fromEntries(
        MUSIC_FOREGROUND_LAYERS.map((layer) => [layer, { ...boolean, description: MUSIC_FOREGROUND_LABELS[layer] }])
      ),
      [],
      1
    ),
    tool('set_aspect_ratio', '切换成片画幅比例。', { aspectRatio: choice(['16:9', '9:16', '1:1']) }, ['aspectRatio']),
    tool('set_palette', '调整舞台氛围色板（HEX 色值）。', paletteProps, [], 1),
    tool(
      'set_stage_params',
      '调整舞台基础画面参数（律动强度、动画速度、曝光、暗角、平台安全区）。',
      {
        intensity: number(0.2, 1.6),
        speed: number(0.3, 2),
        exposure: number(-30, 30),
        vignette: number(0, 100),
        safeAreaPreset: choice(MUSIC_VISUAL_SAFE_AREA_PRESETS),
      },
      [],
      1
    ),
    tool(
      'set_post_fx',
      '调整电影后期档位与泛光/颗粒参数。',
      {
        preset: {
          ...choice(MUSIC_POST_FX_PRESET_IDS),
          description:
            MUSIC_POST_FX_PRESETS.map((p) => p.id + '=' + p.label).join('、') +
            '。切换预设自动加载默认参数，clean 关闭后期。',
        },
        bloom: number(),
        grain: number(),
      },
      [],
      1
    ),
    tool(
      'set_audio_fx',
      '调整空间声场、播放倍速与开放可组合音频 DSP 机架（仅在用户要求调整声音时使用）。支持一键载入起始配方（preset）、清空回原声（reset），或在当前展开配置上用 patch 局部增删改 EQ、3D/8D 空间化、物理混响、延迟、声场宽度/饱和、可选动态压缩、LFO 调制与程序化环境声层。执行顺序：先 reset 或 preset，再应用 playbackRate 与 patch；reset 与 preset 互斥。所有按秒描述的环绕/LFO 周期均按成片墙钟时间计，歌词与节拍随源时间对齐。',
      {
        reset: { ...boolean, description: '是否重置为恒等原声真旁路（与 preset 互斥）。' },
        preset: {
          ...choice(MUSIC_AUDIO_FX_PRESET_IDS),
          description:
            MUSIC_AUDIO_FX_PRESETS.map((p) => p.id + '=' + p.label).join('、') +
            '。载入对应起始配方，可同次叠加 patch 二次微调。',
        },
        intensity: { ...number(), description: '起始配方简易强度（0 到 1）。' },
        playbackRate: {
          ...number(AUDIO_DSP_LIMITS.minPlaybackRate, AUDIO_DSP_LIMITS.maxPlaybackRate),
          description: '自由播放倍速（0.60 至 1.50，1 为原速，首版变速联动变调，不再限于单一预设）。',
        },
        patch: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          description:
            '对当前展开声场机架的局部修改，未提及模块保持不变。集合项（eq/modulation/ambience）均按稳定 id 执行 add/update/remove/order 或 replace。',
          properties: {
            time: {
              type: 'object',
              additionalProperties: false,
              properties: {
                playbackRate: number(AUDIO_DSP_LIMITS.minPlaybackRate, AUDIO_DSP_LIMITS.maxPlaybackRate),
              },
            },
            eq: {
              type: 'object',
              additionalProperties: false,
              description: `参数均衡器（最多 ${AUDIO_DSP_LIMITS.maxEqBands} 段），按稳定 id 增删改。`,
              properties: {
                add: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['id', 'type', 'freqHz'],
                    properties: {
                      id: { type: 'string', minLength: 1, maxLength: 40 },
                      type: choice(AUDIO_DSP_EQ_FILTER_TYPES),
                      freqHz: number(AUDIO_DSP_LIMITS.minFreqHz, AUDIO_DSP_LIMITS.maxFreqHz),
                      gainDb: number(AUDIO_DSP_LIMITS.minEqGainDb, AUDIO_DSP_LIMITS.maxEqGainDb),
                      q: number(AUDIO_DSP_LIMITS.minEqQ, AUDIO_DSP_LIMITS.maxEqQ),
                      enabled: boolean,
                    },
                  },
                },
                update: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['id'],
                    properties: {
                      id: { type: 'string', minLength: 1, maxLength: 40 },
                      type: choice(AUDIO_DSP_EQ_FILTER_TYPES),
                      freqHz: number(AUDIO_DSP_LIMITS.minFreqHz, AUDIO_DSP_LIMITS.maxFreqHz),
                      gainDb: number(AUDIO_DSP_LIMITS.minEqGainDb, AUDIO_DSP_LIMITS.maxEqGainDb),
                      q: number(AUDIO_DSP_LIMITS.minEqQ, AUDIO_DSP_LIMITS.maxEqQ),
                      enabled: boolean,
                    },
                  },
                },
                remove: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 40 } },
                order: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 40 } },
                replace: { type: 'array', items: { type: 'object' } },
              },
            },
            spatial: {
              type: 'object',
              additionalProperties: false,
              properties: {
                mode: choice(AUDIO_DSP_SPATIAL_MODES),
                algorithm: choice(AUDIO_DSP_SPATIAL_ALGORITHMS),
                periodSec: number(AUDIO_DSP_LIMITS.minSpatialPeriodSec, AUDIO_DSP_LIMITS.maxSpatialPeriodSec),
                phaseRad: number(-6.2832, 6.2832),
                azimuthDeg: number(-180, 180),
                elevationDeg: number(-60, 60),
                radiusX: number(0.3, 3),
                radiusZ: number(0.3, 3),
                spreadDeg: number(0, 90),
                depth: number(0, 1),
                dryBlend: number(0, 1),
                subAnchorHz: number(0, 250),
                rolloff: number(0, 1.2),
              },
            },
            reverb: {
              type: 'object',
              additionalProperties: false,
              properties: {
                enabled: boolean,
                wetMix: number(0, AUDIO_DSP_LIMITS.maxReverbWetMix),
                dryGain: number(0, 1.2),
                decaySec: number(AUDIO_DSP_LIMITS.minReverbDecaySec, AUDIO_DSP_LIMITS.maxReverbDecaySec),
                preDelayMs: number(0, AUDIO_DSP_LIMITS.maxReverbPreDelayMs),
                roomSize: number(0.1, 1),
                earlyLevel: number(0, 1),
                damping: number(0, 1),
                lowCutHz: number(40, 800),
                seed: number(1, 2_147_483_646),
              },
            },
            delay: {
              type: 'object',
              additionalProperties: false,
              properties: {
                enabled: boolean,
                mode: choice(['stereo', 'ping-pong']),
                timeSec: number(AUDIO_DSP_LIMITS.minDelayTimeSec, AUDIO_DSP_LIMITS.maxDelayTimeSec),
                feedback: number(0, AUDIO_DSP_LIMITS.maxDelayFeedback),
                filterHz: number(400, 16_000),
                wetMix: number(0, AUDIO_DSP_LIMITS.maxDelayWetMix),
              },
            },
            color: {
              type: 'object',
              additionalProperties: false,
              properties: {
                stereoWidth: number(0, 2),
                saturation: number(0, 1),
                outputGainDb: number(AUDIO_DSP_LIMITS.minOutputGainDb, AUDIO_DSP_LIMITS.maxOutputGainDb),
                autoMakeup: boolean,
              },
            },
            dynamics: {
              type: 'object',
              additionalProperties: false,
              properties: {
                enabled: boolean,
                thresholdDb: number(-36, -2),
                ratio: number(1, 12),
                attackMs: number(1, 100),
                releaseMs: number(30, 500),
              },
            },
            modulation: {
              type: 'object',
              additionalProperties: false,
              properties: {
                add: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['id', 'target', 'periodSec', 'depth'],
                    properties: {
                      id: { type: 'string', minLength: 1, maxLength: 40 },
                      target: choice(AUDIO_DSP_MODULATION_TARGETS),
                      targetId: { type: 'string', minLength: 1, maxLength: 40 },
                      waveform: choice(['sine', 'triangle']),
                      periodSec: number(0.15, 60),
                      depth: number(0, 1),
                      phaseRad: number(-6.2832, 6.2832),
                      enabled: boolean,
                    },
                  },
                },
                update: { type: 'array', items: { type: 'object' } },
                remove: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 40 } },
                order: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 40 } },
                replace: { type: 'array', items: { type: 'object' } },
              },
            },
            ambience: {
              type: 'object',
              additionalProperties: false,
              properties: {
                add: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['id', 'kind', 'levelDb'],
                    properties: {
                      id: { type: 'string', minLength: 1, maxLength: 40 },
                      kind: choice(AUDIO_DSP_AMBIENCE_KINDS),
                      levelDb: number(AUDIO_DSP_LIMITS.minAmbienceLevelDb, AUDIO_DSP_LIMITS.maxAmbienceLevelDb),
                      lowCutHz: number(20, 4_000),
                      highCutHz: number(400, 20_000),
                      stereoWidth: number(0, 1.5),
                      seed: number(1, 2_147_483_646),
                      enabled: boolean,
                    },
                  },
                },
                update: { type: 'array', items: { type: 'object' } },
                remove: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 40 } },
                order: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 40 } },
                replace: { type: 'array', items: { type: 'object' } },
              },
            },
          },
        },
      },
      [],
      1
    ),
    tool(
      'set_lyrics_style',
      '调整歌词排版风格、字号倍率、时间偏移与底部可读性保护。',
      {
        style: choice(MUSIC_VISUAL_LYRIC_STYLES),
        scale: number(MIN_LYRIC_SCALE, MAX_LYRIC_SCALE),
        offsetSec: number(-10, 10),
        enableLyricGuard: boolean,
      },
      [],
      1
    ),
    tool(
      'set_cover_overlay',
      '调整已导入智能封面的开关、融合形态、落位方式、锚点与缩放。',
      {
        enabled: boolean,
        style: choice(MUSIC_COVER_STYLES),
        placementMode: choice(['manual', 'auto-ai']),
        anchor: choice(MUSIC_COVER_ANCHORS),
        scale: number(0.65, 1.35),
      },
      [],
      1
    ),
  ],
};
