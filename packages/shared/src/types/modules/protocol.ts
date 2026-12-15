import type { PORT_BRIDGE_TAG } from '../../constants/modules/ipc';
import type {
  DirectorActionStatus,
  DirectorErrorCode,
  DirectorProgressStage,
  DirectorSessionCall,
  DirectorToolResult,
} from './director';
import type { StudioTurnRequest, StudioTurnResult } from './studio-protocol';
export type { AgentChatHistoryTurn, StudioTurnRequest, StudioTurnResult } from './studio-protocol';

/**
 * Preload 通过 window.postMessage 向渲染主世界移交 MessagePort 时的载荷格式
 */
export interface PortBridgeWindowMessage {
  /**
   * 协议识别标记，用于过滤非本应用派发的 window message
   */
  tag: typeof PORT_BRIDGE_TAG;

  /**
   * 对应的 IPC 端口通道名（如 export:port 或 agent:port）
   */
  channel: string;
}

/**
 * 渲染进程经导出 MessagePort 发送给主进程的消息协议
 */
export type ExportRendererMessage =
  | {
      /**
       * 单帧原始 RGBA / YUV420p 二进制像素数据（经 MessagePort 原生二进制通道投递，禁止 Base64/JSON 编码）
       */
      type: 'frame';
      /**
       * 帧序号（从 0 递增）
       */
      seq: number;
      /**
       * 原始像素缓冲区
       */
      buffer: ArrayBuffer;
    }
  | {
      /**
       * WebCodecs H.264 解码配置（avcC 描述符），仅在首帧前及配置变更时独立发送
       */
      type: 'video-config';
      /**
       * H.264 AVCDecoderConfigurationRecord（avcC）二进制载荷
       */
      description: ArrayBuffer;
      /**
       * 实际协商通过的编解码器字符串（如 avc1.64002a）
       */
      codec: string;
      /**
       * 视频像素宽度
       */
      width: number;
      /**
       * 视频像素高度
       */
      height: number;
      /**
       * 目标帧率
       */
      fps: number;
    }
  | {
      /**
       * WebCodecs 产出的单帧 H.264（AVCC 格式）压缩数据分片
       */
      type: 'encoded-chunk';
      /**
       * 严格递增的帧序号（从 0 开始）
       */
      seq: number;
      /**
       * 帧展示时间戳（微秒，严格单调递增）
       */
      timestampUs: number;
      /**
       * 帧持续时长（微秒，缺省时按帧率推导）
       */
      durationUs: number;
      /**
       * 是否为 IDR 关键帧
       */
      isKey: boolean;
      /**
       * 压缩 H.264 帧数据
       */
      buffer: ArrayBuffer;
    }
  | {
      /**
       * 通知主进程全部帧已渲染并发送完毕
       */
      type: 'finish';
    }
  | {
      /**
       * 通知主进程主动中止当前导出任务
       */
      type: 'cancel';
    };

/**
 * 主进程经导出 MessagePort 回传给渲染进程的背压与进度消息协议
 */
export type ExportMainMessage =
  | {
      /**
       * FFmpeg 子进程就绪并下发初始背压信用窗口大小
       */
      type: 'ready';
      /**
       * 允许同时在途传输的最大帧数
       */
      initialCredits: number;
    }
  | {
      /**
       * 确认指定帧已写入编码管道或临时容器，归还 1 个背压信用额度
       */
      type: 'ack';
      /**
       * 已确认写入的帧序号
       */
      seq: number;
      /**
       * 累计完成写入的帧总数
       */
      encodedFrames: number;
      /**
       * 本次确认释放的压缩载荷字节数（仅压缩帧路径提供，供渲染端追踪在途字节背压）
       */
      bytesAcked?: number;
    }
  | {
      /**
       * 全部原始帧已送入 FFmpeg，正在进行音视频封装与 faststart 索引写入
       */
      type: 'finalizing';
    }
  | {
      /**
       * 成片已通过验收并进入不可撤销的原子文件替换阶段，不再接受取消
       */
      type: 'committing';
    }
  | {
      /**
       * 主进程已确认中止本次导出并清理临时文件，目标文件未被替换
       */
      type: 'canceled';
    }
  | {
      /**
       * 视频合成导出完成
       */
      type: 'done';
      /**
       * 成片输出路径
       */
      outputPath: string;
      /**
       * 总耗时（毫秒）
       */
      durationMs: number;
      /**
       * 输出 MP4 文件体积（字节）
       */
      fileSizeBytes: number;
    }
  | {
      /**
       * 导出过程中发生不可恢复错误
       */
      type: 'error';
      /**
       * 可读错误描述
       */
      message: string;
    };

/**
 * 渲染进程经直连端口发送的通用导演消息。
 */
export type AgentClientMessage =
  | {
      /**
       * 销毁已离开工程的内存协议历史。
       */
      type: 'close-tool-session';
      /**
       * 只清理该会话。
       */
      toolSessionId: string;
    }
  | {
      /**
       * 返回一组工具的实际执行结果。
       */
      type: 'tool-call-result';
      /**
       * 对应的回合编号。
       */
      requestId: string;
      /**
       * 按调用顺序返回结果。
       */
      results: DirectorToolResult[];
    }
  | {
      /**
       * 连通性探针。
       */
      type: 'ping';
      /**
       * 客户端发送时间戳。
       */
      timestamp: number;
    }
  | {
      /**
       * 中止当前请求。
       */
      type: 'cancel';
      /**
       * 要中止的请求编号。
       */
      requestId: string;
    }
  | StudioTurnRequest;

/**
 * 导演进程经直连端口推送的通用消息。
 */
export type AgentServerMessage =
  | {
      /**
       * 请求渲染端在内存草稿中执行工具。
       */
      type: 'tool-call-request';
      /**
       * 对应的回合编号。
       */
      requestId: string;
      /**
       * 本次完整的、尚未执行的工具调用。
       */
      calls: DirectorSessionCall[];
    }
  | {
      /**
       * 心跳响应。
       */
      type: 'pong';
      /**
       * 工作进程生成响应的时间戳。
       */
      timestamp: number;
      /**
       * 工作进程版本。
       */
      agentVersion: string;
      /**
       * 可通过通用协议访问的工坊编号。
       */
      registeredStudios: string[];
    }
  | {
      /**
       * 阶段进度更新。
       */
      type: 'status';
      /**
       * 发起本次输出的请求编号。
       */
      requestId: string;
      /**
       * 当前阶段标识。
       */
      stage?: DirectorProgressStage;
      /**
       * 可展示的进度文本。
       */
      message: string;
      /**
       * 本轮使用的模型配置显示名。
       */
      modelName?: string;
    }
  | {
      /**
       * 导演底座执行内置只读工具（如联网检索）时推送的任务轨迹状态更新。
       */
      type: 'tool-trace';
      /**
       * 关联的请求编号。
       */
      requestId: string;
      /**
       * 对应的原生工具调用编号，用于前端就地更新 running → 完成状态。
       */
      callId: string;
      /**
       * 内置只读工具名（如 web_search）。
       */
      tool: string;
      /**
       * 面向创作者的任务标签。
       */
      label: string;
      /**
       * 任务当前执行状态。
       */
      status: DirectorActionStatus;
      /**
       * 简短摘要或失败说明。
       */
      detail?: string;
    }
  | {
      /**
       * 模型思考文本增量。
       */
      type: 'reasoning-delta';
      /**
       * 关联的请求编号。
       */
      requestId: string;
      /**
       * 当前文本分片。
       */
      chunk: string;
    }
  | {
      /**
       * 可展示的正文增量。
       */
      type: 'text-delta';
      /**
       * 关联的请求编号。
       */
      requestId: string;
      /**
       * 当前文本分片。
       */
      chunk: string;
    }
  | StudioTurnResult
  | {
      /**
       * 当前请求已正常完成或被取消。
       */
      type: 'done';
      /**
       * 关联的请求编号。
       */
      requestId: string;
      /**
       * 本轮因取消提前结束时为真。
       */
      aborted?: boolean;
    }
  | {
      /**
       * 当前请求失败。
       */
      type: 'error';
      /**
       * 载荷足以识别请求时回传原编号。
       */
      requestId?: string;
      /**
       * 可供宿主分类处理的错误码。
       */
      code: DirectorErrorCode;
      /**
       * 可展示的错误说明。
       */
      message: string;
      /**
       * 调用方可考虑重新发起请求时为真。
       */
      retryable?: boolean;
    };
