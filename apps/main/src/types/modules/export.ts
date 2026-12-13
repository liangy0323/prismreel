import type { ChildProcess } from 'node:child_process';
import type {
  MusicAudioAssetRef,
  ExportStartResult,
  ExportAudioSourceMode,
  ExportCapabilities,
  ExportMainMessage,
  ExportPixelFormat,
  ExportQualityPreset,
  ExportRendererMessage,
  ExportVideoEncoderKind,
  ExportVideoStreamMode,
} from '@prismreel/shared';

/**
 * FFmpeg 导出命令行构建参数（主进程私有契约）
 */
export interface BuildFfmpegExportArgsInput {
  /**
   * 视频输出宽度（偶数）
   */
  width: number;

  /**
   * 视频输出高度（偶数）
   */
  height: number;

  /**
   * 帧率
   */
  fps: number;

  /**
   * 视频编码画质档位
   */
  quality: ExportQualityPreset;

  /**
   * 输入原始视频帧像素格式（默认 rgba；GPU 直出管线使用 yuv420p 以节省 62.5% 带宽并跳过 CPU swscale）
   */
  pixelFormat?: ExportPixelFormat;

  /**
   * 目标 H.264 视频编码器（默认 libx264，支持 NVENC / AMD AMF / Intel QSV / MediaFoundation / VideoToolbox）
   */
  videoEncoder?: ExportVideoEncoderKind;

  /**
   * 输出 MP4 绝对路径（实际编码阶段写入同目录任务临时文件，成功后原子替换目标路径）
   */
  outputPath: string;

  /**
   * 音频混流模式
   */
  audioMode: ExportAudioSourceMode;

  /**
   * 音频输入文件绝对路径（本地音频或预渲染临时 WAV）
   */
  audioInputPath?: string;

  /**
   * 仅 audioMode 为 source-file 时生效的入点偏移（秒）
   */
  trimStartSec?: number;

  /**
   * 仅 audioMode 为 source-file 时生效的裁剪时长（秒）
   */
  clipDurationSec?: number;

  /**
   * 仅 audioMode 为 source-file 时生效的淡入时长（秒）
   */
  fadeInSec?: number;

  /**
   * 仅 audioMode 为 source-file 时生效的淡出时长（秒）
   */
  fadeOutSec?: number;

  /**
   * 主进程允许的 FFmpeg 音频滤镜，按顺序应用，每项描述一个滤镜。
   */
  audioFilters?: string[];
}

/**
 * WebCodecs 临时纯视频 MP4 与音轨混流参数（主进程私有契约）
 */
export interface BuildFfmpegCompressedMuxArgsInput {
  /**
   * 增量写入完成的临时纯视频 MP4 绝对路径（含完整时间戳与 avcC 配置）
   */
  videoInputPath: string;

  /**
   * 最终临时成片 MP4 绝对路径
   */
  outputPath: string;

  /**
   * 音频混流模式
   */
  audioMode: ExportAudioSourceMode;

  /**
   * 音频输入文件绝对路径（本地音频或预渲染临时 WAV）
   */
  audioInputPath?: string;

  /**
   * 仅 audioMode 为 source-file 时生效的入点偏移（秒）
   */
  trimStartSec?: number;

  /**
   * 仅 audioMode 为 source-file 时生效的裁剪时长（秒）
   */
  clipDurationSec?: number;

  /**
   * 仅 audioMode 为 source-file 时生效的淡入时长（秒）
   */
  fadeInSec?: number;

  /**
   * 仅 audioMode 为 source-file 时生效的淡出时长（秒）
   */
  fadeOutSec?: number;

  /**
   * 主进程允许的 FFmpeg 音频滤镜
   */
  audioFilters?: string[];
}

/**
 * 成片双流完整性校验入参（用于阻止 FFmpeg 退出码为 0 但静默丢失音轨或帧数不符的假成功）
 */
export interface VerifyExportedMp4Input {
  /**
   * 随包 FFmpeg 可执行路径
   */
  ffmpegPath: string;

  /**
   * 待验收的临时成片 MP4 绝对路径
   */
  filePath: string;

  /**
   * 预期视频总帧数
   */
  expectedFrames: number;

  /**
   * 本次导出是否声明包含音轨
   */
  expectAudio: boolean;

  /**
   * 预期有效时长（秒）
   */
  expectedDurationSec: number;

  /**
   * 中止校验子进程的取消信号
   */
  signal: AbortSignal;
}

/**
 * 成片双流完整性校验结果
 */
export interface VerifyExportedMp4Result {
  /**
   * 校验是否全部通过
   */
  ok: boolean;

  /**
   * 校验未通过时的可读原因
   */
  reason?: string;
}

/**
 * 增量写入纯视频 H.264 临时 MP4 容器的写入器契约
 */
export interface IncrementalMp4VideoWriter {
  /**
   * 写入单帧 AVCC 压缩视频样本并立即落盘
   */
  appendSample: (chunk: Buffer, timestampUs: number, durationUs: number, isKey: boolean) => Promise<void>;

  /**
   * 回填 mdat 64 位长度并追加标准 moov 元数据原子后关闭文件句柄
   */
  finalize: () => Promise<void>;

  /**
   * 异常或取消时安全关闭文件句柄
   */
  abort: () => Promise<void>;
}

/**
 * 各画质档位对应的目标码率、峰值码率、VBV 缓冲与 2 秒 GOP 参数
 */
export interface VideoBitrateProfile {
  /**
   * 目标平均码率（kbps）
   */
  targetKbps: number;

  /**
   * VBR 峰值上限码率（kbps）
   */
  maxKbps: number;

  /**
   * VBV 码率缓冲窗口（kbps）
   */
  bufKbps: number;

  /**
   * 关键帧间隔（约 2 秒）
   */
  gopFrames: number;
}

/**
 * 平台默认导出目录解析器的可注入依赖（零 Electron 依赖，支持跨平台纯 Node 单元测试）
 */
export interface ResolvePlatformExportDirInput {
  /**
   * 目标运行平台（如 win32 / darwin / linux）
   */
  platform: NodeJS.Platform;

  /**
   * 校验指定磁盘根目录是否存在的探针（Windows 下检测 D:\）
   */
  pathExists: (targetPath: string) => boolean;

  /**
   * 确保目录已创建且具备真实写权限的探针
   */
  ensureWritable: (dirPath: string) => boolean;

  /**
   * 系统标准「下载」目录
   */
  downloadsDir: string;

  /**
   * 系统标准「视频 / 影片」目录
   */
  videosDir: string;

  /**
   * 系统标准「桌面」目录
   */
  desktopDir: string;
}

/**
 * 抽象主进程侧双向导出消息端口（兼容 Electron `MessagePortMain` 与纯 Node 单测替身）
 */
export interface ExportSessionPort {
  /**
   * 将确认或错误事件送回渲染端
   */
  postMessage: (message: ExportMainMessage) => void;
  /**
   * 接收渲染端提交的帧和会话控制消息
   */
  on(
    event: 'message',
    listener: (event: {
      /**
       * 渲染端经端口发来的导出控制消息或帧数据
       */
      data: ExportRendererMessage;
    }) => void
  ): void;
  /**
   * 监听对端关闭以收尾未完成的导出
   */
  on(event: 'close', listener: () => void): void;
  /**
   * 在安装监听后开始分发消息
   */
  start: () => void;
  /**
   * 关闭端口并停止接收新帧
   */
  close: () => void;
}

/**
 * 抽象发起导出请求的渲染窗口宿主适配器（支持显式注册与注销 `destroyed` 监听，防止监听累积泄漏）
 */
export interface ExportSessionWindowAdapter {
  /**
   * 检测发起导出的窗口是否已销毁
   */
  isDestroyed: () => boolean;
  /**
   * 向发起窗口转交渲染端专属端口
   */
  postExportPort: (transferPort: unknown) => void;
  /**
   * 窗口销毁时触发会话清理
   */
  onDestroyed: (listener: () => void) => void;
  /**
   * 导出结束后移除对应的销毁监听
   */
  offDestroyed: (listener: () => void) => void;
}

/**
 * 导出会话管理器可注入的底层依赖（零 Electron 依赖，供真实服务与隔离回归单测复用）
 */
export interface ExportSessionRuntimeDeps {
  /**
   * 查找可执行的 FFmpeg 文件，不可用时返回空值
   */
  resolveFfmpegPath: () => string | null;
  /**
   * 探测当前可用的视频编码器
   */
  getCapabilities: () => Promise<ExportCapabilities>;
  /**
   * 取得用户配置或平台默认的导出目录
   */
  getDefaultExportDir: () => string;
  /**
   * 限定可读取的音频素材根目录
   */
  getSourceAssetsRoot?: () => string;
  /**
   * 按工程和音频标识查找受控文件
   */
  resolveSourceAsset?: ExportSourceResolver;
  /**
   * 为单次导出创建独立的双向消息通道
   */
  createChannel: () => {
    /**
     * 主进程收发帧和确认消息的端口
     */
    mainPort: ExportSessionPort;
    /**
     * 移交给渲染窗口的另一端
     */
    rendererPort: unknown;
  };
  /**
   * 使用校验后的编码参数启动 FFmpeg 子进程
   */
  spawnFfmpeg: (ffmpegPath: string, args: string[]) => ChildProcess;
  /**
   * 替换目标文件前校验临时成片的音视频流完整性（支持取消；单测可注入模拟实现）
   */
  verifyExportedFile?: (input: VerifyExportedMp4Input) => Promise<VerifyExportedMp4Result>;
  /**
   * 限制离线混音产生的 WAV 字节数
   */
  maxRenderedWavBytes?: number;
  /**
   * 限制已提交但尚未收到写入确认的原始帧数
   */
  creditWindow?: number;
  /**
   * 限制已提交但尚未收到写入确认的压缩帧数
   */
  compressedCreditWindow?: number;
}

/**
 * 按提交顺序等待写入 FFmpeg 标准输入或临时 MP4 容器的二进制帧。
 */
export interface QueuedFrame {
  /**
   * 渲染端提交的连续帧序号
   */
  seq: number;
  /**
   * 待写入编码器或临时容器的单帧数据
   */
  chunk: Buffer;
  /**
   * 压缩帧展示时间戳（微秒，仅 webcodecs-h264 模式存在）
   */
  timestampUs?: number;
  /**
   * 压缩帧持续时长（微秒，仅 webcodecs-h264 模式存在）
   */
  durationUs?: number;
  /**
   * 是否为关键帧（仅 webcodecs-h264 模式存在）
   */
  isKey?: boolean;
}

/**
 * 单个导出会话持有的窗口、端口、编码进程和临时文件。结束时由会话统一回收。
 */
export interface ActiveExportSession {
  /**
   * 本次导出的唯一标识
   */
  readonly id: string;
  /**
   * 会话开始的毫秒时间戳，用于计算导出耗时
   */
  readonly startedAt: number;
  /**
   * 发起本次任务的窗口适配器
   */
  readonly win: ExportSessionWindowAdapter;
  /**
   * 取消导出时与窗口解绑的销毁回调
   */
  readonly onWindowDestroyed: () => void;
  /**
   * 本次导出采用的视频流传输模式
   */
  streamMode: ExportVideoStreamMode;
  /**
   * 区分准备资源、接收帧、可取消收尾校验、不可逆原子提交与已完成清理的状态
   */
  phase: 'preparing' | 'running' | 'finalizing' | 'committing' | 'settled';
  /**
   * 编码成功后交给用户的文件路径
   */
  finalOutputPath: string | null;
  /**
   * 与成片位于同一目录的临时成片路径
   */
  tempOutputPath: string | null;
  /**
   * WebCodecs 模式下增量写入的临时纯视频 MP4 路径
   */
  tempVideoPath: string | null;
  /**
   * 本次离线混音生成的临时音轨路径
   */
  tempAudioPath: string | null;
  /**
   * 当前接收帧数据或执行混流的编码进程
   */
  child: ChildProcess | null;
  /**
   * 接收渲染端二进制帧的本地端口
   */
  port: ExportSessionPort | null;
  /**
   * 由画幅尺寸和像素格式确定的单帧字节数（仅 raw 模式使用）
   */
  expectedFrameBytes: number;
  /**
   * 通过序号和长度校验的累计帧数
   */
  receivedFrames: number;
  /**
   * 按序等待编码器或临时容器接收的帧
   */
  readonly queue: QueuedFrame[];
  /**
   * 压缩模式下当前在途未确认的累计字节数
   */
  inFlightBytes: number;
  /**
   * 已完成写入的帧数，用于回报导出进度
   */
  encodedFrames: number;
  /**
   * 是否已启动队列写入循环，避免并发写入
   */
  draining: boolean;
  /**
   * 是否收到结束请求，需等待剩余帧写完
   */
  finishRequested: boolean;
  /**
   * 是否已经收到用户取消或窗口退出信号
   */
  canceled: boolean;
  /**
   * 保留编码器标准错误末尾的有限诊断内容
   */
  stderrTail: string;
  /**
   * 窗口销毁回调是否已解绑，防止重复移除
   */
  listenerDetached: boolean;
  /**
   * 终止编码或校验并等待临时文件清理
   */
  cancel: () => Promise<void>;
}

/**
 * 通过所属工程和素材标识解析编码器可读取的本地音轨路径。
 */
export type ExportSourceResolver = (ref: MusicAudioAssetRef) => Promise<string>;

/**
 * 管理导出会话的启动、取消与资源回收
 */
export interface ExportSessionManager {
  /**
   * 登记经保存对话框确认的路径
   */
  registerApprovedSavePath: (filePath: string) => void;
  /**
   * 返回最近成功导出的文件位置
   */
  getLastExportedFilePath: () => string | null;
  /**
   * 检查路径是否属于本次运行近期成功导出的成片白名单
   */
  isRecentExportedFilePath: (targetPath: string) => boolean;
  /**
   * 检查是否有正在处理的导出任务
   */
  hasActiveExport: () => boolean;
  /**
   * 校验选项并为目标窗口启动导出
   */
  startExportSession: (win: ExportSessionWindowAdapter, rawOptions: unknown) => Promise<ExportStartResult>;
  /**
   * 响应用户取消当前任务的请求
   */
  cancelActiveExport: () => Promise<void>;
  /**
   * 窗口关闭时释放当前导出会话
   */
  disposeActiveExport: () => Promise<void>;
}
