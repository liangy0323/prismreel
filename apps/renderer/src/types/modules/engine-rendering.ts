import type { LyricLine, MusicStoryboardSection, MusicVisualScene } from '@prismreel/shared';

import type { ShaderAudioSample, ShaderTransitionSpec } from './engine-webgl';

/**
 * 同时兼容 Canvas 2D `drawImage` 与 WebGL2 `texImage2D` 的位图封面源类型
 */
export type CoverImageSource = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

/**
 * 非活跃景深离焦歌词缓存位图项（供 Canvas 2D 前景复用，避免每帧重复高斯模糊）
 */
export interface BlurredLyricSprite {
  /**
   * 离屏缓存画布
   */
  canvas: HTMLCanvasElement;
  /**
   * 对应逻辑宽度
   */
  logicalW: number;
  /**
   * 对应逻辑高度
   */
  logicalH: number;
}

/**
 * 确定性单帧音频特征，同时驱动 WebGL2 背景着色器与 HiDPI Canvas 2D 前景动效
 */
export interface EngineAudioFrame extends ShaderAudioSample {
  /**
   * 32 段归一化频谱能量数组（每段范围 0~1），供声场光轨等前景视觉实时读取
   */
  spectrum: readonly number[];

  /**
   * 当前时间点所在的音频/预览总时长（秒）
   */
  durationSec: number;

  /**
   * 当前生效的裁剪起点（秒）
   */
  trimStartSec: number;

  /**
   * 当前生效的裁剪终点（秒）
   */
  trimEndSec: number;
}

/**
 * 渲染在前景画布上的文案、歌词与声场状态快照（全部为纯数据普通对象）
 */
export interface ForegroundOverlayContext {
  /**
   * 画面主标题（优先曲目名，缺省回退项目名）
   */
  trackTitle: string;

  /**
   * 歌手或创作者副标题
   */
  artist: string;

  /**
   * 可选左上角创作者频道印记或连载集数
   */
  channelWatermark: string;

  /**
   * 是否开启 8D 环绕声场指示轨
   */
  enable8D: boolean;

  /**
   * 可选副标题声场标识文案（如 `8D 环绕声场` / `Slowed + Reverb` / `Live 场馆声场`，空串不显示）
   */
  audioFxLabel?: string;
  /**
   * 当前实际播放速率
   */
  effectiveRate?: number;

  /**
   * 已按时间升序排列的单语同步歌词数组
   */
  lyrics: readonly LyricLine[];

  /**
   * 可选已解码的智能封面位图源（仅在用户开启智能封面融合后传入，供前景卡片绘制）
   */
  coverImage?: CoverImageSource | null;

  /**
   * 可选已解码的本地图片背景位图源（当场景启用 `image-backdrop` 时传给 WebGL2 背景层）
   */
  backgroundImage?: CoverImageSource | null;
}

/**
 * 某一确定时刻的同步歌词滚动与逐字流光扫色状态（纯函数解析，零帧间累加状态）
 */
export interface LyricTimelineState {
  /**
   * 当前生效歌词行索引；尚未进入第一句或无歌词时为 -1
   */
  activeIndex: number;

  /**
   * 经过确定性弹簧缓动计算后的连续滚动行索引，支持任意时刻跳转与离线步进导出
   */
  displayIndex: number;

  /**
   * 当前句进入后的归一化入场过渡进度（0~1）
   */
  transitionProgress: number;

  /**
   * 当前句的逐字/智能流光扫色归一化进度（0~1），同时驱动真逐字 LRC 与普通逐行 LRC
   */
  lineProgress: number;

  /**
   * 当前句估算或真实演唱时长（秒）
   */
  lineDurationSec: number;
}

/**
 * 杂志潮流爆发排版（editorial-kinetic）对单句歌词的语义层级拆分结果
 */
export interface EditorialLyricPhrases {
  /**
   * 上层铺垫短语（短句爆发时可为空串）
   */
  lead: string;

  /**
   * 主视觉高潮大字短语
   */
  hero: string;
}

/**
 * 双层舞台画布渲染尺寸配置
 */
export interface StageRenderResolution {
  /**
   * 背景 WebGL2 画布像素宽度
   */
  bgWidth: number;

  /**
   * 背景 WebGL2 画布像素高度
   */
  bgHeight: number;

  /**
   * 前景 Canvas 2D 逻辑宽度
   */
  fgWidth: number;

  /**
   * 前景 Canvas 2D 逻辑高度
   */
  fgHeight: number;

  /**
   * 前景 Canvas 2D 高分屏倍率（上限 2，兼顾文字锐利度与合成性能）
   */
  pixelRatio: number;
}

/**
 * 确定性文字可读性护航参数（同时作用于实时舞台与离线 MP4 合成，彻底防止高能亮边吃字）
 */
export interface TextLegibilityProfile {
  /**
   * 曲目主副标题柔和椭圆衬底中心压暗强度（0~0.72）
   */
  titleScrimAlpha: number;

  /**
   * 动态歌词区柔和椭圆衬底中心压暗强度（0~0.76）
   */
  lyricScrimAlpha: number;

  /**
   * 文本底层极细暗边护航描边透明度（0~0.62）
   */
  strokeAlpha: number;

  /**
   * 文本压暗投影透明度（0~0.92）
   */
  shadowAlpha: number;

  /**
   * 柔和压暗衬底基础深色 RGB（轻度融合当前场景底色，绝不显脏灰或生硬黑框）
   */
  scrimRgb: [number, number, number];
}

/**
 * 确定性分镜时间轴在任意时刻 `t` 的求值结果（同时驱动实时 60fps 舞台与 1080p60 离线导出）
 */
export interface EvaluatedStoryboardFrame {
  /**
   * 当前时刻生效的完整渲染场景（已叠加分镜段落覆写与保护字段）
   */
  activeScene: MusicVisualScene;

  /**
   * 处于跨段转场窗口时返回确定性双着色器转场描述符，否则为 null
   */
  transition: ShaderTransitionSpec | null;

  /**
   * 当前命中分镜段落（未启用分镜时为 null）
   */
  activeSection: MusicStoryboardSection | null;

  /**
   * 当前命中分镜段落索引（未启用时为 -1）
   */
  activeIndex: number;
}
