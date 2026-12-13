import type {
  AspectRatio,
  AudioTrimRange,
  ExportAudioOptions,
  ExportResolutionPreset,
  ExportStartOptions,
} from '@prismreel/shared';
import type { AnalyzedAudioTrack } from './engine-audio';
import type { ExportProgressSnapshot, ExportRunResult, MusicStageParams } from './editor';
import type { ForegroundOverlayContext } from './engine-rendering';
import type { ResolveImage } from './studio';

/**
 * 全局后台导出任务的运行状态。
 */
export type ExportTaskStatus = 'queued' | 'exporting' | 'done' | 'error';

/**
 * 全局导出队列中的单条任务视图模型（供右下角任务悬浮面板展示）。
 */
export interface ExportTaskItem {
  /**
   * 队列内唯一任务编号
   */
  id: string;
  /**
   * 所属工程标识
   */
  projectId: string;
  /**
   * 展示在任务列表中的作品或音轨标题
   */
  title: string;
  /**
   * 导出目标画幅
   */
  aspectRatio: AspectRatio;
  /**
   * 导出分辨率档位
   */
  resolution: ExportResolutionPreset;
  /**
   * 导出帧率
   */
  fps: 30 | 60;
  /**
   * 当前任务状态
   */
  status: ExportTaskStatus;
  /**
   * 入队时间戳
   */
  createdAt: number;
  /**
   * 最近一次进度快照
   */
  progress: ExportProgressSnapshot | null;
  /**
   * 导出成功后的成片结果
   */
  result: ExportRunResult | null;
  /**
   * 导出失败时的可读原因
   */
  errorMessage: string;
}

/**
 * 向全局后台导出队列提交任务时的元信息。
 */
export interface ExportTaskMeta {
  /**
   * 所属工程标识
   */
  projectId: string;
  /**
   * 展示标题
   */
  title: string;
  /**
   * 画面比例
   */
  aspectRatio: AspectRatio;
  /**
   * 分辨率档位
   */
  resolution: ExportResolutionPreset;
  /**
   * 输出帧率
   */
  fps: 30 | 60;
}

/**
 * 提交导出任务到全局队列后的即时回执。
 */
export type ExportEnqueueResult =
  | {
      /**
       * 任务已成功入队
       */
      ok: true;
      /**
       * 分配的任务编号
       */
      taskId: string;
      /**
       * 当前在待完成队列中的位置（0 表示立刻开始编码，>= 1 表示正在排队）
       */
      position: number;
    }
  | {
      /**
       * 因校验未通过或队列已满被拒绝
       */
      ok: false;
      /**
       * 拒绝原因说明
       */
      reason: string;
    };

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
 * 探测通过后的 WebCodecs H.264 编码器协商配置。
 */
export interface WebCodecsResolvedConfig {
  /**
   * 协商通过的 H.264 RFC 6381 编解码器字符串（如 avc1.64002a）
   */
  codec: string;
  /**
   * 目标输出宽度
   */
  width: number;
  /**
   * 目标输出高度
   */
  height: number;
  /**
   * 目标输出帧率
   */
  fps: 30 | 60;
  /**
   * 目标平均码率（bps）
   */
  bitrate: number;
  /**
   * 关键帧间隔（帧数，约 2 秒）
   */
  gopFrames: number;
}

/**
 * 启动 WebCodecs GPU 零读回离线合成所需的编码参数与逐帧回调。
 */
export interface WebCodecsMp4ExportOptions {
  /**
   * 主进程导出会话基础参数
   */
  start: ExportStartOptions & {
    /**
     * 目标输出帧率
     */
    fps: 30 | 60;
  };
  /**
   * 经能力探测确认的 WebCodecs 配置
   */
  codecConfig: WebCodecsResolvedConfig;
  /**
   * 按取消信号准备待封装音频与预热场景资源
   */
  prepareAudio?: (signal: AbortSignal) => Promise<ExportAudioOptions>;
  /**
   * 按帧序号与时间在离屏 WebGL2 画布上合成单帧 RGBA 画面，返回供 VideoFrame 直接采样的画布
   */
  produceCanvas: (sequence: number, time: number) => Promise<HTMLCanvasElement>;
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
   * 所属工程标识，供后台任务脱离制作页后独立读取工程内图片素材
   */
  projectId: string;
  /**
   * 展示在全局导出任务面板中的作品标题
   */
  projectTitle: string;
  /**
   * 非桌面环境兜底用的图片解析回调
   */
  resolveImage?: ResolveImage;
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
