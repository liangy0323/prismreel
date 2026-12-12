import type {
  AgentServerMessage,
  StudioReflectRequest,
  StudioTaskRequest,
  StudioTurnRequest,
  DirectorArtifactBlock,
  DirectorProgressStage,
  DirectorToolDescriptor,
  DirectorTurnOptions,
  StudioTurnResult,
} from '@prismreel/shared';

import type { LlmChatMessage, LlmStreamCallbacks, LlmStreamOptions, LlmStreamResult } from './agent';
import type { ResolvedModelCredentials } from './database';

/**
 * 单个制作台端口的工具会话。重连、切工程或主动清空时丢弃协议历史。
 */
export interface DirectorToolChannel {
  /**
   * 在本轮凭据及取消范围内运行模型，工具往返经同一个端口完成。
   */
  run: (
    request: StudioTurnRequest,
    credentials: ResolvedModelCredentials,
    signal: AbortSignal,
    send: SendDirectorEvent
  ) => Promise<StudioTurnResult>;
  /**
   * 接收等待中的调用结果，拒绝不匹配的编号与错误结构。
   */
  receive: (requestId: string, results: unknown) => void;
  /**
   * 端口断开时无条件清理，指定编号时只关闭匹配的会话。
   */
  close: (toolSessionId?: string) => void;
}

/**
 * 工坊需拦截的围栏及其展示含义。
 */
export interface DirectorFenceRule {
  /**
   * 信息串中的语言名。
   */
  name: string;
  /**
   * 收到围栏时报告的阶段。
   */
  stage?: DirectorProgressStage;
  /**
   * 传达给模型的产物格式及约束。
   */
  description?: string;
}

/**
 * 流式预览与最终解析共用的围栏读取回调。
 */
export interface DirectorFenceCallbacks {
  /**
   * 分发可展示的 Markdown 正文与普通代码块。
   */
  prose: (text: string) => void;
  /**
   * 识别出已注册的围栏与信息串后报告进度。
   */
  start?: (rule: DirectorFenceRule, meta: string) => void;
  /**
   * 交付闭合或截断的协议块。
   */
  block?: (block: DirectorArtifactBlock) => void;
}

/**
 * 接收分片并在传输结束时冲刷尾部状态。
 */
export interface DirectorFenceReader {
  /**
   * 接收文本增量。
   */
  push: (chunk: string) => void;
  /**
   * 完成围栏流并交付截断块。
   */
  finish: () => void;
}

/**
 * 工坊可检查产物格式。返回原因时拒绝该块，供后续反思使用。
 */
export type ValidateDirectorArtifact = (block: DirectorArtifactBlock, key: string) => string | undefined;

/**
 * 专职任务可用的受控模型调用能力与上下文。
 */
export interface StudioTaskContext {
  /**
   * 整次请求的取消信号。
   */
  signal: AbortSignal;
  /**
   * 模型配置显示名。
   */
  modelName: string;
  /**
   * 当前任务的生成选项。
   */
  options?: DirectorTurnOptions;
  /**
   * 使用本次请求凭据、取消和网关默认策略执行流式调用。
   */
  streamLlm: (
    messages: readonly LlmChatMessage[],
    callbacks?: LlmStreamCallbacks,
    options?: LlmStreamOptions
  ) => Promise<LlmStreamResult>;
}

/**
 * 工坊注册的专职任务。
 */
export interface StudioTaskDefinition {
  /**
   * 处理由工坊解释的任务参数，返回可结构化克隆的结果。
   */
  run: (payload: Readonly<Record<string, unknown>>, context: StudioTaskContext) => unknown | Promise<unknown>;
}

/**
 * 声明一项工坊能力，由公共编排器读取角色、工具和产物规则。
 */
export interface StudioDirectorDefinition {
  /**
   * 工坊唯一编号。
   */
  studioId: string;
  /**
   * 用于提示词和进度展示的工坊名称。
   */
  displayName: string;
  /**
   * 面向模型的角色说明。
   */
  role?: string;
  /**
   * 工坊特有的操作和表达约束。
   */
  instructions?: readonly string[];
  /**
   * 为本轮及其修复选择工坊允许公开与执行的工具和规则。
   */
  configureTurn?: (
    context: Readonly<Record<string, unknown>>
  ) => Pick<StudioDirectorDefinition, 'tools' | 'instructions' | 'artifactFences'>;
  /**
   * 按工具名索引的说明与参数约定。
   */
  tools?: Readonly<Record<string, DirectorToolDescriptor>>;
  /**
   * 由工坊定义的产物围栏。
   */
  artifactFences?: readonly DirectorFenceRule[];
  /**
   * 将宿主上下文转换为适合模型阅读的快照。
   */
  buildContext?: (context: Readonly<Record<string, unknown>>) => string | undefined;
  /**
   * 可选的产物校验钩子。
   */
  validateArtifact?: ValidateDirectorArtifact;
  /**
   * 按名称索引的专职任务。
   */
  tasks?: Readonly<Record<string, StudioTaskDefinition>>;
}

/**
 * 经工坊协议校验的普通回合、反思修复或独立任务请求。
 */
export type StudioRequest = StudioTurnRequest | StudioReflectRequest | StudioTaskRequest;

/**
 * 向当前导演回合的消息端口发送事件。
 */
export type SendDirectorEvent = (message: AgentServerMessage) => void;

/**
 * 报告当前执行阶段和可以直接展示的进度文案。
 */
export type ReportDirectorStage = (stage: DirectorProgressStage, message: string) => void;
