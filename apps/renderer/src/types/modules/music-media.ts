import type { Ref, ShallowRef } from 'vue';
import type { MusicAssetAttribution, MusicProjectImageAssetSummary } from '@prismreel/shared';
import type { WebAudioMusicPlayer } from '@/engine/audio/web-audio-player';
import type {
  MusicCoverAnchor,
  MusicCoverCandidate,
  MusicCoverStyle,
  MusicStageParams,
  AudioTrimRange,
  MusicLyricLine,
} from './editor';
import type { ResolveImage } from './studio';
import type { ComposerAttachment } from './ui';

/**
 * 已导入并完成解码的工程图片
 */
export interface LoadedMusicImage {
  /**
   * 可写入工程的素材摘要
   */
  summary: MusicProjectImageAssetSummary;
  /**
   * 供画布绘制的图片
   */
  image: HTMLImageElement;
}

/**
 * 工程图片导入、缓存与读取
 */
export interface MusicAssetsController {
  /**
   * 从文件或已确认的路径导入参考图
   */
  importReference: (source: File | string) => Promise<LoadedMusicImage>;
  /**
   * 导入图片并保留可选的来源信息
   */
  importFile: (file: File, attribution?: MusicAssetAttribution) => Promise<LoadedMusicImage>;
  /**
   * 按素材标识获取可绘制图片
   */
  resolve: ResolveImage;
  /**
   * 当前工程的图片摘要列表
   */
  summaries: ShallowRef<MusicProjectImageAssetSummary[]>;
}

/**
 * 封面查找、智能排版与舞台配色操作
 */
export interface MusicCoverController {
  /**
   * 更换曲目时重置封面状态
   */
  resetTrackCover: () => void;
  /**
   * 导入导演使用的参考图
   */
  importReference: MusicAssetsController['importReference'];
  /**
   * 取消当前封面查询
   */
  cancelCoverLookup: () => void;
  /**
   * 从工程素材生成背景图配置
   */
  resolveBackgroundAsset: (id: string) => Promise<NonNullable<MusicStageParams['backgroundImage']>>;
  /**
   * 为舞台提供图片
   */
  resolveImage: ResolveImage;
  /**
   * 可供舞台使用的工程图片
   */
  assetSummaries: MusicAssetsController['summaries'];
  /**
   * 匹配到的候选封面
   */
  coverCandidates: Ref<MusicCoverCandidate[]>;
  /**
   * 是否正在查找封面
   */
  isResolvingCover: Ref<boolean>;
  /**
   * 封面操作的状态提示
   */
  coverStatusMessage: Ref<string>;
  /**
   * 将本地图片设为舞台背景
   */
  handleUploadBackgroundImage: (file: File) => Promise<void>;
  /**
   * 根据当前构图重新计算封面位置
   */
  handleRecomputeCoverPlacement: () => Promise<void>;
  /**
   * 启用智能封面布局
   */
  handleEnableSmartCover: () => Promise<void>;
  /**
   * 隐藏舞台封面
   */
  handleDisableCover: () => void;
  /**
   * 切换封面样式
   */
  handleSelectCoverStyle: (style: MusicCoverStyle) => void;
  /**
   * 调整封面对齐位置
   */
  handleSelectCoverAnchor: (anchor: MusicCoverAnchor) => void;
  /**
   * 更新封面缩放比例
   */
  handleUpdateCoverScale: (scale: number) => void;
  /**
   * 应用候选封面并按需自动排版
   */
  handleSelectCoverCandidate: (candidate: MusicCoverCandidate, autoPlace?: boolean) => Promise<void>;
  /**
   * 按关键词搜索封面
   */
  handleSearchCover: (query: string) => Promise<void>;
  /**
   * 使用本地图片替换封面
   */
  handleUploadCustomCover: (file: File) => Promise<void>;
  /**
   * 将封面提取的配色应用到舞台
   */
  handleApplyCoverPalette: () => void;
}

/**
 * 逐帧读取的普通时钟快照
 */
export interface MusicClockState {
  /**
   * 播放是否进行中
   */
  playing: boolean;
  /**
   * 是否使用本地音频时钟
   */
  hasAudio: boolean;
  /**
   * 播放区间起点，单位为秒
   */
  start: number;
  /**
   * 播放区间终点，单位为秒
   */
  end: number;
  /**
   * 是否启用环绕声效果
   */
  enable8D: boolean;
}

/**
 * 音频播放与无音频预览共用的播放控制
 */
export interface MusicPlaybackController {
  /**
   * 底层音频播放器
   */
  player: WebAudioMusicPlayer;
  /**
   * 选中的音频区间
   */
  trim: Ref<AudioTrimRange>;
  /**
   * 界面显示的播放状态
   */
  isPlaying: Ref<boolean>;
  /**
   * 是否静音
   */
  isMuted: Ref<boolean>;
  /**
   * 同步至时间轴的播放位置，单位为秒
   */
  currentTimeSec: Ref<number>;
  /**
   * 跳转到指定秒数
   */
  handleSeek: (nextSec: number) => void;
  /**
   * 切换播放与暂停
   */
  handleTogglePlay: () => Promise<void>;
  /**
   * 暂停当前播放
   */
  pausePlayback: () => void;
  /**
   * 无音频时的预览时长，单位为秒
   */
  previewDurationSec: number;
  /**
   * 渲染循环使用的非响应式时钟状态
   */
  readonly clockState: MusicClockState;
  /**
   * 逐帧读写的内部时间，单位为秒
   */
  time: number;
}

/**
 * 制作台的音频导入、波形与歌词状态
 */
export interface MusicImportController {
  /**
   * 与导入曲目联动的播放控制
   */
  playback: MusicPlaybackController;
  /**
   * 当前音频名称
   */
  audioName: Ref<string>;
  /**
   * 音频总时长，单位为秒
   */
  audioDurationSec: Ref<number>;
  /**
   * 是否已有本地音频
   */
  hasLocalAudio: Ref<boolean>;
  /**
   * 音频加载是否失败
   */
  audioFailed: Ref<boolean>;
  /**
   * 是否正在读取、解码或入库本地音频
   */
  isLoadingAudio: Ref<boolean>;
  /**
   * 当前正在解析的新音频文件名，解析完成后清空
   */
  loadingAudioName: Ref<string>;
  /**
   * 时间轴绘制所需的波形峰值
   */
  waveformPeaks: Ref<number[]>;
  /**
   * 波形分析状态
   */
  waveformStatus: Ref<string>;
  /**
   * 当前曲目的歌词行
   */
  lyrics: Ref<MusicLyricLine[]>;
  /**
   * 是否正在读取或联网匹配歌词
   */
  isMatchingLyrics: Ref<boolean>;
  /**
   * 按需联网匹配歌词
   */
  handleAutoMatchLyrics: (online?: boolean) => Promise<void>;
  /**
   * 应用编辑后的歌词
   */
  handleUpdateLyrics: (next: MusicLyricLine[]) => void;
  /**
   * 打开音频选择器
   */
  handleTriggerAudioPick: () => void;
  /**
   * 释放当前曲目的本地资源
   */
  releaseLocalAudio: () => void;
  /**
   * 加载音频并按需恢复裁剪区间和素材标识
   */
  applyLocalAudioFile: (source: File | Promise<File>, savedTrim?: AudioTrimRange, savedAudioId?: string | null) => void;
  /**
   * 等待当前音频准备完成
   */
  waitForAudio: () => Promise<void>;
  /**
   * 将创作输入框的附件应用到工程
   */
  applyAttachments: (attachments: readonly ComposerAttachment[]) => Promise<string[]>;
  /**
   * 准备导演生成所需的附件上下文
   */
  prepareDirectorContext: (attachments: readonly ComposerAttachment[]) => Promise<string[]>;
  /**
   * 读取文件选择器中的音频
   */
  handleAudioFileChange: (event: Event) => void;
  /**
   * 接收拖入舞台的文件
   */
  handleStageDrop: (event: DragEvent) => void;
  /**
   * 当前音频的工程素材标识
   */
  readonly currentAudioId: string | undefined;
  /**
   * 当前使用的音频文件
   */
  readonly currentAudioFile: File | undefined;
  /**
   * 与音频一起导入的歌词文件
   */
  companionLrc: File | undefined;
}
