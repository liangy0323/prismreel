/**
 * 宿主工具的执行状态，分别表示处理中、已应用、已跳过、已拒绝和执行失败。
 */
export type DirectorActionStatus = 'running' | 'applied' | 'skipped' | 'rejected' | 'failed';

/**
 * 工坊宿主与导演工作进程共享的阶段标识。
 *
 * - ingesting-assets 导入素材，analyzing-vision 分析画面，thinking 构思回复。
 * - streaming-prose 生成正文，planning-actions 编排工具动作，authoring-artifact 生成产物。
 * - validating 校验输出，reflecting 定点反思修复，committing 提交结果，running-task 执行专职任务。
 */
export type DirectorProgressStage =
  | 'ingesting-assets'
  | 'analyzing-vision'
  | 'thinking'
  | 'streaming-prose'
  | 'planning-actions'
  | 'authoring-artifact'
  | 'validating'
  | 'reflecting'
  | 'committing'
  | 'running-task';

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
 * 模型提出的单次工具请求，执行权限由宿主逐项核对。
 */
export interface DirectorToolCall {
  /**
   * 工坊注册的工具名称。
   */
  tool: string;
  /**
   * 由领域校验器解释的参数。
   */
  args: Record<string, unknown>;
  /**
   * 反思时对应宿主诊断清单中从 1 开始的编号。
   */
  repairIndex?: number;
}

/**
 * 原生工具调用编号仅关联一次请求与回包，不能当作素材编号。
 */
export interface DirectorSessionCall extends Pick<DirectorToolCall, 'tool' | 'args'> {
  /**
   * 由供应商或适配器分配的调用编号。
   */
  callId: string;
}

/**
 * 仅回传本次执行的事实和可修正错误，不传工程快照或本地文件地址。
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
   * 可供下一次调用使用的观测值。
   */
  data?: Record<string, unknown>;
  /**
   * 本次错误或修正建议。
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
   * 跳过、拒绝或失败的原因。
   */
  detail?: string;
}

/**
 * 不可执行的协议项及其修复线索。
 */
export interface DirectorActionDiagnostic extends DirectorActionTraceItem {
  /**
   * 关联的宿主诊断编号。
   */
  repairIndex?: number;
  /**
   * 关联的产物在本轮输出中的键。
   */
  artifactKey?: string;
}

/**
 * 由工坊声明的源码或结构化产物块。
 */
export interface DirectorArtifactBlock {
  /**
   * Markdown 围栏信息串中的语言名。
   */
  fence: string;
  /**
   * 语言名之后的原始信息串。
   */
  meta: string;
  /**
   * 围栏内原文，保留空白以供校验及修复。
   */
  content: string;
  /**
   * 是否收到了匹配的闭合围栏。
   */
  closed: boolean;
}

/**
 * 不依赖模型供应商的回合输出。动作由工坊宿主决定是否执行。
 */
export interface DirectorModelOutput {
  /**
   * 可展示的 Markdown 正文。
   */
  replyText: string;
  /**
   * 宿主确认变更后可使用的版本标题。
   */
  versionSummary?: string;
  /**
   * 按模型输出顺序排列的合法动作请求。
   */
  actions: DirectorToolCall[];
  /**
   * 按键索引的围栏产物，宿主应结合校验诊断检查可用性。
   */
  artifacts?: Record<string, DirectorArtifactBlock>;
  /**
   * 被拒绝的协议项，供宿主展示或发起反思。
   */
  rejectedActions?: DirectorActionDiagnostic[];
  /**
   * 输出达到模型长度限制，或至少一个协议块未闭合。
   */
  truncated?: boolean;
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
 * 导演跨进程错误码，覆盖请求校验、模型配置、远端调用和取消。
 *
 * - NO_MODEL 缺少可用模型，UNKNOWN_STUDIO 工坊未注册，UNKNOWN_TASK 任务未注册。
 * - INVALID_REQUEST 请求参数无效，AUTH_ERROR 模型鉴权失败，RATE_LIMIT 供应商限流。
 * - TIMEOUT 等待模型超时，NETWORK_ERROR 模型连接或响应异常。
 * - ABORTED 请求取消，UNKNOWN 未分类异常。
 */
export type DirectorErrorCode =
  | 'NO_MODEL'
  | 'UNKNOWN_STUDIO'
  | 'UNKNOWN_TASK'
  | 'INVALID_REQUEST'
  | 'TOOLS_UNSUPPORTED'
  | 'AUTH_ERROR'
  | 'RATE_LIMIT'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'ABORTED'
  | 'UNKNOWN';

/**
 * 宿主提交的一项待修复诊断。
 */
export interface DirectorReflectDiagnostic {
  /**
   * 原诊断编号，从 1 开始。
   */
  index: number;
  /**
   * 动作校验、产物编译或约束冲突。
   */
  kind: 'action-validation' | 'artifact-compile' | 'constraint-violation';
  /**
   * 被拒绝动作的工具名称。
   */
  tool?: string;
  /**
   * 待替换产物的键。
   */
  artifactKey?: string;
  /**
   * 宿主指出的具体失败原因。
   */
  message: string;
  /**
   * 可供定点修复的原始产物内容。
   */
  repairSource?: string;
}

/**
 * 编入提示词的纯数据参数说明，实际领域约束由宿主校验。
 */
export interface DirectorToolParamSpec {
  /**
   * 参数语义、单位或范围。
   */
  description: string;
  /**
   * 参数的类型说明，例如 number 或 string。
   */
  type?: string;
  /**
   * 是否必填。
   */
  required?: boolean;
}

/**
 * 注册表按工具名索引的声明。
 */
export interface DirectorToolDescriptor {
  /**
   * 工具用途。
   */
  description: string;
  /**
   * 按参数名索引的说明。
   */
  params?: Readonly<Record<string, DirectorToolParamSpec>>;
  /**
   * 动作依赖的产物围栏名。
   */
  artifactFence?: string;
  /**
   * 该工具是否可在反思回合中重新提议，默认允许。
   */
  allowReflection?: boolean;
}

/**
 * 调用方可为单次导演请求覆盖的默认值。
 */
export interface DirectorTurnOptions {
  /**
   * 模型采样温度。
   */
  temperature?: number;
  /**
   * 生成 Token 上限。
   */
  maxTokens?: number;
  /**
   * 是否发送正文增量。反思回合默认只返回完整结果。
   */
  streamProse?: boolean;
  /**
   * 面向创作者的回复语言。
   */
  responseLocale?: 'zh-CN' | 'en-US';
}
