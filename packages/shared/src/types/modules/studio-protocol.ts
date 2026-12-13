import type { DirectorModelOutput, DirectorTurnOptions, LlmFinishReason, LlmTokenUsage } from './director';

/**
 * 发往 AI 导演的精简历史消息上下文条目
 */
export interface AgentChatHistoryTurn {
  /**
   * 发言角色
   */
  role: 'user' | 'assistant';

  /**
   * 文本内容（用户消息可含宿主打标的本轮附带素材顺序元数据）
   */
  content: string;
}

/**
 * 单轨原生工具会话的导演回合请求。
 */
export interface StudioTurnRequest {
  /**
   * 发起新回合。
   */
  type: 'studio-turn';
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
   * 工程级的内存工具会话编号。
   */
  toolSessionId: string;
  /**
   * 创作者本轮输入。
   */
  prompt: string;
  /**
   * 近期对话历史（用于新建或重开会话时恢复自然指代）。
   */
  history: AgentChatHistoryTurn[];
  /**
   * 交给导演的脱敏舞台实况快照。
   */
  context?: Record<string, unknown>;
  /**
   * 当前请求的生成选项。
   */
  options?: DirectorTurnOptions;
}

/**
 * 单轨原生工具会话回合的完整结果。
 */
export interface StudioTurnResult {
  /**
   * 返回回合最终结果。
   */
  type: 'turn-result';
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
   * 导演最终回复正文。
   */
  output: DirectorModelOutput;
  /**
   * 供应商提供的生成结束原因。
   */
  finishReason?: LlmFinishReason;
  /**
   * 供应商提供的累计用量统计。
   */
  usage?: LlmTokenUsage;
  /**
   * 请求从开始到产出结果的毫秒数。
   */
  durationMs: number;
}
