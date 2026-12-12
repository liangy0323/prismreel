import type { ChildProcess } from 'node:child_process';
import type {
  ExportAudioSourceMode,
  ExportCapabilities,
  ExportMainMessage,
  ExportPixelFormat,
  ExportQualityPreset,
  ExportRendererMessage,
  ExportVideoEncoderKind,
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
  postMessage: (message: ExportMainMessage) => void;
  on(event: 'message', listener: (event: { data: ExportRendererMessage }) => void): void;
  on(event: 'close', listener: () => void): void;
  start: () => void;
  close: () => void;
}

/**
 * 抽象发起导出请求的渲染窗口宿主适配器（支持显式注册与注销 `destroyed` 监听，防止监听累积泄漏）
 */
export interface ExportSessionWindowAdapter {
  isDestroyed: () => boolean;
  postExportPort: (transferPort: unknown) => void;
  onDestroyed: (listener: () => void) => void;
  offDestroyed: (listener: () => void) => void;
}

/**
 * 导出会话管理器可注入的底层依赖（零 Electron 依赖，供真实服务与隔离回归单测复用）
 */
export interface ExportSessionRuntimeDeps {
  resolveFfmpegPath: () => string | null;
  getCapabilities: () => Promise<ExportCapabilities>;
  getDefaultExportDir: () => string;
  getSourceAssetsRoot?: () => string;
  resolveSourceAsset?: (asset: { projectId: string; audioId: string }) => Promise<string>;
  createChannel: () => { mainPort: ExportSessionPort; rendererPort: unknown };
  spawnFfmpeg: (ffmpegPath: string, args: string[]) => ChildProcess;
  maxRenderedWavBytes?: number;
  creditWindow?: number;
}
