import type { MusicAssetAttribution, LyricLine } from '@prismreel/shared';
import type {
  DirectorActionTraceItem,
  DirectorProgressStepItem,
  ExportQualityPreset,
  ExportResolutionPreset,
} from '@prismreel/shared';
import type { MusicStageParams, MusicStageCover, MusicCoverSource as SharedCoverSource } from '@prismreel/shared';
export type { MusicStageParams } from '@prismreel/shared';
import type { LucideIconName } from './ui';

/**
 * 演示任务行增加待开始状态和本地图标。
 */
export interface DirectorProgressRow extends Omit<DirectorProgressStepItem, 'stage' | 'status'> {
  /**
   * 当前条目的唯一标识
   */
  id: string;
  /**
   * 步骤完成后的展示文案
   */
  doneLabel?: string;
  /**
   * 展示在条目旁的图标
   */
  icon?: LucideIconName;
  /**
   * 当前执行状态
   */
  status: DirectorProgressStepItem['status'] | 'pending';
}

/**
 * 导演执行轨迹附加展示图标。
 */
export interface DirectorActionTraceRow extends DirectorActionTraceItem {
  /**
   * 展示在条目旁的图标
   */
  icon?: LucideIconName;
}

/**
 * 左侧精调面板四大直观子分类（按音乐视效创作顺序：声场 → 封面 → 歌词 → 画面）
 */
export type EditorControlSection = 'audio' | 'cover' | 'lyrics' | 'visual';

/**
 * 音乐视效歌词排版模式
 */
export type MusicLyricStyle = 'focus-depth' | 'cinema-line' | 'editorial-kinetic' | 'hidden';

/**
 * 平台安全区参考线预设
 */
export type MusicSafeAreaPreset = 'none' | 'douyin' | 'bilibili' | 'xiaohongshu';

/**
 * 音乐视效场景四通道氛围色板
 */
export interface MusicScenePalette {
  /**
   * 背景基色
   */
  bg: string;
  /**
   * 主色
   */
  c1: string;
  /**
   * 辅助色
   */
  c2: string;
  /**
   * 可选的第三层颜色
   */
  c3?: string;
  /**
   * 强调色
   */
  accent: string;
}

/**
 * 音频片段裁剪区间与首尾淡入淡出参数
 */
export interface AudioTrimRange {
  /**
   * 起点时间，单位秒
   */
  startSec: number;
  /**
   * 终点时间，单位秒
   */
  endSec: number;
  /**
   * 淡入时长，单位秒
   */
  fadeInSec: number;
  /**
   * 淡出时长，单位秒
   */
  fadeOutSec: number;
}

/**
 * 单句同步歌词定义
 */
export type MusicLyricLine = LyricLine;

/**
 * 整曲情绪分镜段落语义分类
 */
export type StoryboardSectionKind = 'intro' | 'verse' | 'chorus' | 'bridge' | 'outro';

/**
 * 整曲情绪分镜段落入段转场效果
 */
export type MusicTransitionStyle = 'crossfade' | 'beat-flash' | 'zoom-cut';

/**
 * 整曲情绪分镜单个段落定义
 */
export interface MusicStoryboardSection {
  /**
   * 当前条目的唯一标识
   */
  id: string;
  /**
   * 分镜段落类别
   */
  kind: StoryboardSectionKind;
  /**
   * 时间轴窄格使用的短标题
   */
  shortLabel: string;
  /**
   * 界面显示名称
   */
  label: string;
  /**
   * 该段使用的舞台风格
   */
  visualStyle: string;
  /**
   * 进入该段时的转场方式
   */
  transition: MusicTransitionStyle;
  /**
   * 起点时间，单位秒
   */
  startSec: number;
  /**
   * 终点时间，单位秒
   */
  endSec: number;
  /**
   * 时间轴色块颜色
   */
  color: string;
}

/**
 * 7 态多维空间与氛围声场预设标识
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
 * 电影后期与虚拟镜头预设档位
 */
export type MusicPostFxPreset = 'clean' | 'cinema' | 'live-punch';

/**
 * 电影后期与虚拟镜头精细参数
 */
export interface MusicPostFxConfig {
  /**
   * 生效的效果预设
   */
  preset: MusicPostFxPreset;
  /**
   * 高光辉光强度
   */
  bloom: number;
  /**
   * 胶片颗粒强度
   */
  grain: number;
  /**
   * 强拍色散强度
   */
  chromaticOnBeat: number;
  /**
   * 强拍推进幅度
   */
  cameraPunch: number;
}

/**
 * 智能封面来源类型
 */
export type MusicCoverSource = SharedCoverSource;

/**
 * 3 种电影级智能封面前景融合形态
 */
export type MusicCoverStyle = 'floating-card' | 'vinyl-sleeve' | 'corner-badge';

/**
 * 智能封面 7 方位构图锚点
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
 * 智能封面候选图条目
 */
export interface MusicCoverCandidate {
  /**
   * 当前条目的唯一标识
   */
  id: string;
  /**
   * 显示标题
   */
  title: string;
  /**
   * 封面素材来源
   */
  source: MusicCoverSource;
  /**
   * 本地封面预览地址
   */
  dataUrl: string;
  /**
   * 封面署名文案
   */
  attribution?: string;
  /**
   * 素材许可及署名信息
   */
  licenseAttribution?: MusicAssetAttribution;
  /**
   * 舞台配色
   */
  palette: MusicScenePalette;
}

/**
 * 智能封面实时配置与 AI 择位状态
 */
export type MusicCoverAsset = MusicStageCover;

/**
 * 导演对话记录条目
 */
export interface EditorDirectorMessage {
  /**
   * 当前条目的唯一标识
   */
  id: string;
  /**
   * 对话发言者
   */
  role: 'user' | 'director';
  /**
   * 消息正文
   */
  content: string;
  /**
   * 导演推理文本
   */
  reasoning?: string;
  /**
   * 耗时，单位毫秒
   */
  durationMs?: number;
  /**
   * 本轮工具调用与执行结果
   */
  actionTrace?: readonly DirectorActionTraceRow[];
  /**
   * 消息对应版本的短标签
   */
  versionLabel?: string;
  /**
   * 版本记录标题
   */
  versionTitle?: string;
  /**
   * 本轮使用的模型名称
   */
  modelName?: string;
  /**
   * 可用于恢复该版本的舞台状态
   */
  snapshot?: MusicStageParams;
}

/**
 * 导出弹窗当前状态机
 */
export type ExportDialogStatus = 'idle' | 'exporting' | 'done' | 'error';

/**
 * 导出弹窗音频摘要信息
 */
export interface ExportDialogAudioSummary {
  /**
   * 本次导出的音轨名称
   */
  trackTitle: string;
  /**
   * 成片时长，单位秒
   */
  durationSec: number;
  /**
   * 选取的音频区间说明
   */
  rangeLabel: string;
  /**
   * 导出音频摘要
   */
  summaryLabel: string;
}

/**
 * 点击开始导出时抛出的参数载荷
 */
export interface ExportDialogStartPayload {
  /**
   * 导出分辨率档位
   */
  resolution: ExportResolutionPreset;
  /**
   * 每秒输出帧数
   */
  fps: 30 | 60;
  /**
   * 编码质量档位
   */
  quality: ExportQualityPreset;
  /**
   * 优先使用硬件编码器
   */
  preferHardwareEncoder: boolean;
  /**
   * 本次导出的本地文件路径
   */
  outputPath?: string;
  /**
   * 无音频时的成片时长，单位秒
   */
  noAudioDurationSec: number;
}

/**
 * 导出执行中的进度快照
 */
export interface ExportProgressSnapshot {
  /**
   * 当前导出阶段
   */
  phase: 'preparing-audio' | 'encoding' | 'finalizing';
  /**
   * 导出完成百分比
   */
  percent: number;
  /**
   * 已完成编码的帧数
   */
  encodedFrames: number;
  /**
   * 计划输出的总帧数
   */
  totalFrames: number;
  /**
   * 当前实际编码帧率
   */
  fpsAchieved: number;
  /**
   * 预计剩余秒数，无法估计时为空
   */
  etaSec: number | null;
  /**
   * 本次实际使用的编码器
   */
  encoderLabel: string;
  /**
   * 送入编码器的帧像素格式
   */
  pixelFormat: 'yuv420p' | 'rgba';
}

/**
 * 导出完成后的成片结果摘要
 */
export interface ExportRunResult {
  /**
   * 本次导出的本地文件路径
   */
  outputPath: string;
  /**
   * 像素宽度
   */
  width: number;
  /**
   * 像素高度
   */
  height: number;
  /**
   * 每秒输出帧数
   */
  fps: 30 | 60;
  /**
   * 成片字节数
   */
  fileSizeBytes: number;
  /**
   * 耗时，单位毫秒
   */
  durationMs: number;
  /**
   * 本次实际使用的编码器
   */
  encoderLabel: string;
}
