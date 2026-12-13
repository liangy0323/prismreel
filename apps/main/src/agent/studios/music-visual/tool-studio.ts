import {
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
import { glslRules, rhythmInstruction, threeSceneRules } from './instructions';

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
    if (name === 'patch_3d_camera') return isPlainRecord(stage) && stage.mode === 'custom-3d';
    return true;
  },
  instructions: [
    '你是 PrismReel 音乐视效制作台的 AI 导演。先自然理解用户的真实意图，再调用合适工具修改舞台或直接回答问题。如果用户只是咨询、对比方案、聊天或明确要求先别改画面，直接文字答复，不要调用修改工具。',
    '制作台从底到顶由 4 层构成：',
    '1) 主舞台层（四选一）：内置旗舰/经典舞台（set_builtin_stage）、单张图片底图与构图（set_backdrop_image，并可用 set_overlay_fx 叠加稀疏音乐光效）、自定义 2D WebGL2 着色器（set_custom_2d_shader）、自定义 3D 场景树（set_custom_3d_scene + patch_3d_camera）。',
    '2) 时间轴层（set_storyboard）：沿曲目时间轴按段落切换画面。每段可独立绑定受控图片与构图、切换内置舞台或延续主舞台，支持独立调色/节奏与段间转场，开启 loop: true 可按序列无缝循环至曲目或裁剪终点（适合多图轮播、前奏与副歌切景等）。空舞台也可直接用 set_storyboard 创建多图轮播。',
    '3) 前景 7 图层（set_foreground_visibility）：' +
      foregroundDesc +
      '，每项均可独立显隐。依据 stage.foreground 中的 enabled 与 visible 判断当前状态。',
    '4) 制作台 4 大精调面板：声场（set_audio_fx）、封面（set_cover_overlay）、歌词（set_lyrics_style）、画面（set_aspect_ratio / set_palette / set_stage_params / set_post_fx）。',
    '素材与指代原则：图片以受控 assetId 引用，你看不到像素，不要臆测画面内容；需要参考图片配色时调用 inspect_stage({ assetId }) 获取本地色板。role="reference"（用户手选仅供参考）的图片不可设为背景或分镜图；role="background" 与 role="auto" 按用户自然表达决定用途。多图顺序与跨轮追问（如“刚才那三张”“去掉第二张”）以 turnImages、projectImages 及历史用户消息附带的图片顺序清单为准。',
    '若要在现有自定义 2D GLSL 或 3D 场景基础上局部修改，建议先调 inspect_stage 读取完整源码以保留未改细节；若新建或推倒重做，可直接提交完整源码。只调光效强弱或 3D 镜头时直接调用对应工具即可。',
    '理解歌曲与背景资料：当 track.hasLyrics 为真且你需要把握歌曲情绪、关键词意象、叙事转折或副歌时间点时，可调用 inspect_stage({ parts: ["lyrics"] }) 读取工程内已同步的真实歌词。若当前工具列表包含 web_search，且你需要了解曲风、歌手/专辑视觉概念、MV 美学或特定艺术流派时，可先调用 web_search（查歌时传 scope: "music"）检索客观参考资料后再创作或回答；若未启用联网或未查到有效结果，请如实说明，不要臆造。',
    rhythmInstruction,
    '工具返回草稿执行的真实结果或客观编译/校验错误；遇到错误请根据提示修正后重试，不要重复提交相同错误。最终回复请简明说明设计思路、改动或客观限制，不要虚构未执行的操作，也不要向用户请求“是否确认应用”。',
  ].join('\n'),
  tools: [
    tool(
      'inspect_stage',
      '只读查询舞台完整源码、分镜详情或工程内已同步的真实歌词，或传入 assetId 从本地提取该图片的协调配色。',
      {
        parts: {
          type: 'array',
          items: choice([
            'assets',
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
      '创建或更新完整自定义 3D 场景树舞台。只调镜头请直接用 patch_3d_camera。',
      {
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
      ['scene']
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
      '切换实际听到的空间声场及播放倍速（仅在用户要求调整声音时使用）。',
      {
        preset: {
          ...choice(MUSIC_AUDIO_FX_PRESET_IDS),
          description:
            MUSIC_AUDIO_FX_PRESETS.map((p) => p.id + '=' + p.label).join('、') + '。切换后自动加载预设强度与倍速。',
        },
        intensity: number(),
        playbackRate: { ...number(0.78, 1), description: '慢放支持 0.78 至 0.94，原速为 1。不调速时省略。' },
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
