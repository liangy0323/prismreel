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
  /**
   * 辅助缩小搜索范围的表演者名称
   */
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
  /**
   * 匹配歌词使用的曲名
   */
  trackTitle?: string;
  /**
   * 检索同名歌曲时用于区分版本的艺人名
   */
  artist?: string;
  /**
   * 用于比对歌词时间轴的音频时长，单位秒
   */
  durationSec?: number;
  /**
   * 用户是否允许在本地未命中时联网匹配歌词
   */
  allowOnline?: boolean;
}

/**
 * 本地或在线歌词匹配的结果，未命中时保留原因供制作台展示。
 */
export interface MusicLyricResult {
  /**
   * 歌词匹配使用或识别出的曲名
   */
  trackTitle: string;
  /**
   * 歌词匹配使用或识别出的艺人名
   */
  artist: string;
  /**
   * 标识音轨内嵌、同目录文件、在线匹配或未命中
   */
  source: 'embedded' | 'sibling' | 'lrclib' | 'none';
  /**
   * 交给歌词时间轴解析器的原始文本
   */
  text: string;
  /**
   * 可以向用户展示的匹配说明或未命中原因
   */
  message: string;
}

/**
 * 通过工程与音轨的组合标识访问本地音频，避免跨进程传递可自由读取的路径。
 */
export interface MusicAudioAssetRef {
  /**
   * 音频所属的工程标识
   */
  projectId: string;
  /**
   * 工程内的音轨标识，不接受任意文件路径
   */
  audioId: string;
}

/**
 * 选择音频时优先从本机文件复制，同时获取同目录歌词与封面。
 */
export interface ImportMusicAudioInput {
  /**
   * 接收该音轨的工程标识
   */
  projectId: string;
  /**
   * 源文件名称，用于识别音频格式并展示
   */
  fileName: string;
  /**
   * 桌面端选定的源文件位置，导入时由主进程校验
   */
  sourcePath?: string;
  /**
   * 无法提供源路径时传递的音频二进制数据
   */
  bytes?: Uint8Array;
}

/**
 * 工坊受控媒体桥接，仅返回展示用文件名和项目范围内的资源编号。
 */
export interface MusicAssetsAPI {
  /**
   * 导入音频并返回工程内可持久化的音轨标识
   */
  importAudioAsset(input: ImportMusicAudioInput): Promise<{
    /**
     * 新导入音轨的受控标识
     */
    audioId: string;
    /**
     * 导入后供界面展示的音频名称
     */
    fileName: string;
  }>;
  /**
   * 校验工程归属后读取音频内容，供解码与波形分析
   */
  readAudioFile(input: MusicAudioAssetRef): Promise<{
    /**
     * 当前读取的音频文件名
     */
    fileName: string;
    /**
     * 可供音频解码的原始字节
     */
    data: Uint8Array;
  }>;
  /**
   * 按本地优先策略解析歌词，联网受用户选项控制
   */
  resolveLyrics(input: MusicLyricQuery): Promise<MusicLyricResult>;
  /**
   * 校验并规范化图片，返回受控资产摘要
   */
  importImageAsset(input: ImportMusicImageAssetInput): Promise<MusicProjectImageAssetSummary>;
  /**
   * 按归属和标识读取图片供舞台解码
   */
  readImageAsset(input: ReadMusicImageAssetInput): Promise<LocalImageBinaryPayload>;
  /**
   * 列出指定工程中已导入的图片元数据
   */
  listImageAssets(projectId: string): Promise<MusicProjectImageAssetSummary[]>;
  /**
   * 根据工程音轨或曲目信息查找可用封面
   */
  resolveCover(
    input: Omit<ResolveMusicCoverInput, 'localPath'> & {
      /**
       * 发起封面查询的工程标识
       */
      projectId: string;
      /**
       * 提取内嵌封面的音轨标识
       */
      audioId?: string;
    }
  ): Promise<ResolvedMusicCoverResult>;
  /**
   * 按用户输入的关键词查询可用封面候选
   */
  searchCover(input: SearchMusicCoverInput): Promise<ResolvedMusicCoverResult>;
}
