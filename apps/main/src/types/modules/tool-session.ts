import type { ExecuteDirectorTools, LlmTokenUsage, StudioTurnRequest } from '@prismreel/shared';

import type { LlmChatMessage, LlmStreamOptions, LlmStreamResult } from './agent';
import type { ResolvedModelCredentials } from './database';

/**
 * 工坊注入的工具和指令，由工作进程注册，渲染端无权新增工具。
 */
export interface ToolStudio {
  /**
   * 仅接管本工坊的对话。
   */
  studioId: string;
  /**
   * 专业约束和工具使用边界。
   */
  instructions: string;
  /**
   * 当前工坊注册的函数目录。
   */
  tools: readonly ChatFunction[];
  /**
   * 依据回合开始时可编辑的对象收窄工具集，不能增加注册目录以外的工具。
   */
  available?: (name: string, context: Readonly<Record<string, unknown>>) => boolean;
}

/**
 * Chat Completions 的函数声明。工坊只声明参数，执行权限仍由宿主校验。
 */
export interface ChatFunction {
  /**
   * 供应商函数名，与工坊工具名一致。
   */
  name: string;
  /**
   * 可执行操作与适用范围。
   */
  description: string;
  /**
   * 工具入参的对象结构。
   */
  parameters: Record<string, unknown>;
}

/**
 * 原生函数调用。原始参数字符串要随助手消息原样送回同一个模型。
 */
export interface ChatFunctionCall {
  /**
   * 供应商分配的工具调用编号。
   */
  id: string;
  /**
   * 首期只允许函数工具。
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
 * 仅保存在工作进程内的协议消息。助手携带续接字段，工具回复关联原调用。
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
       * 已过滤的观察结果。
       */
      content: string;
    };

/**
 * 由工坊服务端选择函数目录。未传目录时沿用普通文本调用。
 */
export interface ChatStreamOptions extends LlmStreamOptions {
  /**
   * 本轮可请求的函数。
   */
  tools?: readonly ChatFunction[];
}

/**
 * 一次模型响应附带的私有续接信息，完整读取后才可交给编排器。
 */
export interface ChatStreamResult extends LlmStreamResult {
  /**
   * 按供应商索引恢复的函数调用。
   */
  calls?: ChatFunctionCall[];
  /**
   * 只包含供应商明确返回的续接字段，排除正文内的思考标签。
   */
  reasoningContent?: string;
}

/**
 * 单次 Chat 响应的私有分片读取器，完成前不公开中间参数。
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
 * 由真实模型请求产生的候选正文与本轮累计用量，实际提交结果由制作台确认。
 */
export interface ToolSessionReply {
  /**
   * 不含思考过程和中间步骤的最终候选回复。
   */
  text: string;
  /**
   * 供应商返回的各次用量之和。
   */
  usage?: LlmTokenUsage;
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
    onProgress?: (phase: 'thinking' | 'streaming-prose', step: number) => void
  ) => Promise<ToolSessionReply>;
  /**
   * 使旧请求失去回写协议历史的资格。
   */
  reset: () => void;
}
