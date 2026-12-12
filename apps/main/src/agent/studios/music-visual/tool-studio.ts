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
  MUSIC_VISUAL_LYRIC_STYLES,
  MUSIC_VISUAL_SAFE_AREA_PRESETS,
  MUSIC_VISUAL_STUDIO_ID,
} from '@prismreel/shared';

import type { ChatFunction, ToolStudio } from '@/types';
import { isNonBlankString, isPlainRecord } from '../../modules/director-values';
import { rhythmInstruction, threeSceneSpec } from './instructions';
import { musicTools } from './tools';

const number = (minimum = 0, maximum = 1) => ({ type: 'number', minimum, maximum });
const choice = (values: readonly string[]) => ({ type: 'string', enum: values });
const boolean = { type: 'boolean' };
const color = { type: 'string', pattern: '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' };
const position = { type: 'array', items: number(-100, 100), minItems: 3, maxItems: 3 };
const framing = {
  fitMode: { ...choice(['contain', 'cover']), description: '完整展示用 contain，裁切铺满用 cover。' },
  zoom: { ...number(0.25, 3), description: '绝对倍率，1 为原始适配大小，小于 1 时使用 contain。' },
  focalX: number(),
  focalY: number(),
  dim: number(0, 0.85),
  blur: number(),
  drift: number(),
  beatZoom: number(),
  panParallax: number(),
};
const assetId = { type: 'string', description: '从 turnImages 或 projectImages 选择本工程的图片编号。' };
const fragmentShader = { type: 'string', maxLength: 24_000, description: '完整 GLSL ES 3.00 片段源码，不带围栏。' };
const replaceCurrentImage = { ...boolean, description: '仅存在图片底图且用户明确要求替换时设为 true。' };
const transition = choice(MUSIC_TRANSITION_STYLES);
const dynamics = { intensity: number(0.2, 1.6), speed: number(0.3, 2) };

/**
 * 复用场景格式和构图约束，原生调用直接传对象，省略兼容协议的代码围栏约定和示例。
 */
const sceneRules = threeSceneSpec
  .split('。')
  .filter((sentence) => !sentence.includes('key=scene') && !sentence.includes('示例'))
  .join('。');

const tool = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[] = []
): ChatFunction => ({
  name,
  description,
  parameters: { type: 'object', properties, required, additionalProperties: false },
});

/**
 * 与兼容协议共用动作名和职责，数值及枚举边界与舞台执行器一致。局部调整至少要给出一个字段。
 */
const control = (name: keyof typeof musicTools, properties: Record<string, unknown>, required?: string[]) => {
  const declaration = tool(name, musicTools[name].description, properties, required);
  declaration.parameters.minProperties = 1;
  return declaration;
};

/**
 * 各场景共用的前景与舞台控件。镜头仅对可编辑的自定义三维舞台开放。
 */
const stageControls = [
  control(
    'set_foreground_visibility',
    Object.fromEntries(
      MUSIC_FOREGROUND_LAYERS.map((layer) => [layer, { ...boolean, description: MUSIC_FOREGROUND_LABELS[layer] }])
    )
  ),
  control('set_aspect_ratio', { aspectRatio: choice(['16:9', '9:16', '1:1']) }, ['aspectRatio']),
  control('set_stage_params', {
    ...dynamics,
    exposure: number(-30, 30),
    vignette: number(0, 100),
    safeAreaPreset: choice(MUSIC_VISUAL_SAFE_AREA_PRESETS),
  }),
  control('set_palette', { bg: color, c1: color, c2: color, c3: color, accent: color }),
  control('set_post_fx', {
    preset: {
      ...choice(MUSIC_POST_FX_PRESET_IDS),
      description:
        MUSIC_POST_FX_PRESETS.map((p) => p.id + '=' + p.label).join('、') +
        '。切换预设自动加载默认参数，clean 关闭后期。',
    },
    bloom: number(),
    grain: number(),
  }),
  control('set_audio_fx', {
    preset: {
      ...choice(MUSIC_AUDIO_FX_PRESET_IDS),
      description:
        MUSIC_AUDIO_FX_PRESETS.map((p) => p.id + '=' + p.label).join('、') + '。切换后自动加载预设强度与倍速。',
    },
    intensity: number(),
    playbackRate: { ...number(0.78, 1), description: '慢放支持 0.78 至 0.94，原速为 1。不需要调速时省略。' },
  }),
  control('set_lyrics_style', {
    style: choice(MUSIC_VISUAL_LYRIC_STYLES),
    scale: number(MIN_LYRIC_SCALE, MAX_LYRIC_SCALE),
    offsetSec: number(-10, 10),
    enableLyricGuard: boolean,
  }),
  control('set_cover_overlay', {
    enabled: boolean,
    style: choice(MUSIC_COVER_STYLES),
    placementMode: choice(['manual', 'auto-ai']),
    anchor: choice(MUSIC_COVER_ANCHORS),
    scale: number(0.65, 1.35),
  }),
  control('set_storyboard', {
    enabled: boolean,
    transition,
    sections: {
      type: 'array',
      description: '完整替换分镜。段落编号唯一，按时间顺序排列，互不重叠，每段至少 0.05 秒。',
      maxItems: 16,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'kind', 'label', 'startSec', 'endSec', 'transition'],
        properties: {
          id: { type: 'string', minLength: 1 },
          kind: choice(MUSIC_SECTION_KINDS),
          label: { type: 'string', maxLength: 60 },
          startSec: number(0, 7200),
          endSec: number(0.05, 7200),
          transition,
          patch: { type: 'object', additionalProperties: false, properties: dynamics },
        },
      },
    },
  }),
  control('patch_3d_camera', {
    position,
    lookAt: position,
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
  }),
];

/**
 * 按本轮开始时舞台上的可编辑对象选择工具，空舞台同样可以设置前景。
 */
export const musicToolStudio: ToolStudio = {
  studioId: MUSIC_VISUAL_STUDIO_ID,
  // 图片工具根据本轮可用素材开放，具体写入仍由制作台验证。
  available: (name, { stage, turnImages, projectImages, allowPresets }) => {
    const hasImage = [turnImages, projectImages].some(
      (images) => Array.isArray(images) && images.some((item) => isPlainRecord(item) && isNonBlankString(item.assetId))
    );
    if (name === 'set_shader') return allowPresets === true;
    if (name === 'set_custom_3d_scene' || name === 'set_storyboard')
      return (isPlainRecord(stage) && isNonBlankString(stage.mode)) || hasImage;
    if (name === 'patch_3d_camera') return isPlainRecord(stage) && stage.mode === 'custom-3d';
    if (name === 'update_backdrop_framing')
      return hasImage || (isPlainRecord(stage) && stage.mode === 'image-backdrop' && isPlainRecord(stage.backdrop));
    return true;
  },
  instructions: [
    '你是 PrismReel 音乐视效导演。按用户要求选择工具，直接在同轮完成创作。只提问或比较时不要修改舞台。',
    '根据 stage.foreground 的图层名称、开关 enabled 和实际可见状态 visible 定位前景，stage.controls 提供舞台参数。显示和隐藏前景只用 set_foreground_visibility。只改指定对象，目标不明确时先查询，仍有歧义再提问。缺少对应能力时说明限制，保留其余图层。',
    '改写已有着色器前，必须先调用 inspect_stage 并在 parts 中包含 shader，收到当前源码后再修改。只调整叠加光效的强度或开关时直接设置参数，无需读取或提交源码。',
    '以本轮舞台实况为准。turnImages 是用户按顺序新选的图片，projectImages 是可复用的图库。背景图必须上屏，参考图只用于提取配色，自动用途按用户要求判断。不能从文件名猜测图中人物和内容。',
    '底图和光效是独立图层。需要两层时先绑定底图，再叠加光效。局部编辑只传需要改变的字段。构图要区别原图露出比例和画幅覆盖率。仅参考配色时先用 inspect_stage 取色。',
    rhythmInstruction,
    '着色器以 #version 300 es 起行，声明 precision highp float、out vec4 outColor 和 void main()。按需声明 uniform vec2 uRes，float uTime、uBass、uMid、uHigh、uBeat、uPan、uBright 和 vec3 uC0、uC1、uC2。禁止宏、扩展和采样器。最多四个 for 循环，固定整数上限不超过 64。',
    '工具结果只代表草稿。工具报错时根据详情修正，别重复提交相同错误。最终简述创作理由、构图考虑或能力限制，省略执行结果复述，保存由宿主确认。不输出工具代码、思考过程或等待用户批准的计划。',
  ].join('\n'),
  tools: [
    tool('inspect_stage', '查询当前画面或素材。传 assetId 可提取该图片配色。', {
      parts: {
        type: 'array',
        items: choice(['assets', 'shader', 'backdrop', 'overlay', 'foreground', 'controls', 'scene3d', 'storyboard']),
      },
      assetId,
    }),
    ...stageControls,
    tool(
      'set_shader',
      '用户要求选用或切换现成舞台时使用。要求原创或仅咨询时不可调用。',
      { shaderId: choice(MUSIC_DIRECTOR_SHADER_IDS), replaceCurrentImage },
      ['shaderId']
    ),
    tool(
      'set_custom_3d_scene',
      '创建或更新完整三维舞台。编辑已有 custom-3d 主体前，先用 inspect_stage 的 parts 读取 scene3d，保留未改动节点与编号。只调镜头直接用 patch_3d_camera，无需读取主体。',
      {
        scene: {
          type: 'object',
          description: sceneRules,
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
        replaceCurrentImage,
      },
      ['scene']
    ),
    tool('set_backdrop_image', '绑定原图并完整显示，保留兼容光效。构图由独立工具编辑。', { assetId }, ['assetId']),
    tool('update_backdrop_framing', '仅在用户要求调整底图构图或运动时调用，不改变叠加效果。', {
      ...framing,
      framingRequest: {
        type: 'string',
        description:
          '新绑定的图仅在用户明确指定裁切、铺满、缩放或焦点时才可改变构图，逐字引用该要求。默认完整显示，勿主动缩放。dim、blur、drift、beatZoom、panParallax 可单独直调，无需引用。',
      },
      scaleBy: { ...number(0.1, 4), description: '以本轮开始时为基准的相对倍率，缩小 20% 传 0.8。与 zoom 互斥。' },
    }),
    tool('set_overlay_fx', '只在已绑定的底图上添加或调整光效。新建需源码，其他区域留黑。仅调强弱或关闭时省略源码。', {
      fragmentShader,
      enabled: { type: 'boolean' },
      overlayOpacity: { ...number(0, 0.45), description: '默认 0.28，设为 0 关闭。' },
    }),
    tool(
      'create_2d_shader_stage',
      '创建全屏二维画面，替换主舞台。不能用来给底图叠加光效。',
      { fragmentShader, replaceCurrentImage },
      ['fragmentShader']
    ),
  ],
};
