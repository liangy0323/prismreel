import type { AgentServerMessage, LlmFinishReason, LlmTokenUsage, WebSearchScope } from '@prismreel/shared';

import type { ResolvedModelCredentials } from './database';
import type { AgentWebSearchReply } from './web-search';

/**
 * 主进程发往 AI 导演 UtilityProcess 的父端口控制消息
 */
export type AgentMainToWorkerMessage =
  | {
      /**
       * 随消息转移渲染端直连端口，供导演进程接收请求。
       */
      type: 'init-port';
    }
  | {
      /**
       * 返回导演进程此前向主进程请求的模型凭据。
       */
      type: 'credentials-resolved';
      /**
       * 原凭据查询编号，用来唤醒对应的等待请求。
       */
      lookupId: string;
      /**
       * 临时解密的模型凭据。未找到配置或无法解密时为空。
       */
      credentials: ResolvedModelCredentials | null;
      /**
       * 当前主进程联网搜索总开关状态，随凭据查询实时同步。
       */
      webSearchEnabled?: boolean;
    }
  | {
      /**
       * 返回主进程代理执行的只读联网检索结果。
       */
      type: 'web-search-resolved';
      /**
       * 原检索请求编号。
       */
      lookupId: string;
      /**
       * 清洗并脱敏后的检索结果。
       */
      result: AgentWebSearchReply;
    };

/**
 * AI 导演 UtilityProcess 发回主进程的父端口内部请求消息（仅内存传递，严禁回传渲染端）
 */
export type AgentWorkerToMainMessage =
  | {
      /**
       * 请求主进程从本地配置解析模型凭据。
       */
      type: 'resolve-credentials';
      /**
       * 凭据查询编号，与主进程的应答配对。
       */
      lookupId: string;
      /**
       * 指定模型配置编号。为空时解析默认模型。
       */
      modelId: string | null;
    }
  | {
      /**
       * 请求主进程经系统网络栈执行只读联网检索。
       */
      type: 'web-search';
      /**
       * 检索请求编号，与主进程应答配对。
       */
      lookupId: string;
      /**
       * 检索关键词。
       */
      query: string;
      /**
       * 检索主题范围（通用或音乐资料聚合）。
       */
      scope: WebSearchScope;
    }
  | {
      /**
       * 取消主进程中仍在途的联网检索请求。
       */
      type: 'web-search-abort';
      /**
       * 要中止的原检索请求编号。
       */
      lookupId: string;
    };

/**
 * Electron 启动 UtilityProcess 时注入的进程对象，普通 Node 进程不提供父端口。
 */
export interface AgentWorkerProcess {
  /**
   * 接收与回复主进程内部消息的父端口，仅在 UtilityProcess 环境中存在。
   */
  parentPort?: AgentParentPort;
}

/**
 * 导演工作进程使用的父端口接口，用于接收直连端口及按需向主进程索取解密凭据。
 */
export interface AgentParentPort {
  /**
   * 监听主进程消息，接收直连端口与凭据解析结果。
   */
  on(event: 'message', listener: (message: AgentParentMessageEvent) => void): void;

  /**
   * 向主进程发送内部请求消息（如按模型 ID 索取解密凭据）。
   */
  postMessage(message: AgentWorkerToMainMessage): void;
}

/**
 * 父端口收到的消息事件。
 */
export interface AgentParentMessageEvent {
  /**
   * 主进程发送的结构化消息载荷。
   */
  data?: AgentMainToWorkerMessage;

  /**
   * 主进程移交的端口列表，首个端口用于与渲染进程直连。
   */
  ports?: AgentMessagePort[];
}

/**
 * 导演工作进程与渲染进程直连的端口接口，方向与消息内容由共享契约约束。
 */
export interface AgentMessagePort {
  /**
   * 启动端口的消息队列，使已排队的渲染端请求可被接收。
   */
  start(): void;

  /**
   * 将导演响应发送至渲染端，包括流式文本、思考增量与工具调用请求。
   */
  postMessage(message: AgentServerMessage): void;

  /**
   * 订阅渲染端请求，接收心跳、取消、工具结果和工坊回合请求。
   */
  on(event: 'message', listener: (message: AgentMessageEvent) => void): void;

  /**
   * 直连端口关闭时通知工作进程清理请求。
   */
  on(event: 'close', listener: () => void): void;

  /**
   * 关闭当前直连端口并释放监听句柄，在渲染端重新建立连接时调用。
   */
  close?(): void;
}

/**
 * 直连端口收到的消息事件。
 */
export interface AgentMessageEvent {
  /**
   * 渲染端通过 MessagePort 传给导演的请求。
   */
  data: unknown;
}

/**
 * 导演工作进程向场景处理器提供的凭据与取消能力。
 */
export interface AgentStudioContext {
  /**
   * 通过私有父端口获取凭据。不存在或等待超时时返回空值。
   */
  requestModelCredentials: (modelId: string | null, signal?: AbortSignal) => Promise<ResolvedModelCredentials | null>;
  /**
   * 读取最近同步的联网搜索总开关状态，未提供时视为关闭。
   */
  isWebSearchEnabled?: () => boolean;
  /**
   * 通过私有父端口委托主进程执行只读联网检索。
   */
  requestWebSearch?: (query: string, scope: WebSearchScope, signal?: AbortSignal) => Promise<AgentWebSearchReply>;
  /**
   * 为当前请求分配取消控制器，供通用消息分发取消请求。
   */
  startRequest: (requestId: string) => AbortController;
  /**
   * 请求结束时移除仍属于当前控制器的记录。
   */
  finishRequest: (requestId: string, controller: AbortController) => void;
  /**
   * 判断当前请求是否仍拥有该编号，避免旧请求覆盖重入的新请求。
   */
  isCurrentRequest: (requestId: string, controller: AbortController) => boolean;
}

/**
 * 工坊自行校验请求并返回是否已接管，通用工作进程负责连接和取消。
 */
export type StudioAgentHandler = (port: AgentMessagePort, message: unknown, context: AgentStudioContext) => boolean;

/**
 * 原生 SSE 客户端发送给模型的文本上下文消息。
 */
export interface LlmChatMessage {
  /**
   * 系统指令、用户输入或助手回复。
   */
  role: 'system' | 'user' | 'assistant';
  /**
   * 发送给供应商的文本。
   */
  content: string;
}

/**
 * 单次供应商调用的采样、超时和重试配置。
 */
export interface LlmStreamOptions {
  /**
   * 模型采样温度。
   */
  temperature?: number;
  /**
   * 最多生成的 Token 数。
   */
  maxTokens?: number;
  /**
   * 从发起请求到首包的超时毫秒数。
   */
  firstByteTimeoutMs?: number;
  /**
   * 收到首包后的空闲超时毫秒数。
   */
  idleTimeoutMs?: number;
  /**
   * 首个输出分片前允许的重试次数，上限为 1。
   */
  maxRetries?: number;
}

/**
 * 供应商原始输出拆离后的正文与思考增量回调。
 */
export interface LlmStreamCallbacks {
  /**
   * 接收正文分片。
   */
  onTextDelta: (chunk: string) => void;
  /**
   * 接收供应商独立字段或内联标签中的思考分片。
   */
  onReasoningDelta?: (chunk: string) => void;
}

/**
 * 一次完整的供应商调用基础结果。
 */
export interface LlmStreamResult {
  /**
   * 合并后的正文。
   */
  text: string;
  /**
   * 合并后的思考内容。
   */
  reasoning: string;
  /**
   * 统一化的结束原因。
   */
  finishReason: LlmFinishReason;
  /**
   * 供应商提供的用量统计。
   */
  usage?: LlmTokenUsage;
}

export type * from './studio-director';

/**
 * 服务端请求格式，分别对应 OpenAI Chat、Responses、Anthropic Messages 及 Ollama 原生接口。
 */
export type WireProtocol = 'openai' | 'responses' | 'anthropic' | 'ollama';

/**
 * 模型提供方适配完成的单次请求，认证信息仅在导演进程内使用。
 */
export interface ModelRequest {
  /**
   * 供应商使用的请求和响应格式
   */
  protocol: WireProtocol;
  /**
   * 按配置解析后的模型接口地址
   */
  endpoint: URL;
  /**
   * 本轮调用所需的认证与内容协商请求头
   */
  headers: Record<string, string>;
  /**
   * 已映射为目标协议的对话、工具声明与采样参数
   */
  body: Record<string, unknown>;
}

/**
 * 从不同供应商流式响应中提取的正文、推理、计量和结束信号。
 */
export interface ModelEvent {
  /**
   * 本次事件新增的可见正文
   */
  text?: string;
  /**
   * 模型单独返回的推理增量
   */
  reasoning?: string;
  /**
   * 服务端报告的令牌消耗
   */
  usage?: LlmTokenUsage;
  /**
   * 供应商结束原因归一化后的分类
   */
  finishReason?: LlmFinishReason;
  /**
   * 是否已读到当前协议的终止事件
   */
  terminal?: boolean;
  /**
   * 服务端错误对应的状态码
   */
  errorStatus?: number;
}

/**
 * 执行一条工坊导演请求并通过消息端口返回进度。
 */
export type StudioRequestHandler = (
  port: Pick<AgentMessagePort, 'postMessage'>,
  raw: unknown,
  context: AgentStudioContext
) => Promise<void>;

/**
 * 单轨导演进程处理入口
 */
export interface TurnOrchestrator {
  /**
   * 处理工坊对话回合
   */
  handleStudioTurn: StudioRequestHandler;
}
