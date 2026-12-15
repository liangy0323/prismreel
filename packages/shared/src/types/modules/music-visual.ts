import type { MUSIC_FOREGROUND_LAYERS, MUSIC_FOREGROUND_SWITCHES } from '../../constants/modules/music-visual';
import type { AspectRatio, Custom3DCameraPatch, Custom3DProgramSpec, Custom3DSceneSpec, ThemePalette } from './scene';

/**
 * 导演支持控制的全部前景图层。
 */
export type MusicForegroundLayer = (typeof MUSIC_FOREGROUND_LAYERS)[number];

/**
 * false 表示隐藏图层，其余情况沿用原有显示条件。水印仅控制用户输入的频道文字。
 */
export type MusicForegroundVisibility = Partial<Record<(typeof MUSIC_FOREGROUND_SWITCHES)[number], boolean>>;

/**
 * 使用独立按需渲染器的旗舰舞台标识。
 */
export type DedicatedMusicShaderId =
  | 'vinyl-turntable-3d'
  | 'starry-piano-3d'
  | 'coastal-sunset'
  | 'ragdoll-piano'
  | 'rain-alley'
  | 'streetlamp-snow'
  | 'jellyfish-3d'
  | 'bamboo-rain'
  | 'summer-train'
  | 'prism-wave-3d'
  | 'jiangnan-rain'
  | 'cassette-deck-3d'
  | 'dj-stage-3d';

/**
 * 旗舰舞台共用主 WebGL 管线或按需加载独立渲染器，保留旧工程中的磁带机、棱镜声浪和月海潮汐标识。
 */
export type MusicFlagshipShaderId = DedicatedMusicShaderId | 'prism-aurora' | 'moon-tide';

/**
 * 音乐视效背景着色器标识
 *
 * 8 套流派主力着色器：
 * - `prism-aurora`：流体丝绸极光（通用 · 流行 / 氛围）
 * - `neon-stage`：霓虹光柱舞台（电音 · EDM / 打击乐）
 * - `velvet-bokeh`：午夜迷醉柔光（R&B · 都市深夜 / Slowed）
 * - `molten-obsidian`：熔金黑曜冲击（嘻哈 · Hip-Hop / Trap）
 * - `golden-dusk`：暮色丁达尔云海（民谣 · 吉他 / 治愈）
 * - `cosmic-nebula`：深空引力星环（摇滚 · 后摇 / 史诗）
 * - `ink-landscape`：墨韵玉岚山水（国风 · 钢琴 / 轻音乐）
 * - `neon-rain-street`：港风霓虹雨街（Lo-Fi · 复古港风 / 爵士）
 *
 * 兼容历史 SQLite 项目的旧版着色器标识：
 * - `ocean-glow` / `rain-glass` / `vinyl-orbit` / `sonic-terrain` / `spectrum-matrix`
 *
 * AI 自定义与图片背景着色器：
 * - `image-backdrop`：内置参数化本地图片背景（支持构图裁切、焦点、压暗、柔焦、呼吸推拉与鼓点推近）
 * - `custom`：由 AI 视觉导演生成的自定义 GLSL 300 es 片段着色器
 * - `custom-3d`：由宿主编译和绘制的声明式 3D 舞台
 */
export type MusicVisualShaderId =
  | MusicFlagshipShaderId
  | 'neon-stage'
  | 'velvet-bokeh'
  | 'molten-obsidian'
  | 'golden-dusk'
  | 'cosmic-nebula'
  | 'ink-landscape'
  | 'neon-rain-street'
  | 'ocean-glow'
  | 'rain-glass'
  | 'vinyl-orbit'
  | 'sonic-terrain'
  | 'spectrum-matrix'
  | 'image-backdrop'
  | 'custom'
  | 'custom-3d';

/**
 * 内置图片背景填充裁切模式
 *
 * - `cover`：等比放大铺满整个舞台画幅，围绕焦点自动裁切多余边缘
 * - `contain`：等比完整展示整张图片，画幅留白处以柔暗底色平滑过渡
 */
export type MusicBackgroundImageFitMode = 'cover' | 'contain';

/**
 * 音乐视效场景引用的本地图片背景参数（场景与版本快照仅存轻量资产 ID，不存 Base64 原图）
 */
export interface MusicVisualBackgroundImage {
  /**
   * 主进程受控项目资产目录中的唯一图片标识
   */
  assetId: string;

  /**
   * 原始展示文件名（不含磁盘绝对路径）
   */
  fileName: string;

  /**
   * 规范化后图片宽度（像素）
   */
  width: number;

  /**
   * 规范化后图片高度（像素）
   */
  height: number;

  /**
   * 画幅填充裁切模式
   */
  fitMode: MusicBackgroundImageFitMode;

  /**
   * 水平构图焦点（0 = 最左，0.5 = 居中，1 = 最右）
   */
  focalX: number;

  /**
   * 垂直构图焦点（0 = 顶部，0.5 = 居中，1 = 底部）
   */
  focalY: number;

  /**
   * 静态构图缩放倍率（0.25 ~ 3）
   */
  zoom: number;

  /**
   * 自定义光效层的混合权重，旧工程未指定时不叠加。
   */
  overlayOpacity?: number;

  /**
   * 图片光效混合模式。缺省沿用旧工程的普通混合，滤色仅增加亮度。
   */
  overlayBlendMode?: 'normal' | 'screen';

  /**
   * 暗场压暗强度（0 ~ 0.85），保障前景白色主标题与歌词可读性
   */
  dim: number;

  /**
   * 柔和景深虚化强度（0 ~ 1）
   */
  blur: number;

  /**
   * 确定性缓慢呼吸推拉幅度（0 ~ 1）
   */
  drift: number;

  /**
   * 低频强拍推进脉冲强度（0 ~ 1）
   */
  beatZoom: number;

  /**
   * 8D 声场左右微视差偏移强度（0 ~ 1）
   */
  panParallax: number;

  /**
   * 可选来源与许可署名信息（使用开源 CC 意境配图时保留，重开项目依然可查）
   */
  attribution?: MusicAssetAttribution;
}

/**
 * AI 导演可增量调整的图片背景参数补丁
 */
export interface MusicBackgroundImagePatch {
  /**
   * 绑定或切换为项目内已导入的受控图片资产 ID
   */
  assetId?: string;

  /**
   * 更新后的画幅填充模式
   */
  fitMode?: MusicBackgroundImageFitMode;

  /**
   * 更新后的水平构图焦点（0~1）
   */
  focalX?: number;

  /**
   * 更新后的垂直构图焦点（0~1）
   */
  focalY?: number;

  /**
   * 更新后的静态缩放倍率（1.0~2.2）
   */
  zoom?: number;

  /**
   * 更新后的暗场压暗强度（0~0.85）
   */
  dim?: number;

  /**
   * 更新后的柔和虚化强度（0~1）
   */
  blur?: number;

  /**
   * 更新后的缓慢呼吸推拉幅度（0~1）
   */
  drift?: number;

  /**
   * 更新后的强拍推进脉冲强度（0~1）
   */
  beatZoom?: number;

  /**
   * 更新后的 8D 声场视差强度（0~1）
   */
  panParallax?: number;

  /**
   * 本段叠加音乐光效不透明度（0~0.45）
   */
  overlayOpacity?: number;
}

/**
 * 音乐视效前景主体样式
 *
 * - `minimal-cinema`：纯净电影排版（无多余装饰）
 * - `vinyl-disc`：拟物旋转黑胶唱片主体
 * - `sound-rail`：跟随声场方位律动的声波光轨
 */
export type MusicVisualForegroundMode = 'minimal-cinema' | 'vinyl-disc' | 'sound-rail';

/**
 * 单语同步歌词排版模式
 *
 * - `focus-depth`：三行景深离焦 + 逐字流光扫色
 * - `cinema-line`：底部电影单行流光字幕
 * - `editorial-kinetic`：AE 级杂志潮流大字爆发排版
 * - `hidden`：隐藏歌词（纯音乐氛围模式）
 */
export type MusicVisualLyricStyle = 'focus-depth' | 'cinema-line' | 'editorial-kinetic' | 'hidden';

/**
 * 平台安全区预览参考线预设（仅预览显示，导出自动隐藏）
 *
 * - `none`：关闭安全区参考线
 * - `douyin`：抖音竖屏信息流安全区
 * - `bilibili`：B 站横屏播放页安全区
 * - `xiaohongshu`：小红书图文/视频卡片安全区
 */
export type MusicVisualSafeAreaPreset = 'none' | 'douyin' | 'bilibili' | 'xiaohongshu';

/**
 * 音频区间裁剪与首尾平滑淡入淡出配置
 */
export interface AudioTrimRange {
  /**
   * 截取起点时间（秒）
   */
  startSec: number;

  /**
   * 截取终点时间（秒）；0 表示使用整首音频时长
   */
  endSec: number;

  /**
   * 起始淡入时长（秒）
   */
  fadeInSec: number;

  /**
   * 结束淡出时长（秒）
   */
  fadeOutSec: number;
}

/**
 * 增强型逐字 LRC（如 `<00:12.35>潮<00:12.70>汐`）解析出的单字/词组时间片
 */
export interface LyricWordSpan {
  /**
   * 该词组高亮扫色起始时间（秒）
   */
  startSec: number;

  /**
   * 该词组高亮扫色结束时间（秒）
   */
  endSec: number;

  /**
   * 词组文本内容
   */
  text: string;
}

/**
 * 单条时间戳歌词记录（单语纯净模式，可选携带逐字时间片）
 */
export interface LyricLine {
  /**
   * 歌词出现的时间点（秒）
   */
  timeSec: number;

  /**
   * 单语歌词文本
   */
  text: string;

  /**
   * 同时间戳的第二语言歌词。
   */
  translation?: string;

  /**
   * 可选增强型逐字 LRC 精确时间片（存在时流光扫色严格按真实逐字时刻驱动）
   */
  words?: LyricWordSpan[];
}

/**
 * 音乐视效多维空间与氛围声场预设标识
 *
 * - `off`：原声高保真（零染色直出）
 * - `8d-orbit`：8D 环绕声场（平滑左右环绕 + 轻厅堂混响）
 * - `concert-hall`：Live 万人场馆（宽声场大型厅堂脉冲混响）
 * - `lofi-vinyl`：深夜黑胶 Lo-Fi（温暖复古滤波 + 确定性黑胶底噪纹理）
 * - `slowed-reverb`：Slowed + Reverb（丝滑降速降调 + 梦幻深邃混响，歌词与导出时长自动同步）
 * - `muffled-room`：隔壁房间 / 雨夜车内（温暖低通闷响 + 近场反射 + 低频共振）
 * - `bass-boost`：超重低音（80Hz 动态增强 + 软限幅防破音）
 */
export type MusicAudioFxPreset =
  | 'off'
  | '8d-orbit'
  | 'concert-hall'
  | 'lofi-vinyl'
  | 'slowed-reverb'
  | 'muffled-room'
  | 'bass-boost';

/**
 * 单套声场音效预设元数据（供「AI 增强」面板与导出摘要统一渲染）
 */
export interface MusicAudioFxPresetMeta {
  /**
   * 声场预设唯一标识
   */
  id: MusicAudioFxPreset;

  /**
   * 面板主标题
   */
  label: string;

  /**
   * 底部按钮或徽标展示的紧凑简称
   */
  shortLabel: string;

  /**
   * 一句话听感与适用赛道说明
   */
  subtitle: string;

  /**
   * 前景副标题展示文案（原声为纯空字符串）
   */
  overlayTag: string;

  /**
   * 推荐默认声场强度（0~1）
   */
  defaultIntensity: number;

  /**
   * 推荐默认播放倍速（仅 slowed-reverb 小于 1）
   */
  defaultPlaybackRate: number;
}

/**
 * 项目绑定的本地音频元信息与多声场设置
 */
export interface MusicVisualAudioMeta {
  /**
   * 导入时分配的音源编号。同一文件路径重新导入后也能与旧版本区分。
   */
  sourceId?: string;

  /**
   * 原始音频文件名
   */
  fileName: string;

  /**
   * Electron 桌面端本地磁盘绝对路径（Web 调试态为空）
   */
  localPath: string | null;

  /**
   * 音频原始总时长（秒），尚未解码分析时可为 0
   */
  durationSec: number;

  /**
   * 展示在画面中的曲目标题
   */
  trackTitle: string;

  /**
   * 展示在画面中的歌手或创作者名
   */
  artist: string;

  /**
   * 当前生效的波形裁剪与淡入淡出区间
   */
  trim: AudioTrimRange;

  /**
   * 是否开启一键 8D 环绕声场（v1.0 兼容字段；当 fxPreset 未指定时用于向后推导）
   */
  enable8D: boolean;

  /**
   * 8D 左右环绕旋转频率（Hz）
   */
  panSpeedHz: number;

  /**
   * 8D 空间混响干湿比（0~1）
   */
  reverbMix: number;

  /**
   * 当前生效的多维空间/氛围声场预设（v2.0 增量字段，缺省时按 enable8D 自动回退）
   */
  fxPreset?: MusicAudioFxPreset;

  /**
   * 声场效果强度（0~1，默认 0.7）
   */
  fxIntensity?: number;

  /**
   * 播放倍速（仅 slowed-reverb 模式下生效，范围 0.78~0.94，默认 0.86）
   */
  playbackRate?: number;
}

/**
 * WebGL2 电影级后期档位
 *
 * - `clean`：纯净原画（跳过离屏后期 Pass，零额外开销）
 * - `cinema`：电影胶片（柔光 HDR Bloom + 确定性 35mm 颗粒）
 * - `live-punch`：高能现场（强化泛光与胶片颗粒）
 */
export type MusicPostFxPreset = 'clean' | 'cinema' | 'live-punch';

/**
 * 双着色器段落/切景转场风格（供实时切景与 V2-5 整曲分镜复用）
 *
 * - `crossfade`：平滑交叉溶解
 * - `beat-flash`：高潮强拍柔光闪切
 * - `zoom-cut`：镜头推拉穿梭转场
 */
export type MusicTransitionStyle = 'crossfade' | 'beat-flash' | 'zoom-cut';

/**
 * WebGL2 电影级后期参数配置
 */
export interface MusicPostFxConfig {
  /**
   * 当前激活的后期风格档位
   */
  preset: MusicPostFxPreset;

  /**
   * 轻量化 HDR 光学泛光强度（0~1）
   */
  bloom: number;

  /**
   * 确定性 24fps 35mm 电影胶片颗粒强度（0~1）
   */
  grain: number;
}

/**
 * 电影后期档位元数据（供「AI 增强」控制面板展示）
 */
export interface MusicPostFxPresetMeta {
  /**
   * 档位标识
   */
  id: MusicPostFxPreset;

  /**
   * 展示名称
   */
  label: string;

  /**
   * 一句话效果说明
   */
  subtitle: string;

  /**
   * 该档位对应的默认参数值
   */
  defaults: Omit<MusicPostFxConfig, 'preset'>;
}

/**
 * 智能封面资产来源标识
 *
 * - `embedded`：音频文件内嵌封面（MP3 APIC / FLAC PICTURE / M4A covr）
 * - `sibling`：同目录同名图片或常见 `cover.*` 离线封面
 * - `itunes`：正规歌曲免 Key iTunes 曲库封面
 * - `openverse`：免 Key CC 协议 Openverse 意境摄影图
 * - `custom`：用户手动拖入或选择的本地图片
 * - `procedural`：彻底离线无图时的纯 TS 程序艺术封套兜底
 */
export type MusicCoverSource = 'embedded' | 'sibling' | 'itunes' | 'openverse' | 'wikimedia' | 'custom' | 'procedural';

/**
 * 智能封面在舞台画布上的 3 种电影级前景融合形态（严格保留用户原 WebGL2 背景光影，绝不替换或破坏原背景）
 *
 * - `floating-card`：3D 悬浮玻璃封面卡（随 8D 方位与低频微幅透视偏转）
 * - `vinyl-sleeve`：真封面黑胶封套（专辑方封套 + 抽拉出的旋转黑胶与封面盘贴）
 * - `corner-badge`：极简电影唱片徽标（克制紧凑，避让高密度中心视觉主体）
 */
export type MusicCoverStyle = 'floating-card' | 'vinyl-sleeve' | 'corner-badge';

/**
 * 智能封面在画幅中的语义锚点区域
 */
export type MusicCoverAnchor =
  | 'top-left'
  | 'top-right'
  | 'center-top'
  | 'center-left'
  | 'bottom-left'
  | 'bottom-right'
  | 'center';

/**
 * 智能封面定位方式（AI 构图自动择位 / 用户手动微调）
 */
export type MusicCoverPlacementMode = 'auto-ai' | 'manual';

/**
 * 智能封面在舞台中的归一化构图位置与比例描述
 */
export interface MusicCoverPlacement {
  /**
   * 选定的语义构图锚点
   */
  anchor: MusicCoverAnchor;

  /**
   * 封面中心 X 坐标归一化比例（0.08 ~ 0.92）
   */
  xRatio: number;

  /**
   * 封面中心 Y 坐标归一化比例（0.10 ~ 0.88）
   */
  yRatio: number;

  /**
   * 封面相对基准尺寸的缩放倍率（0.65 ~ 1.35）
   */
  scale: number;

  /**
   * AI 或构图引擎给出的简短中文择位理由
   */
  reason?: string;
}

/**
 * 项目按需开启的智能封面与 AI 择位配置（默认 enabled=false，保持纯光影舞台）
 */
export interface MusicVisualCoverAsset {
  /**
   * 是否开启智能封面融合（默认 false，仅用户主动点击后激活）
   */
  enabled: boolean;

  /**
   * 当前生效封面的数据来源
   */
  source: MusicCoverSource;

  /**
   * 压缩后的本地位图 Data URL，保障离线打开与 1080p 导出零网络依赖
   */
  dataUrl: string;

  /**
   * 当前选用的电影融合呈现形态
   */
  style: MusicCoverStyle;

  /**
   * 择位模式（AI 智能择位或用户手动调整）
   */
  placementMode: MusicCoverPlacementMode;

  /**
   * 当前生效的舞台构图落点与缩放参数
   */
  placement: MusicCoverPlacement;

  /**
   * 可选 CC 署名信息（来自 Openverse 等开源图库时透出）
   */
  attribution?: string;

  /**
   * 从封面离线萃取的五色协调色板（供用户按需一键同步舞台配色）
   */
  extractedPalette?: ThemePalette;
}

/**
 * 封面融合形态元数据（供「AI 增强」控制面板展示）
 */
export interface MusicCoverStyleMeta {
  /**
   * 形态唯一标识
   */
  id: MusicCoverStyle;

  /**
   * 展示名称
   */
  label: string;

  /**
   * 简短视觉说明
   */
  subtitle: string;
}

/**
 * 4 级零 Key 封面瀑布流返回的单条候选图条目
 */
export interface MusicCoverCandidate {
  /**
   * 候选条目唯一标识
   */
  id: string;

  /**
   * 候选来源（embedded / sibling / itunes / openverse / wikimedia）
   */
  source: Exclude<MusicCoverSource, 'custom' | 'procedural'>;

  /**
   * 已由主进程安全校验并下载转码的本地位图 Data URL
   */
  dataUrl: string;

  /**
   * 候选图片简短标题
   */
  title: string;

  /**
   * 可选开源 CC 署名摘要文案
   */
  attribution?: string;

  /**
   * 可选原作者/贡献者名称
   */
  creator?: string;

  /**
   * 可选标准许可证标识（如 CC0、PDM、CC BY 4.0、CC BY-SA 4.0）
   */
  license?: string;

  /**
   * 可选原始来源页面 URL
   */
  sourcePageUrl?: string;
}

/**
 * 实时采样自当前 WebGL2 + Canvas 2D 舞台的低分辨率构图亮度网格（供 AI 与构图引擎避让高光焦区）
 */
export interface StageCompositionMetrics {
  /**
   * 3×3 九宫格（行主序：左上→右下）各区域平均感知亮度（0~1）
   */
  lumaGrid: readonly number[];

  /**
   * 3×3 九宫格各区域视觉复杂度/对比度活跃度（0~1）
   */
  busyGrid: readonly number[];

  /**
   * 整帧平均亮度（0~1）
   */
  averageLuma: number;
}

/**
 * AI 视觉导演或离线构图引擎产出的智能封面择位与搜图建议
 */
export interface MusicCoverPlacementAdvice {
  /**
   * 推荐的封面融合形态
   */
  style: MusicCoverStyle;

  /**
   * 推荐的舞台构图落点与缩放
   */
  placement: MusicCoverPlacement;

  /**
   * 可选英文摄影意境关键词（适用于 Demo 小样 Openverse 搜图）
   */
  moodQuery?: string;

  /**
   * 决策来源（大模型导演或离线构图引擎）
   */
  advisor: 'ai-director' | 'composition-engine';
}

/**
 * 离线音频分析自动识别的歌曲情绪段落类型
 *
 * - `intro`：前奏 · 静谧起势
 * - `verse`：主歌 · 叙事推进
 * - `pre-chorus`：预副歌 · 张力爬升
 * - `chorus`：副歌 Drop · 情绪爆发
 * - `bridge`：间奏 · 呼吸过渡
 * - `outro`：尾奏 · 渐暗收束
 */
export type MusicSectionKind = 'intro' | 'verse' | 'pre-chorus' | 'chorus' | 'bridge' | 'outro';

/**
 * 歌曲段落类型展示元数据（供极简分镜条与「AI 增强」面板复用）
 */
export interface MusicSectionKindMeta {
  /**
   * 用于分镜匹配的歌曲结构类别
   */
  id: MusicSectionKind;
  /**
   * 在分镜面板中显示的完整名称
   */
  label: string;
  /**
   * 时间轴空间不足时使用的短名称
   */
  shortLabel: string;
  /**
   * 区分不同歌曲结构的时间轴标记颜色
   */
  color: string;
}

/**
 * 离线音频分析切分出的原始歌曲能量段落（供 AI 整曲分镜导演与离线规则导演共用）
 */
export interface DetectedAudioSection {
  /**
   * 分析结果中该段的唯一标识
   */
  id: string;
  /**
   * 根据音频能量和歌词推断出的结构类别
   */
  kind: MusicSectionKind;
  /**
   * 供用户辨认的段落名称
   */
  label: string;
  /**
   * 段落开始位置，单位秒
   */
  startSec: number;
  /**
   * 段落结束位置，单位秒
   */
  endSec: number;
  /**
   * 该段音频的平均能量
   */
  avgEnergy: number;
  /**
   * 该段低频能量的峰值
   */
  peakBass: number;
  /**
   * 与段落时间范围相交的歌词摘要
   */
  lyricExcerpt?: string;
}

/**
 * 单个分镜段落对基础舞台场景的增量视觉覆写参数
 */
export interface MusicStoryboardSectionPatch {
  /**
   * 本段使用的背景着色器，省略时沿用基准画面。
   */
  shaderId?: MusicVisualShaderId;

  /**
   * 本段原图镜头的资产选择与运镜参数，未指定的参数继承基准。
   */
  backgroundImagePatch?: MusicBackgroundImagePatch;

  /**
   * 本段从整曲源码池选用的着色器，缺失时使用安全基准。
   */
  customShaderKey?: string;

  /**
   * 本段 3D 镜头与灯光增量，模型几何沿用全曲场景。
   */
  camera3dPatch?: Custom3DCameraPatch;

  /**
   * 本段情绪色板微调
   */
  palette?: Partial<ThemePalette>;

  /**
   * 本段前景主体形态
   */
  foregroundMode?: MusicVisualForegroundMode;

  /**
   * 本段动态歌词排版风格（如副歌 Drop 切入 editorial-kinetic 杂志爆发）
   */
  lyricStyle?: MusicVisualLyricStyle;

  /**
   * 本段音频律动响应强度（0.2~1.6）
   */
  intensity?: number;

  /**
   * 本段背景光影流速（0.3~2.0）
   */
  speed?: number;

  /**
   * 本段 2-Pass FBO 电影后期爆发档位
   */
  postFxPreset?: MusicPostFxPreset;
}

/**
 * 整曲情绪分镜剧本中的单个时间段落节点
 */
export interface MusicStoryboardSection {
  /**
   * 用于定位和跳转的分镜标识
   */
  id: string;
  /**
   * 当前分镜对应的歌曲结构类别
   */
  kind: MusicSectionKind;
  /**
   * 制作台时间轴显示的分镜名称
   */
  label: string;
  /**
   * 该段生效的起点，单位秒
   */
  startSec: number;
  /**
   * 该段生效的终点，单位秒
   */
  endSec: number;
  /**
   * 用于调整视觉响应的段落平均能量
   */
  avgEnergy: number;
  /**
   * 相邻场景接续使用的过渡效果
   */
  transition: MusicTransitionStyle;
  /**
   * 分镜过渡持续时长，单位秒
   */
  transitionSec: number;
  /**
   * 仅在本段生效的舞台参数覆盖项
   */
  scenePatch: MusicStoryboardSectionPatch;
}

/**
 * 原图运镜、曲目专属 GLSL、曲目专属 3D 舞台与离线预设混剪。
 */
export type MusicStoryboardMode = 'image-cinema' | 'song-custom' | 'song-custom-3d' | 'preset-mix';

/**
 * 项目级整曲多段视觉分镜剧本（默认关闭，用户点击「一键生成整曲分镜」后激活）
 */
export interface MusicVisualStoryboard {
  /**
   * 整曲视觉模式，旧版本省略时保留原分镜语义。
   */
  mode?: MusicStoryboardMode;

  /**
   * 当前曲目已通过编译校验的最多两份 GLSL 源码。
   */
  customShaders?: Record<string, string>;

  /**
   * 从非 3D 基准发起整曲 3D 创作时，全曲复用这一份舞台模型。
   */
  custom3dScene?: Custom3DSceneSpec;

  /**
   * 分镜引用的其他受控图片及其尺寸、来源等元数据，供预览与导出共同求值。
   */
  imageAssets?: MusicVisualBackgroundImage[];

  /**
   * 是否启用整曲多段分镜播放与导出
   */
  enabled: boolean;

  /**
   * 播完末段后是否按当前段落序列周期循环至曲目或裁剪终点（缺省为 false，停留于末段）
   */
  loop?: boolean;

  /**
   * 整曲 MV 视觉剧本一句话总览
   */
  summary?: string;

  /**
   * 剧本编排来源（AI 导演或离线能量节拍导演）
   */
  advisor: 'ai-director' | 'energy-director';

  /**
   * 按时间升序排列的分镜段落集合
   */
  sections: MusicStoryboardSection[];
}

/**
 * 附件用途由用户锁定或交给导演按自然语言判断。
 */
export type MusicImageRole = 'auto' | 'background' | 'reference';

/**
 * 一轮对话实际附带的工程图片。重启与重新生成时复用受控标识，不持久化本地路径或预览地址。
 */
export interface MusicImageInput {
  /**
   * 已入库的工程素材标识
   */
  assetId: string;

  /**
   * 用户发送时选择的用途
   */
  role: MusicImageRole;
}

/**
 * 音乐视效完整场景参数（确定性渲染内核与本地持久化的唯一真相源）
 */
export interface MusicVisualScene {
  /**
   * 画幅比例（16:9 横屏 / 9:16 竖屏 / 1:1 方形）
   */
  aspectRatio: AspectRatio;

  /**
   * 目标渲染与导出帧率
   */
  fps: number;

  /**
   * 当前激活的背景着色器 ID
   */
  shaderId: MusicVisualShaderId;

  /**
   * 全局亮度微调，以百分比表示。
   */
  exposure?: number;

  /**
   * 0–100 的影院暗角强度。
   */
  vignette?: number;

  /**
   * 独立启用字幕区域的动态对比保护。
   */
  enableLyricGuard?: boolean;

  /**
   * 当 shaderId 为 custom 时保存的 GLSL 300 es 片段着色器源码
   */
  customFragmentShader?: string;

  /**
   * 由宿主校验的旧版声明式 3D 舞台（与 `custom3dProgram` 互斥）。
   */
  custom3dScene?: Custom3DSceneSpec;

  /**
   * 由宿主校验并在隔离沙箱运行的开放程序化 3D 舞台（与 `custom3dScene` 互斥）。
   */
  custom3dProgram?: Custom3DProgramSpec;

  /**
   * 时间轴求值产生的当前段 3D 镜头覆盖，持久化使用段落内的原始参数。
   */
  camera3dPatch?: Custom3DCameraPatch;

  /**
   * 场景五色色板
   */
  palette: ThemePalette;

  /**
   * 音频驱动视觉响应强度（0.2~1.6）
   */
  intensity: number;

  /**
   * 背景光影律动基础速度（0.3~2.0）
   */
  speed: number;

  /**
   * 前景视觉主体模式
   */
  foregroundMode: MusicVisualForegroundMode;

  /**
   * 预览与离线合成共用的前景显隐设置。
   */
  foreground?: MusicForegroundVisibility;

  /**
   * 单语歌词显示模式
   */
  lyricStyle: MusicVisualLyricStyle;

  /**
   * 歌词整体时间偏移微调（秒，正值延后、负值提前）
   */
  lyricOffsetSec: number;

  /**
   * 歌词字号缩放倍率（0.7~1.6，默认 1.0；可选增量字段，兼容旧项目兜底为 1.0）
   */
  lyricScale?: number;

  /**
   * 平台安全区参考线预设
   */
  safeAreaPreset: MusicVisualSafeAreaPreset;

  /**
   * 可选创作者频道印记或连载集数文案
   */
  channelWatermark: string;

  /**
   * 最近一次驱动场景生成的自然语言氛围描述
   */
  moodPrompt: string;

  /**
   * 可选 WebGL2 电影级后期配置（v2.2 增量字段，缺省时按电影胶片默认值兜底）
   */
  postFx?: MusicPostFxConfig;

  /**
   * 可选按需开启的智能封面与 AI 构图择位配置（v2.3 增量字段，默认关闭）
   */
  cover?: MusicVisualCoverAsset;

  /**
   * 可选内置参数化本地图片背景配置（当 shaderId === 'image-backdrop' 时驱动舞台背景层）
   */
  backgroundImage?: MusicVisualBackgroundImage;

  /**
   * 可选整曲情绪分镜多段剧本（v2.5 增量字段，默认关闭）
   */
  storyboard?: MusicVisualStoryboard;
}

/**
 * 受控背景图片资产的外部来源与开源许可署名元数据（随项目资产清单与场景持久化，重开项目仍可查验）
 */
export interface MusicAssetAttribution {
  /**
   * 真实素材来源标识
   */
  source: 'openverse' | 'wikimedia' | 'itunes' | 'local';

  /**
   * 作品标题
   */
  title?: string;

  /**
   * 原作者或贡献者名称
   */
  creator?: string;

  /**
   * 实际许可证标识（如 CC0、PDM、CC BY 4.0、CC BY-SA 4.0）
   */
  license?: string;

  /**
   * 原始来源页面 URL（仅接受 http/https）
   */
  sourcePageUrl?: string;
}
