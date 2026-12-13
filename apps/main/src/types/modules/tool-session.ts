import type {
  DirectorActionStatus,
  DirectorProgressStage,
  ExecuteDirectorTools,
  LlmTokenUsage,
  StudioTurnRequest,
  WebSearchScope,
} from '@prismreel/shared';

import type { LlmChatMessage, LlmStreamCallbacks, LlmStreamOptions, LlmStreamResult } from './agent';
import type { ResolvedModelCredentials } from './database';
import type { AgentWebSearchReply } from './web-search';

/**
 * 工坊注入的原生工具目录与场景说明，由工作进程注册，渲染端无权新增工具。
 */
export interface ToolStudio {
  /**
   * 工坊唯一编号。
   */
  studioId: string;
  /**
   * 用于日志与面板识别的工坊名称。
   */
  displayName: string;
  /**
   * 极简场景理解提示词（介绍图层、控制面板与客观事实边界）。
   */
  instructions: string;
  /**
   * 当前工坊注册的函数目录。
   */
  tools: readonly ChatFunction[];
  /**
   * 可选按舞台状态过滤不适用工具（如非 3D 舞台时隐藏 patch_3d_camera）。
   */
  available?: (name: string, context: Readonly<Record<string, unknown>>) => boolean;
}

/**
 * 跨协议统一的函数工具声明，由各协议适配器映射至 OpenAI / Anthropic / Responses / Ollama。
 */
export interface ChatFunction {
  /**
   * 函数名，与工坊执行器工具名一致。
   */
  name: string;
  /**
   * 可执行操作与适用范围。
   */
  description: string;
  /**
   * 工具入参的 JSON Schema 对象结构。
   */
  parameters: Record<string, unknown>;
}

/**
 * 归一化后的原生函数调用。原始参数字符串随助手消息原样送回同一模型。
 */
export interface ChatFunctionCall {
  /**
   * 供应商或协议适配器分配的工具调用编号。
   */
  id: string;
  /**
   * 统一为函数调用类型。
   */
  type: 'function';
  /**
   * 尚未交给宿主执行的函数及其参数。
   */
  function: {
    /**
     * 拼接完成的函数名。
     */
    name: string;
    /**
     * 拼接完成的 JSON 字符串。
     */
    arguments: string;
  };
}

/**
 * 仅保存在工作进程内存中的协议消息。助手携带续接字段，工具回复关联原调用。
 */
export type ChatWireMessage =
  | LlmChatMessage
  | {
      /**
       * 模型已生成的一次回复。
       */
      role: 'assistant';
      /**
       * 可见正文，纯工具调用可为空。
       */
      content: string | null;
      /**
       * 思考模型所需的原始续接信息，不能写入工程。
       */
      reasoning_content?: string;
      /**
       * 本次响应内按序提出的全部调用。
       */
      tool_calls?: ChatFunctionCall[];
    }
  | {
      /**
       * 宿主返回的结果。
       */
      role: 'tool';
      /**
       * 匹配原助手消息中的调用编号。
       */
      tool_call_id: string;
      /**
       * 对应的工具名（供 Ollama 等协议使用）。
       */
      name?: string;
      /**
       * 该次调用是否发生错误（供 Anthropic tool_result.is_error 使用）。
       */
      isError?: boolean;
      /**
       * 已过滤脱敏的观察结果。
       */
      content: string;
    };

/**
 * 由工坊服务端传入函数目录。未传目录时沿用普通文本调用。
 */
export interface ChatStreamOptions extends LlmStreamOptions {
  /**
   * 本轮可请求的函数。
   */
  tools?: readonly ChatFunction[];
}

/**
 * 一次模型响应附带的完整调用与续接信息，完整读取后才可交给编排器。
 */
export interface ChatStreamResult extends LlmStreamResult {
  /**
   * 按供应商顺序恢复的函数调用。
   */
  calls?: ChatFunctionCall[];
  /**
   * 只包含供应商明确返回的续接字段，排除正文内的思考标签。
   */
  reasoningContent?: string;
}

/**
 * 跨协议统一的工具调用流式读取器，完成前不公开中间参数。
 */
export interface ChatCallReader {
  /**
   * 吸收一个供应商事件，返回是否含有工具分片。
   */
  push: (raw: unknown) => boolean;
  /**
   * 校验所有索引和调用编号后，返回调用与完整续接字段。
   */
  finish: () => Pick<ChatStreamResult, 'calls' | 'reasoningContent'>;
}

/**
 * 单次流式模型调用函数签名（便于单测注入离线桩）。
 */
export type StreamChatLlm = (
  credentials: ResolvedModelCredentials,
  messages: readonly ChatWireMessage[],
  callbacks: LlmStreamCallbacks,
  signal: AbortSignal,
  options?: ChatStreamOptions
) => Promise<ChatStreamResult>;

/**
 * 由真实模型请求产生的候选正文与本轮累计用量，实际提交结果由制作台确认。
 */
export interface ToolSessionReply {
  /**
   * 不含思考过程和中间步骤的最终回复正文。
   */
  text: string;
  /**
   * 供应商返回的各次用量之和。
   */
  usage?: LlmTokenUsage;
}

/**
 * 底座内置只读工具（如联网搜索）推送的任务轨迹快照。
 */
export interface ToolSessionTraceEvent {
  /**
   * 对应的原生工具调用编号。
   */
  callId: string;
  /**
   * 工具名称。
   */
  tool: string;
  /**
   * 面向创作者的任务标签。
   */
  label: string;
  /**
   * 当前任务状态。
   */
  status: DirectorActionStatus;
  /**
   * 简短结果摘要或失败说明。
   */
  detail?: string;
}

/**
 * 底座内置联网检索执行函数签名。
 */
export type BuiltInWebSearchRunner = (
  query: string,
  scope: WebSearchScope,
  signal: AbortSignal
) => Promise<AgentWebSearchReply>;

/**
 * 单轨工具会话流式进度、思考与底座内置工具回调。
 */
export interface ToolSessionCallbacks {
  /**
   * 阶段变化（构思中 / 输出正文）。
   */
  onProgress?: (phase: 'thinking' | 'streaming-prose', step: number) => void;
  /**
   * 底座执行内置工具时的即时状态文案。
   */
  onStatus?: (stage: DirectorProgressStage, message: string) => void;
  /**
   * 底座内置工具执行轨迹更新（供制作台展示）。
   */
  onToolTrace?: (trace: ToolSessionTraceEvent) => void;
  /**
   * 实时思考增量（供制作台展示，绝不持久化入库）。
   */
  onReasoningDelta?: (chunk: string) => void;
  /**
   * 最终步骤的可见正文增量。
   */
  onTextDelta?: (chunk: string) => void;
  /**
   * 启用联网搜索时由工作进程注入的只读检索执行器；未提供时不向模型暴露 web_search 工具。
   */
  webSearch?: BuiltInWebSearchRunner;
}

/**
 * 一次工程会话的模型续接能力。切换工程或退出时释放内存中的协议历史。
 */
export interface ToolSession {
  /**
   * 对当前用户请求循环调用模型，工具按原顺序交给制作台试改。
   */
  run: (
    request: StudioTurnRequest,
    credentials: ResolvedModelCredentials,
    signal: AbortSignal,
    execute: ExecuteDirectorTools,
    callbacks?: ToolSessionCallbacks
  ) => Promise<ToolSessionReply>;
  /**
   * 使旧请求失去回写协议历史的资格。
   */
  reset: () => void;
}
