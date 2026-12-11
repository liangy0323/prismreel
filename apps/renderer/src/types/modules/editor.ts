import type {
  DirectorActionTraceItem,
  DirectorProgressStepItem,
  Custom3DCameraPatch,
  Custom3DSceneSpec,
  ExportQualityPreset,
  ExportResolutionPreset,
  MusicVisualBackgroundImage,
  MusicVisualShaderId,
  MusicVisualStoryboard,
} from '@prismreel/shared';
import type { AspectRatio } from '@/layouts/types';
import type { LucideIconName } from './ui';

/**
 * 演示任务行增加待开始状态和本地图标。
 */
export interface DirectorProgressRow extends Omit<DirectorProgressStepItem, 'stage' | 'status'> {
  id: string;
  doneLabel?: string;
  icon?: LucideIconName;
  status: DirectorProgressStepItem['status'] | 'pending';
}

/**
 * 导演执行轨迹附加展示图标。
 */
export interface DirectorActionTraceRow extends DirectorActionTraceItem {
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
  bg: string;
  c1: string;
  c2: string;
  c3?: string;
  accent: string;
}

/**
 * 音频片段裁剪区间与首尾淡入淡出参数
 */
export interface AudioTrimRange {
  startSec: number;
  endSec: number;
  fadeInSec: number;
  fadeOutSec: number;
}

/**
 * 单句同步歌词定义
 */
export interface MusicLyricLine {
  timeSec: number;
  text: string;
}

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
  id: string;
  kind: StoryboardSectionKind;
  shortLabel: string;
  label: string;
  visualStyle: string;
  transition: MusicTransitionStyle;
  startSec: number;
  endSec: number;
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
  preset: MusicPostFxPreset;
  bloom: number;
  grain: number;
  chromaticOnBeat: number;
  cameraPunch: number;
}

/**
 * 智能封面来源类型
 */
export type MusicCoverSource = 'embedded' | 'sibling' | 'itunes' | 'openverse' | 'custom' | 'procedural';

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
  id: string;
  title: string;
  source: MusicCoverSource;
  dataUrl: string;
  attribution?: string;
  palette: MusicScenePalette;
}

/**
 * 智能封面实时配置与 AI 择位状态
 */
export interface MusicCoverAsset {
  enabled: boolean;
  source: MusicCoverSource;
  dataUrl: string;
  title: string;
  attribution?: string;
  style: MusicCoverStyle;
  placementMode: 'auto-ai' | 'manual';
  position?: { xRatio: number; yRatio: number };
  anchor: MusicCoverAnchor;
  scale: number;
  reason: string;
  extractedPalette: MusicScenePalette;
}

/**
 * 音乐视效制作台核心可调参数快照（支持版本回滚与实时舞台响应）
 */
export interface MusicStageParams {
  aspectRatio: AspectRatio;
  shaderId: MusicVisualShaderId;
  customFragmentShader?: string;
  custom3dScene?: Custom3DSceneSpec;
  camera3dPatch?: Custom3DCameraPatch;
  backgroundImage?: MusicVisualBackgroundImage & { url: string };
  storyboard?: MusicVisualStoryboard;
  enableSoundRail: boolean;
  intensity: number;
  speed: number;
  exposure: number;
  vignette: number;
  enableLyricGuard: boolean;
  lyricStyle: MusicLyricStyle;
  lyricScale: number;
  lyricOffsetSec: number;
  safeAreaPreset: MusicSafeAreaPreset;
  palette: MusicScenePalette;
  trackTitle: string;
  artist: string;
  channelWatermark: string;
  audioFxPreset: MusicAudioFxPreset;
  audioFxIntensity: number;
  playbackRate: number;
  postFx: MusicPostFxConfig;
  cover: MusicCoverAsset;
}

/**
 * 导演对话记录条目
 */
export interface EditorDirectorMessage {
  id: string;
  role: 'user' | 'director';
  content: string;
  reasoning?: string;
  durationMs?: number;
  actionTrace?: readonly DirectorActionTraceRow[];
  versionLabel?: string;
  versionTitle?: string;
  modelName?: string;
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
  trackTitle: string;
  durationSec: number;
  rangeLabel: string;
  summaryLabel: string;
}

/**
 * 点击开始导出时抛出的参数载荷
 */
export interface ExportDialogStartPayload {
  resolution: ExportResolutionPreset;
  fps: 30 | 60;
  quality: ExportQualityPreset;
  preferHardwareEncoder: boolean;
  outputPath?: string;
  noAudioDurationSec: number;
}

/**
 * 导出执行中的进度快照
 */
export interface ExportProgressSnapshot {
  phase: 'preparing-audio' | 'encoding' | 'finalizing';
  percent: number;
  encodedFrames: number;
  totalFrames: number;
  fpsAchieved: number;
  etaSec: number | null;
  encoderLabel: string;
  pixelFormat: 'yuv420p' | 'rgba';
}

/**
 * 导出完成后的成片结果摘要
 */
export interface ExportRunResult {
  outputPath: string;
  width: number;
  height: number;
  fps: 30 | 60;
  fileSizeBytes: number;
  durationMs: number;
  encoderLabel: string;
}
