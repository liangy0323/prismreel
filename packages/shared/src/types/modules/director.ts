/**
 * 宿主工具的执行状态，分别表示处理中、已应用、已跳过、已拒绝和执行失败。
 */
export type DirectorActionStatus = 'running' | 'applied' | 'skipped' | 'rejected' | 'failed';

/**
 * 工坊宿主与导演工作进程共享的阶段标识。
 */
export type DirectorProgressStage =
  | 'ingesting-assets'
  | 'analyzing-vision'
  | 'thinking'
  | 'streaming-prose'
  | 'executing'
  | 'validating'
  | 'committing';

/**
 * 界面可展示的阶段进度。
 */
export interface DirectorProgressStepItem {
  /**
   * 当前阶段。
   */
  stage: DirectorProgressStage;
  /**
   * 提供给创作者的阶段名称。
   */
  label: string;
  /**
   * 处理中、已完成、警告或失败。
   */
  status: 'active' | 'done' | 'warning' | 'error';
  /**
   * 可展开的诊断信息。
   */
  detail?: string;
}

/**
 * 模型提出的单次工具请求，执行权限与安全边界由宿主核对。
 */
export interface DirectorToolCall {
  /**
   * 工坊注册的工具名称。
   */
  tool: string;
  /**
   * 由领域执行器校验并解释的参数对象。
   */
  args: Record<string, unknown>;
}

/**
 * 原生工具调用编号仅关联一次请求与回包，不能当作素材编号。
 */
export interface DirectorSessionCall extends DirectorToolCall {
  /**
   * 由供应商或协议适配器分配的调用编号。
   */
  callId: string;
}

/**
 * 仅回传本次执行的事实和可修正诊断，不传工程路径或敏感凭据。
 */
export interface DirectorToolResult {
  /**
   * 原调用编号。
   */
  callId: string;
  /**
   * 草稿中本次操作是否成功。
   */
  ok: boolean;
  /**
   * 执行结果摘要。
   */
  summary: string;
  /**
   * 可供下一步观察或续改使用的脱敏数据。
   */
  data?: Record<string, unknown>;
  /**
   * 本次错误或客观修正提示。
   */
  error?: string;
}

/**
 * 宿主按顺序试改本轮草稿，返回与请求一一对应的执行结果。
 */
export type ExecuteDirectorTools = (calls: DirectorSessionCall[]) => Promise<DirectorToolResult[]>;

/**
 * 宿主产生的工具执行记录。
 */
export interface DirectorActionTraceItem {
  /**
   * 关联的工具名称。
   */
  tool: string;
  /**
   * 宿主确认的执行状态。
   */
  status: DirectorActionStatus;
  /**
   * 面向创作者的动作说明。
   */
  label: string;
  /**
   * 跳过、拒绝、失败或摘要详情。
   */
  detail?: string;
}

/**
 * 不依赖模型供应商的回合最终输出正文。
 */
export interface DirectorModelOutput {
  /**
   * 可展示的 Markdown 导演说明正文。
   */
  replyText: string;
}

/**
 * 供应商返回的用量字段，缺失的统计项保留为空。
 */
export interface LlmTokenUsage {
  /**
   * 输入 Token 数。
   */
  promptTokens?: number;
  /**
   * 生成的 Token 数。
   */
  completionTokens?: number;
  /**
   * 输入与输出的 Token 总和。
   */
  totalTokens?: number;
}

/**
 * 统一的生成结束原因，分别表示正常结束、长度截断、内容过滤、取消与未知。
 */
export type LlmFinishReason = 'stop' | 'length' | 'content-filter' | 'aborted' | 'unknown';

/**
 * 导演跨进程错误码，覆盖请求校验、模型配置、远端调用与取消。
 */
export type DirectorErrorCode =
  | 'NO_MODEL'
  | 'UNKNOWN_STUDIO'
  | 'INVALID_REQUEST'
  | 'TOOLS_UNSUPPORTED'
  | 'BUDGET_EXCEEDED'
  | 'AUTH_ERROR'
  | 'RATE_LIMIT'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'ABORTED'
  | 'UNKNOWN';

/**
 * 调用方可为单次导演请求覆盖的采样与语言选项。
 */
export interface DirectorTurnOptions {
  /**
   * 模型采样温度。
   */
  temperature?: number;
  /**
   * 单步生成 Token 上限。
   */
  maxTokens?: number;
  /**
   * 面向创作者的回复语言。
   */
  responseLocale?: 'zh-CN' | 'en-US';
}
