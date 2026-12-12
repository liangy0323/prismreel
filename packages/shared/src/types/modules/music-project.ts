import type { DirectorActionTraceItem } from './director';
import type { AspectRatio, Custom3DCameraPatch, Custom3DSceneSpec } from './scene';
import type {
  AudioTrimRange,
  LyricLine,
  MusicAudioFxPreset,
  MusicCoverSource,
  MusicCoverStyle,
  MusicCoverAnchor,
  MusicPostFxConfig,
  MusicVisualBackgroundImage,
  MusicVisualShaderId,
  MusicVisualLyricStyle,
  MusicVisualSafeAreaPreset,
  MusicVisualStoryboard,
  MusicAssetAttribution,
} from './music-visual';

/**
 * 制作台前景、封面和背景共同使用的色板。
 */
export interface MusicScenePalette {
  bg: string;
  c1: string;
  c2: string;
  c3?: string;
  accent: string;
}

/**
 * 工程封面与从本地受控资产提取的构图信息。
 */
export interface MusicStageCover {
  enabled: boolean;
  source: MusicCoverSource;
  assetId?: string;
  candidateId?: string;
  dataUrl: string;
  title: string;
  attribution?: string;
  licenseAttribution?: MusicAssetAttribution;
  style: MusicCoverStyle;
  placementMode: 'auto-ai' | 'manual';
  position?: { xRatio: number; yRatio: number };
  anchor: MusicCoverAnchor;
  scale: number;
  reason: string;
  extractedPalette: MusicScenePalette;
}

/**
 * 制作台、个人模板和导演版本共用的完整可编辑舞台快照。
 */
export interface MusicStageParams {
  aspectRatio: AspectRatio;
  /** 原创工程在首次生成或手动选择画面前为 null。 */
  shaderId: MusicVisualShaderId | null;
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
  lyricsCleared?: boolean;
  lyricStyle: MusicVisualLyricStyle;
  lyricScale: number;
  lyricOffsetSec: number;
  safeAreaPreset: MusicVisualSafeAreaPreset;
  palette: MusicScenePalette;
  trackTitle: string;
  artist: string;
  manualTrackTitle?: boolean;
  manualArtist?: boolean;
  channelWatermark: string;
  audioFxPreset: MusicAudioFxPreset;
  audioFxIntensity: number;
  playbackRate: number;
  postFx: MusicPostFxConfig;
  cover: MusicStageCover;
}

/** 区分提示词原创、原创续改和灵感作品编辑。 */
export type MusicVisualIntent = 'create' | 'edit-original' | 'edit-inspiration';

/**
 * 新建工程时由起手页或灵感卡提供的元数据。
 */
export interface CreateMusicProjectInput {
  id?: string;
  title: string;
  aspectRatio: AspectRatio;
  prompt?: string;
  modelId?: string | null;
  stage?: MusicStageParams;
  /** 工程随内置灵感创建时展示的本地说明。 */
  inspirationNote?: string;
}

/**
 * 最近工程列表使用的轻量信息。
 */
export interface MusicProjectSummary {
  id: string;
  title: string;
  aspectRatio: AspectRatio;
  prompt: string;
  modelId: string | null;
  createdAt: number;
  updatedAt: number;
}

/**
 * SQLite 工程记录，音轨以归属内的受控标识引用。
 */
export interface MusicProjectRecord extends MusicProjectSummary {
  stage: MusicStageParams | null;
  activeVersionId: string | null;
  audioId: string | null;
  lyrics: LyricLine[];
  trim: AudioTrimRange;
}

/**
 * 手动编辑产生的字段级保存请求。
 */
export type MusicProjectPatch = Partial<
  Pick<MusicProjectRecord, 'stage' | 'activeVersionId' | 'audioId' | 'lyrics' | 'trim' | 'title'>
>;

/**
 * 导演对话与可以恢复的版本快照。
 */
export interface MusicProjectMessage {
  id: string;
  role: 'user' | 'director';
  content: string;
  reasoning?: string;
  durationMs?: number;
  actionTrace?: readonly DirectorActionTraceItem[];
  versionLabel?: string;
  versionTitle?: string;
  modelName?: string;
  snapshot?: MusicStageParams;
}

/**
 * 单笔事务内写入的导演回合及对应舞台结果。
 */
export interface CommitMusicDirectorTurnInput {
  projectId: string;
  stage: MusicStageParams;
  activeVersionId: string | null;
  messages: MusicProjectMessage[];
}

/**
 * 本地个人模板列表项。
 */
export interface MusicTemplateSummary {
  id: string;
  title: string;
  createdAt: number;
}

/**
 * 工程、模板和导演事务的最小受控桌面桥接。
 */
export interface MusicProjectsAPI {
  listProjects(): Promise<MusicProjectSummary[]>;
  getProject(id: string): Promise<MusicProjectRecord | null>;
  createProject(input: CreateMusicProjectInput): Promise<MusicProjectRecord>;
  flushBeforeUnload(id: string, patch: MusicProjectPatch): boolean;
  saveProject(id: string, patch: MusicProjectPatch): Promise<MusicProjectRecord>;
  deleteProject(id: string): Promise<void>;
  listMessages(projectId: string): Promise<MusicProjectMessage[]>;
  commitMusicDirectorTurn(input: CommitMusicDirectorTurnInput): Promise<void>;
  appendMessages(projectId: string, messages: MusicProjectMessage[]): Promise<void>;
  clearMessages(projectId: string): Promise<void>;
  updateTrace(projectId: string, messageId: string, trace: readonly DirectorActionTraceItem[]): Promise<void>;
  listTemplates(): Promise<MusicTemplateSummary[]>;
  saveTemplate(projectId: string, title: string): Promise<MusicTemplateSummary>;
  applyTemplate(templateId: string, title?: string): Promise<MusicProjectRecord>;
  deleteTemplate(templateId: string): Promise<void>;
}
