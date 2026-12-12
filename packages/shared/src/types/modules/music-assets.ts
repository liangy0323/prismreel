import type { MusicAssetAttribution, MusicCoverCandidate, MusicCoverSource } from './music-visual';

/**
 * 项目内已导入且磁盘可用的图片资产轻量摘要（用于列表、持久化引用与 AI 导演上下文）
 */
export interface MusicProjectImageAssetSummary {
  /**
   * 项目内受控资产唯一 ID
   */
  assetId: string;

  /**
   * 原始展示文件名
   */
  fileName: string;

  /**
   * 图片实际 MIME 类型
   */
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';

  /**
   * 规范化落盘后的像素宽度
   */
  width: number;

  /**
   * 规范化落盘后的像素高度
   */
  height: number;

  /**
   * 落盘文件字节体积
   */
  byteLength: number;

  /**
   * 可选外部开源图库来源、作者、原始页面与许可证署名元数据
   */
  attribution?: MusicAssetAttribution;
}

/**
 * 向主进程导入项目本地图片资产的入参（二选一：经用户确认的磁盘路径，或二进制字节流）
 */
export interface ImportMusicImageAssetInput {
  /**
   * 归属项目 ID
   */
  projectId: string;

  /**
   * 可选由用户点选、拖入或显式确认的本机绝对路径
   */
  sourcePath?: string | null;

  /**
   * 可选文件原始二进制字节（当无本地路径时使用）
   */
  bytes?: Uint8Array;

  /**
   * 展示用原始文件名
   */
  fileName?: string;

  /**
   * 可选来源与许可署名元数据（导入开源 CC 候选图时随图片文件一并持久化）
   */
  attribution?: MusicAssetAttribution;
}

/**
 * 从主进程读取项目图片资产二进制数据的入参
 */
export interface ReadMusicImageAssetInput {
  /**
   * 归属项目 ID
   */
  projectId: string;

  /**
   * 受控图片资产 ID
   */
  assetId: string;
}

/**
 * 主进程返回的项目图片资产二进制载荷（零 Base64 开销）
 */
export interface LocalImageBinaryPayload extends MusicProjectImageAssetSummary {
  /**
   * 原始图像字节流
   */
  data: Uint8Array;
}

/**
 * 发起主进程 4 级零 Key 封面解析的入参
 */
export interface ResolveMusicCoverInput {
  /**
   * 本地音频绝对路径（优先提取内嵌 APIC/FLAC/M4A 封面与同目录图片）
   */
  localPath?: string | null;

  /**
   * 歌曲主标题
   */
  trackTitle?: string;

  /**
   * 歌手或创作者名
   */
  artist?: string;

  /**
   * 音频精确时长（秒，用于 iTunes 防串歌校验）
   */
  durationSec?: number;

  /**
   * 可选由 AI 或歌词提炼的英文摄影意境关键词（供 Openverse 检索）
   */
  moodKeywords?: string;

  /**
   * 是否允许在线查询免 Key iTunes 与 Openverse（默认 true；离线单测可传 false）
   */
  allowOnline?: boolean;
}

/**
 * 用户手动输入意境词重新检索 Openverse 免 Key 候选图的入参
 */
export interface SearchMusicCoverInput {
  /**
   * 用户输入的中/英文意境检索词
   */
  query: string;

  /**
   * 可选歌名与歌手，供中文空词兜底
   */
  trackTitle?: string;
  artist?: string;

  /**
   * 返回候选图数量上限（默认 4，最多 6）
   */
  limit?: number;
}

/**
 * 主进程封面解析与意境搜图统一返回结构
 */
export interface ResolvedMusicCoverResult {
  /**
   * 推荐首选封面（未命中时为 null，渲染端可无感降级至程序艺术封面）
   */
  primary: MusicCoverCandidate | null;

  /**
   * 全部可用候选图列表（供面板内一键切换）
   */
  candidates: MusicCoverCandidate[];

  /**
   * 主封面命中的层级来源
   */
  source: MusicCoverSource | 'none';

  /**
   * 实际使用的 Openverse 意境检索词（便于用户二次微调搜索）
   */
  searchQuery: string;

  /**
   * 面向用户的简明中文状态提示
   */
  message: string;
}

/**
 * 在工程归属目录中标识一项已选择的本机音频或附属文件。
 */
export interface MusicLyricQuery extends MusicAudioAssetRef {
  trackTitle?: string;
  artist?: string;
  durationSec?: number;
  allowOnline?: boolean;
}
export interface MusicLyricResult {
  trackTitle: string;
  artist: string;
  source: 'embedded' | 'sibling' | 'lrclib' | 'none';
  text: string;
  message: string;
}
export interface MusicAudioAssetRef {
  projectId: string;
  audioId: string;
}

/**
 * 选择音频时优先从本机文件复制，同时获取同目录歌词与封面。
 */
export interface ImportMusicAudioInput {
  projectId: string;
  fileName: string;
  sourcePath?: string;
  bytes?: Uint8Array;
}

/**
 * 工坊受控媒体桥接，仅返回展示用文件名和项目范围内的资源编号。
 */
export interface MusicAssetsAPI {
  importAudioAsset(input: ImportMusicAudioInput): Promise<{ audioId: string; fileName: string }>;
  readAudioFile(input: MusicAudioAssetRef): Promise<{ fileName: string; data: Uint8Array }>;
  resolveLyrics(input: MusicLyricQuery): Promise<MusicLyricResult>;
  importImageAsset(input: ImportMusicImageAssetInput): Promise<MusicProjectImageAssetSummary>;
  readImageAsset(input: ReadMusicImageAssetInput): Promise<LocalImageBinaryPayload>;
  listImageAssets(projectId: string): Promise<MusicProjectImageAssetSummary[]>;
  resolveCover(
    input: Omit<ResolveMusicCoverInput, 'localPath'> & { projectId: string; audioId?: string }
  ): Promise<ResolvedMusicCoverResult>;
  searchCover(input: SearchMusicCoverInput): Promise<ResolvedMusicCoverResult>;
}
