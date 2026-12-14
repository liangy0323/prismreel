import type {
  AudioTrimRange,
  MusicAudioFxPreset,
  MusicFlagshipShaderId,
  MusicForegroundLayer,
  MusicAudioFxPresetMeta,
  MusicBackgroundImageFitMode,
  MusicCoverAnchor,
  MusicCoverPlacement,
  MusicCoverSource,
  MusicCoverStyle,
  MusicCoverStyleMeta,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicPostFxPresetMeta,
  MusicSectionKind,
  MusicSectionKindMeta,
  MusicTransitionStyle,
  MusicVisualBackgroundImage,
  MusicVisualCoverAsset,
  MusicVisualForegroundMode,
  MusicVisualLyricStyle,
  MusicVisualSafeAreaPreset,
  MusicVisualScene,
  MusicVisualShaderId,
  MusicVisualStoryboard,
} from '../../types/modules/music-visual';

/**
 * 导演可单独调整的画面前景，其中水印仅指用户输入的频道文字。
 */
export const MUSIC_FOREGROUND_LAYERS = [
  'progress',
  'title',
  'cover',
  'lyrics',
  'watermark',
  'spatialRail',
  'spectrum',
] as const;

/**
 * 前景面板的独立开关。封面和歌词分别沿用 cover.enabled 与 lyricStyle。
 */
export const MUSIC_FOREGROUND_SWITCHES = ['progress', 'title', 'watermark', 'spatialRail'] as const;

/**
 * 制作台与导演回执共用的图层名称，区分成片进度条与播放器时间轴。
 */
export const MUSIC_FOREGROUND_LABELS: Readonly<Record<MusicForegroundLayer, string>> = {
  progress: '进度条与时间码',
  title: '曲名与歌手',
  cover: '封面',
  lyrics: '歌词',
  watermark: '频道水印',
  spatialRail: '8D 声场光轨（L/R 游标）',
  spectrum: '实时频谱波形',
};

/**
 * 音乐视效支持的音频拖拽与上传格式过滤规则
 */
export const MUSIC_AUDIO_ACCEPT_RULES: readonly string[] = [
  '.mp3',
  '.wav',
  '.flac',
  '.m4a',
  '.aac',
  '.ogg',
  'audio/*',
] as const;

/**
 * 音乐视效支持的本地位图背景与参考图格式过滤规则（仅接受安全位图格式）
 */
export const MUSIC_IMAGE_ACCEPT_RULES: readonly string[] = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

/**
 * 通用创作输入框在音乐视效场景下默认允许的附件格式（音频 + 本地图片）
 */
export const MUSIC_COMPOSER_ACCEPT_RULES: readonly string[] = [
  ...MUSIC_AUDIO_ACCEPT_RULES,
  ...MUSIC_IMAGE_ACCEPT_RULES,
] as const;

/**
 * 已被新灵感替换的舞台。仅为存量工程保留原始标识及渲染能力。
 */
export const MUSIC_VISUAL_ARCHIVED_SHADER_IDS = [
  'summer-train',
  'prism-wave-3d',
  'moon-tide',
] as const satisfies readonly MusicFlagshipShaderId[];

/**
 * 允许写入本地 SQLite 的合法图片背景填充模式清单
 */
export const MUSIC_BACKGROUND_IMAGE_FIT_MODES: readonly MusicBackgroundImageFitMode[] = ['cover', 'contain'] as const;

/**
 * 内置图片背景默认构图与动效参数（完整保留原图，轻微压暗以衬托歌词）
 */
export const DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS: Omit<
  MusicVisualBackgroundImage,
  'assetId' | 'fileName' | 'width' | 'height'
> = {
  fitMode: 'contain',
  focalX: 0.5,
  focalY: 0.5,
  zoom: 1,
  dim: 0.16,
  blur: 0,
  drift: 0,
  beatZoom: 0,
  panParallax: 0,
};

/**
 * 手动调整和灵感工程可使用的舞台。首页仅展示其中的精选项，其他场景仍可手动选择。
 */
export const MUSIC_VISUAL_FLAGSHIP_SHADER_IDS = [
  'vinyl-turntable-3d',
  'starry-piano-3d',
  'dj-stage-3d',
  'jiangnan-rain',
  'prism-aurora',
  'coastal-sunset',
  'ragdoll-piano',
  'rain-alley',
  'streetlamp-snow',
  'jellyfish-3d',
  'bamboo-rain',
] as const satisfies readonly MusicFlagshipShaderId[];

/**
 * 卡片编号、显示名称和首次打开场景时的调色基线。
 */
export const MUSIC_VISUAL_FLAGSHIPS = {
  'vinyl-turntable-3d': {
    demoId: 'demo-vinyl-3d',
    label: '3D 复古黑胶唱片机',
    palette: { bg: '#14110f', c1: '#6e492c', c2: '#e8ae4c', accent: '#f0be69' },
  },
  'prism-aurora': {
    demoId: 'demo-silk-aurora',
    label: '流体丝绸极光',
    palette: { bg: '#0a0f24', c1: '#24387a', c2: '#52d1b8', accent: '#52d1b8' },
  },
  'starry-piano-3d': {
    demoId: 'demo-starry-piano',
    label: '星空钢琴',
    palette: { bg: '#06112b', c1: '#487de5', c2: '#ffc77f', accent: '#ffda90' },
  },
  'coastal-sunset': {
    demoId: 'demo-coastal-sunset',
    label: '海边落日',
    palette: { bg: '#352131', c1: '#cc805c', c2: '#ffdf98', accent: '#fff5d5' },
  },
  'ragdoll-piano': {
    demoId: 'demo-ragdoll-piano',
    label: '布偶猫的独奏',
    palette: { bg: '#402636', c1: '#84cdb9', c2: '#ffd2a0', accent: '#83c6ff' },
  },
  'rain-alley': {
    demoId: 'demo-rain-alley',
    label: '雨巷灯影',
    palette: { bg: '#07151e', c1: '#12989b', c2: '#ffa850', accent: '#ffdeb1' },
  },
  'bamboo-rain': {
    demoId: 'demo-bamboo-rain',
    label: '竹影素伞',
    palette: { bg: '#0a171b', c1: '#5b8287', c2: '#accfcb', accent: '#dfefe8' },
  },
  'jellyfish-3d': {
    demoId: 'demo-jellyfish-3d',
    label: '蓝光水母馆',
    palette: { bg: '#000817', c1: '#104f94', c2: '#54baff', accent: '#75dcff' },
  },
  'streetlamp-snow': {
    demoId: 'demo-streetlamp-snow',
    label: '路灯初雪',
    palette: { bg: '#09152a', c1: '#a3caff', c2: '#ffba67', accent: '#fff0c7' },
  },
  'summer-train': {
    demoId: 'demo-summer-train',
    label: '夏日列车',
    palette: { bg: '#173e50', c1: '#208de7', c2: '#aed94c', accent: '#ffe098' },
  },
  'prism-wave-3d': {
    demoId: 'demo-prism-wave',
    label: '3D 棱镜声浪雕塑',
    palette: { bg: '#0c1018', c1: '#355c9c', c2: '#68d8d6', accent: '#5b9bff' },
  },
  'jiangnan-rain': {
    demoId: 'demo-ink-mountain',
    label: '烟雨江南',
    palette: { bg: '#0c1c22', c1: '#2e5860', c2: '#f2a452', accent: '#7ec4be' },
  },
  'dj-stage-3d': {
    demoId: 'demo-dj-stage',
    label: '3D DJ 舞台',
    palette: { bg: '#080719', c1: '#367aff', c2: '#fc448e', accent: '#a787ff' },
  },
  'moon-tide': {
    demoId: 'demo-moon-tide',
    label: '月海潮汐',
    palette: { bg: '#100f2a', c1: '#765594', c2: '#ffa877', accent: '#ffe5af' },
  },
  'cassette-deck-3d': {
    demoId: 'demo-cassette-3d',
    label: '3D 透明复古磁带机',
    palette: { bg: '#131317', c1: '#52493d', c2: '#d99b43', accent: '#2dd4bf' },
  },
} as const satisfies Record<
  MusicFlagshipShaderId,
  { demoId: string; label: string; palette: Record<'bg' | 'c1' | 'c2' | 'accent', string> }
>;

/**
 * 允许写入本地 SQLite 的合法着色器标识清单，含旗舰、流派、兼容及用户创作背景。
 */
export const MUSIC_VISUAL_SHADER_IDS: readonly MusicVisualShaderId[] = [
  ...MUSIC_VISUAL_FLAGSHIP_SHADER_IDS,
  'cassette-deck-3d',
  ...MUSIC_VISUAL_ARCHIVED_SHADER_IDS,
  'neon-stage',
  'velvet-bokeh',
  'molten-obsidian',
  'golden-dusk',
  'cosmic-nebula',
  'ink-landscape',
  'neon-rain-street',
  'ocean-glow',
  'rain-glass',
  'vinyl-orbit',
  'sonic-terrain',
  'spectrum-matrix',
  'image-backdrop',
  'custom',
  'custom-3d',
] as const;

/**
 * 导演切换内置舞台时可用的编号。自定义产物和背景图片有独立工具，历史舞台仍可通过原工程加载。
 */
export const MUSIC_DIRECTOR_SHADER_IDS = MUSIC_VISUAL_SHADER_IDS.filter(
  (id) => !['custom', 'custom-3d', 'image-backdrop', ...MUSIC_VISUAL_ARCHIVED_SHADER_IDS].includes(id)
);

/**
 * 允许写入本地 SQLite 的合法前景主体模式清单
 */
export const MUSIC_VISUAL_FOREGROUND_MODES: readonly MusicVisualForegroundMode[] = [
  'minimal-cinema',
  'vinyl-disc',
  'sound-rail',
] as const;

/**
 * 允许写入本地 SQLite 的合法歌词排版模式清单
 */
export const MUSIC_VISUAL_LYRIC_STYLES: readonly MusicVisualLyricStyle[] = [
  'focus-depth',
  'cinema-line',
  'editorial-kinetic',
  'hidden',
] as const;

/**
 * 允许写入本地 SQLite 的合法安全区预设清单
 */
export const MUSIC_VISUAL_SAFE_AREA_PRESETS: readonly MusicVisualSafeAreaPreset[] = [
  'none',
  'douyin',
  'bilibili',
  'xiaohongshu',
] as const;

/**
 * 允许写入本地 SQLite 的合法声场音效预设标识清单
 */
export const MUSIC_AUDIO_FX_PRESET_IDS: readonly MusicAudioFxPreset[] = [
  'off',
  '8d-orbit',
  'concert-hall',
  'lofi-vinyl',
  'slowed-reverb',
  'muffled-room',
  'bass-boost',
] as const;

/**
 * 声场音效默认强度（0~1）
 */
export const DEFAULT_AUDIO_FX_INTENSITY = 0.7;

/**
 * Slowed + Reverb 模式的默认慢放倍速
 */
export const DEFAULT_SLOWED_PLAYBACK_RATE = 0.86;

/**
 * 7 态多维空间与氛围声场预设清单（实时 Web Audio 与 OfflineAudioContext 导出同构）
 */
export const MUSIC_AUDIO_FX_PRESETS: readonly MusicAudioFxPresetMeta[] = [
  {
    id: 'off',
    label: '原声高保真',
    shortLabel: '原声',
    subtitle: '纯净无损立体声直出，保留原始混音动态',
    overlayTag: '',
    defaultIntensity: 0,
    defaultPlaybackRate: 1,
  },
  {
    id: '8d-orbit',
    label: '8D 环绕声场',
    shortLabel: '8D',
    subtitle: '耳机 360° 平滑左右环绕 + 轻厅堂空间感，联动画面光向',
    overlayTag: '8D 环绕声场',
    defaultIntensity: 0.72,
    defaultPlaybackRate: 1,
  },
  {
    id: 'concert-hall',
    label: 'Live 万人场馆',
    shortLabel: 'Live',
    subtitle: '宽声场大型体育馆脉冲混响 + 温暖空气感，秒变演唱会现场',
    overlayTag: 'Live 场馆声场',
    defaultIntensity: 0.7,
    defaultPlaybackRate: 1,
  },
  {
    id: 'lofi-vinyl',
    label: '深夜黑胶 Lo-Fi',
    shortLabel: 'Lo-Fi',
    subtitle: '复古温润中频染色 + 细腻黑胶微纹理，治愈深夜电台氛围',
    overlayTag: '黑胶 Lo-Fi 氛围',
    defaultIntensity: 0.68,
    defaultPlaybackRate: 1,
  },
  {
    id: 'slowed-reverb',
    label: 'Slowed + Reverb',
    shortLabel: 'Slowed',
    subtitle: '丝滑降速降调 + 深邃梦幻大混响，歌词与成片时长自动同步',
    overlayTag: 'Slowed + Reverb',
    defaultIntensity: 0.76,
    defaultPlaybackRate: DEFAULT_SLOWED_PLAYBACK_RATE,
  },
  {
    id: 'muffled-room',
    label: '隔壁房间 / 车内',
    shortLabel: '闷响',
    subtitle: '温暖低通隔墙闷响 + 近场反射与低频共振，雨夜沉浸神效',
    overlayTag: '雨夜车内声场',
    defaultIntensity: 0.72,
    defaultPlaybackRate: 1,
  },
  {
    id: 'bass-boost',
    label: '超重低音',
    shortLabel: '重低音',
    subtitle: '80Hz 低频动态增强 + 智能软限幅防破音，同步放大鼓点冲击',
    overlayTag: '超重低音增强',
    defaultIntensity: 0.74,
    defaultPlaybackRate: 1,
  },
] as const;

/**
 * 允许写入本地 SQLite 的合法电影后期档位清单
 */
export const MUSIC_POST_FX_PRESET_IDS: readonly MusicPostFxPreset[] = ['clean', 'cinema', 'live-punch'] as const;

/**
 * 电影后期预设目录（同时驱动「AI 增强」控制面板与渲染内核默认值）
 */
export const MUSIC_POST_FX_PRESETS: readonly MusicPostFxPresetMeta[] = [
  {
    id: 'clean',
    label: '纯净原画',
    subtitle: '零后期直出，极致清爽',
    defaults: {
      bloom: 0,
      grain: 0,
    },
  },
  {
    id: 'cinema',
    label: '电影胶片',
    subtitle: '柔光泛光 · 35mm 颗粒',
    defaults: {
      bloom: 0.44,
      grain: 0.28,
    },
  },
  {
    id: 'live-punch',
    label: '高能现场',
    subtitle: '强泛光 · 浓郁胶片颗粒',
    defaults: {
      bloom: 0.78,
      grain: 0.34,
    },
  },
] as const;

/**
 * 新建与旧项目兜底使用的默认电影后期配置（默认开启克制的电影胶片质感）
 */
export const DEFAULT_MUSIC_POST_FX: MusicPostFxConfig = {
  preset: 'cinema',
  bloom: 0.44,
  grain: 0.28,
};

/**
 * 合法智能封面来源清单
 */
export const MUSIC_COVER_SOURCES: readonly MusicCoverSource[] = [
  'embedded',
  'sibling',
  'itunes',
  'openverse',
  'wikimedia',
  'custom',
  'procedural',
] as const;

/**
 * 合法智能封面前景融合形态清单（严格保留原背景光影）
 */
export const MUSIC_COVER_STYLES: readonly MusicCoverStyle[] = [
  'floating-card',
  'vinyl-sleeve',
  'corner-badge',
] as const;

/**
 * 合法智能封面语义锚点清单
 */
export const MUSIC_COVER_ANCHORS: readonly MusicCoverAnchor[] = [
  'top-left',
  'top-right',
  'center-top',
  'center-left',
  'bottom-left',
  'bottom-right',
  'center',
] as const;

/**
 * 3 种电影级智能封面前景融合形态元数据（严格保留用户精心调节的原背景光影）
 */
export const MUSIC_COVER_STYLE_PRESETS: readonly MusicCoverStyleMeta[] = [
  {
    id: 'floating-card',
    label: '3D 悬浮卡',
    subtitle: '微透视玻璃卡 · 随 8D 偏转',
  },
  {
    id: 'vinyl-sleeve',
    label: '黑胶封套',
    subtitle: '真封面封套 + 旋转黑胶',
  },
  {
    id: 'corner-badge',
    label: '电影徽标',
    subtitle: '紧凑角标 · 避让中心主体',
  },
] as const;

/**
 * 手动微调封面落位快捷锚点标签
 */
export const MUSIC_COVER_ANCHOR_OPTIONS: readonly { id: MusicCoverAnchor; label: string }[] = [
  { id: 'top-left', label: '左上' },
  { id: 'top-right', label: '右上' },
  { id: 'center-top', label: '中上' },
  { id: 'center-left', label: '左侧' },
  { id: 'bottom-left', label: '左下' },
  { id: 'bottom-right', label: '右下' },
  { id: 'center', label: '居中' },
] as const;

/**
 * 默认智能封面构图落点（未开启时占位）
 */
export const DEFAULT_MUSIC_COVER_PLACEMENT: MusicCoverPlacement = {
  anchor: 'top-left',
  xRatio: 0.16,
  yRatio: 0.28,
  scale: 1,
};

/**
 * 默认智能封面资产配置（严格默认关闭，按需作为视觉加分项开启）
 */
export const DEFAULT_MUSIC_COVER_ASSET: MusicVisualCoverAsset = {
  enabled: false,
  source: 'procedural',
  dataUrl: '',
  style: 'floating-card',
  placementMode: 'auto-ai',
  placement: { ...DEFAULT_MUSIC_COVER_PLACEMENT },
};

/**
 * 允许写入本地 SQLite 的合法歌曲段落类型清单
 */
export const MUSIC_SECTION_KINDS: readonly MusicSectionKind[] = [
  'intro',
  'verse',
  'pre-chorus',
  'chorus',
  'bridge',
  'outro',
] as const;

/**
 * 合法双着色器转场风格清单
 */
export const MUSIC_TRANSITION_STYLES: readonly MusicTransitionStyle[] = [
  'crossfade',
  'beat-flash',
  'zoom-cut',
] as const;

/**
 * 6 种歌曲情绪段落的语义名称与极简分镜条色标配置
 */
export const MUSIC_SECTION_KIND_META: Record<MusicSectionKind, MusicSectionKindMeta> = {
  intro: { id: 'intro', label: '前奏 · 静谧起势', shortLabel: '前奏', color: '#38bdf8' },
  verse: { id: 'verse', label: '主歌 · 叙事推进', shortLabel: '主歌', color: '#42b883' },
  'pre-chorus': { id: 'pre-chorus', label: '预副歌 · 张力爬升', shortLabel: '预副歌', color: '#f59e0b' },
  chorus: { id: 'chorus', label: '副歌 Drop · 情绪爆发', shortLabel: '副歌 Drop', color: '#ec4899' },
  bridge: { id: 'bridge', label: '间奏 · 呼吸过渡', shortLabel: '间奏', color: '#8b5cf6' },
  outro: { id: 'outro', label: '尾奏 · 渐暗收束', shortLabel: '尾奏', color: '#64748b' },
};

/**
 * 默认整曲情绪分镜配置（默认关闭，用户点击一键编排后启用）
 */
export const DEFAULT_MUSIC_STORYBOARD: MusicVisualStoryboard = {
  enabled: false,
  advisor: 'energy-director',
  sections: [],
};

/**
 * 歌词字号缩放默认倍率（1.0 = 100%）
 */
export const DEFAULT_LYRIC_SCALE = 1;

/**
 * 歌词字号缩放下限倍率（70%）
 */
export const MIN_LYRIC_SCALE = 0.7;

/**
 * 歌词字号缩放上限倍率（160%）
 */
export const MAX_LYRIC_SCALE = 1.6;

/**
 * 音频默认裁剪与平滑淡入淡出参数
 */
export const DEFAULT_AUDIO_TRIM_RANGE: AudioTrimRange = {
  startSec: 0,
  endSec: 0,
  fadeInSec: 2,
  fadeOutSec: 2,
};

/**
 * 新建音乐视效项目时的默认场景配置（默认采用流体丝绸极光通用审美基线）
 */
export const DEFAULT_MUSIC_VISUAL_SCENE: MusicVisualScene = {
  aspectRatio: '16:9',
  fps: 60,
  shaderId: 'prism-aurora',
  palette: {
    c1: '#24387a',
    c2: '#52d1b8',
    c3: '#14224a',
    bg: '#0a0f24',
    accent: '#52d1b8',
  },
  intensity: 1,
  speed: 1,
  foregroundMode: 'minimal-cinema',
  lyricStyle: 'focus-depth',
  lyricOffsetSec: 0,
  lyricScale: DEFAULT_LYRIC_SCALE,
  safeAreaPreset: 'none',
  channelWatermark: '',
  moodPrompt: '',
  postFx: { ...DEFAULT_MUSIC_POST_FX },
};

/**
 * 音乐视效工坊在工程归属与导演请求中共用的标识。
 */
export const MUSIC_VISUAL_STUDIO_ID = 'music-visual';
