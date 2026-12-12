import type { AudioTrimRange, ExportAudioOptions, ExportStartOptions } from '@prismreel/shared';
import type { AnalyzedAudioTrack } from './engine-audio';
import type { ExportProgressSnapshot, ExportRunResult, MusicStageParams } from './editor';
import type { ForegroundOverlayContext } from './engine-rendering';
import type { ResolveImage } from './studio';

/**
 * 在导出完成前保留的结果与取消入口。
 */
export interface ExportTaskHandle {
  /**
   * 等待导出完成或失败
   */
  promise: Promise<ExportRunResult>;
  /**
   * 请求中断并等待资源回收
   */
  cancel: () => Promise<void>;
}

/**
 * 启动离线合成所需的编码参数与逐帧回调。
 */
export interface Mp4ExportOptions {
  /**
   * 帧率、像素格式与编码参数
   */
  start: ExportStartOptions & {
    /**
     * 传给编码器的目标帧率
     */
    fps: 30 | 60;
    /**
     * 送往编码器的帧缓冲格式
     */
    pixelFormat: 'rgba' | 'yuv420p';
  };
  /**
   * 按取消信号准备待封装的音频
   */
  prepareAudio?: (signal: AbortSignal) => Promise<ExportAudioOptions>;
  /**
   * 按帧序号与时间生成二进制画面
   */
  produceFrame: (sequence: number, time: number) => Promise<ArrayBuffer>;
  /**
   * 低频报告导出进度
   */
  onProgress: (progress: ExportProgressSnapshot) => void;
}

/**
 * 启动导出时冻结的工程状态和素材引用。
 */
export interface ExportSnapshot {
  /**
   * 解析分镜图片素材
   */
  resolveImage: ResolveImage;
  /**
   * 当前舞台参数
   */
  stage: MusicStageParams;
  /**
   * 音频裁剪区间
   */
  trim: AudioTrimRange;
  /**
   * 离线分析得到的音频数据
   */
  track: AnalyzedAudioTrack | null;
  /**
   * 当前音频素材
   */
  audio: AudioBuffer | null;
  /**
   * 成片是否需要合入音频
   */
  hasAudio: boolean;
  /**
   * 主进程可直接读取的工程音频引用
   */
  sourceAsset?: {
    /**
     * 原始音轨所属工程标识
     */
    projectId: string;
    /**
     * 项目内的原始音轨标识
     */
    audioId: string;
  };
  /**
   * 封面与歌词等前景绘制参数
   */
  overlay: ForegroundOverlayContext;
  /**
   * 保存对话框的建议文件名
   */
  suggestedFileName: string;
}
