import type {
  DirectorModelOutput,
  DirectorReflectDiagnostic,
  DirectorTurnOptions,
  LlmFinishReason,
  LlmTokenUsage,
} from './director';

/**
 * 发往 AI 导演的精简历史消息上下文条目
 */
export interface AgentChatHistoryTurn {
  /**
   * 发言角色
   */
  role: 'user' | 'assistant';

  /**
   * 文本内容
   */
  content: string;
}

/**
 * 工坊请求共用的路由、模型和会话选项。
 */
interface StudioRequestBase {
  /**
   * 客户端生成的请求编号，用于取消和关联响应。
   */
  requestId: string;
  /**
   * 注册的工坊编号。
   */
  studioId: string;
  /**
   * 模型配置编号。为空时使用默认模型。
   */
  modelId: string | null;
  /**
   * 当前请求的生成选项。
   */
  options?: DirectorTurnOptions;
}

/**
 * 带历史与工坊上下文的用户回合。
 */
export interface StudioTurnRequest extends StudioRequestBase {
  /**
   * 可选的内存工具会话编号。缺省时仍使用原有工坊协议。
   */
  toolSessionId?: string;
  /**
   * 发起新回合。
   */
  type: 'studio-turn';
  /**
   * 创作者本轮输入。
   */
  prompt: string;
  /**
   * 近期对话历史。
   */
  history: AgentChatHistoryTurn[];
  /**
   * 交给工坊上下文拼装器的快照。
   */
  context?: Record<string, unknown>;
}

/**
 * 宿主发现不合法动作或产物后发起的单次定点修复。
 */
export interface StudioReflectRequest extends StudioRequestBase {
  /**
   * 发起一次反思。
   */
  type: 'studio-reflect';
  /**
   * 需要继续遵守的用户原始请求。
   */
  originalPrompt: string;
  /**
   * 从 1 开始的本轮反思次数。
   */
  attempt: number;
  /**
   * 宿主指定的尝试上限，受底座上限约束。
   */
  maxAttempts?: number;
  /**
   * 待修复项及其原始编号。
   */
  diagnostics: DirectorReflectDiagnostic[];
  /**
   * 当前宿主上下文。
   */
  context?: Record<string, unknown>;
}

/**
 * 由工坊注册处理器的结构化任务。
 */
export interface StudioTaskRequest extends StudioRequestBase {
  /**
   * 执行工坊专职任务。
   */
  type: 'studio-task';
  /**
   * 工坊内注册的任务名称。
   */
  taskType: string;
  /**
   * 由任务处理器校验和解释的载荷。
   */
  payload?: Record<string, unknown>;
}

/**
 * 完成模型调用后，回合与专职任务共用的响应元数据。
 */
interface StudioResultBase {
  /**
   * 关联的客户端请求编号。
   */
  requestId: string;
  /**
   * 实际处理请求的工坊编号。
   */
  studioId: string;
  /**
   * 所用模型配置的显示名称。
   */
  modelName: string;
  /**
   * 供应商提供的生成结束原因。
   */
  finishReason?: LlmFinishReason;
  /**
   * 供应商提供的用量统计。
   */
  usage?: LlmTokenUsage;
  /**
   * 请求从开始到产出结果的毫秒数。
   */
  durationMs: number;
}

/**
 * 工坊回合或反思的结构化结果。
 */
export interface StudioTurnResult extends StudioResultBase {
  /**
   * 返回已解析的回合结果。
   */
  type: 'turn-result';
  /**
   * 普通回合或宿主委托的反思。
   */
  mode: 'turn' | 'reflect';
  /**
   * 导演输出，宿主据此校验并执行合法动作。
   */
  output: DirectorModelOutput;
}

/**
 * 专职任务的结构化结果。
 */
export interface StudioTaskResult extends StudioResultBase {
  /**
   * 返回任务执行结果。
   */
  type: 'task-result';
  /**
   * 对应的任务名称。
   */
  taskType: string;
  /**
   * 由工坊约定的可结构化克隆载荷。
   */
  payload: unknown;
}
