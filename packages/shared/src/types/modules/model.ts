/**
 * 支持的 AI 模型提供商标识
 *
 * - `deepseek`：DeepSeek 官方 OpenAI 兼容接口
 * - `qwen`：阿里云百炼通义千问兼容接口
 * - `kimi`、`glm`、`minimax`、`gemini`：各提供商的 OpenAI 兼容接口
 * - `openai`：OpenAI 官方接口
 * - `anthropic`：Anthropic Claude 官方接口
 * - `ollama`：本地 Ollama 服务（免密钥）
 * - `openai-compatible`：其他自定义 OpenAI 兼容端点
 */
export type ModelProviderId =
  | 'deepseek'
  | 'qwen'
  | 'kimi'
  | 'glm'
  | 'minimax'
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'ollama'
  | 'openai-compatible';

/**
 * 模型提供商预设模板，供设置弹窗快速填充默认端点与模型 ID
 */
export interface ModelProviderPreset {
  /**
   * 提供商唯一标识
   */
  id: ModelProviderId;

  /**
   * 面向用户的中文或品牌展示名
   */
  name: string;

  /**
   * 默认接口基址（Base URL）
   */
  defaultBaseUrl: string;

  /**
   * 推荐默认模型标识符
   */
  defaultModelId: string;

  /**
   * 该提供商是否要求配置 API Key
   */
  requiresApiKey: boolean;

  /**
   * API Key 输入框占位提示
   */
  placeholderApiKey: string;

  /**
   * 面向用户的简短能力说明
   */
  description: string;
}

/**
 * 渲染进程可见的脱敏模型配置项
 *
 * 严格遵循安全红线：绝不向渲染进程回传明文或密文 API Key，仅提供配置状态与脱敏掩码。
 */
export interface ModelProfile {
  /**
   * 预留的显式视觉能力标记，当前导演仍可仅使用本地提取的文本观测。
   */
  supportsVision?: boolean;

  /**
   * 模型配置记录唯一 ID
   */
  id: string;

  /**
   * 用户自定义的模型展示名称
   */
  name: string;

  /**
   * 所属模型提供商标识
   */
  provider: ModelProviderId;

  /**
   * 接口基址（已去除末尾多余斜杠）
   */
  baseUrl: string;

  /**
   * 实际请求接口时传递的模型标识符（如 deepseek-chat、qwen-plus）
   */
  modelId: string;

  /**
   * 是否已在主进程安全存储了 API Key
   */
  hasApiKey: boolean;

  /**
   * API Key 脱敏掩码（如 sk-••••1a2b），未配置时为空字符串
   */
  apiKeyHint: string;

  /**
   * 是否为工作台默认选中的模型
   */
  isDefault: boolean;

  /**
   * 创建时间戳（毫秒）
   */
  createdAt: number;

  /**
   * 最近更新时间戳（毫秒）
   */
  updatedAt: number;
}

/**
 * 新增或更新本地模型配置的入参
 */
export interface SaveModelProfileInput {
  /**
   * 已有记录 ID；省略时新增记录，传入时更新对应记录
   */
  id?: string;

  /**
   * 用户自定义的展示名称
   */
  name: string;

  /**
   * 所属模型提供商标识
   */
  provider: ModelProviderId;

  /**
   * 接口基址（必须为 http 或 https 地址）
   */
  baseUrl: string;

  /**
   * 接口侧模型标识符
   */
  modelId: string;

  /**
   * 新填写的明文 API Key；编辑已有模型且留空时保留原有加密密钥
   */
  apiKey?: string;

  /**
   * 编辑已有模型时是否显式清除已保存的 API Key
   */
  clearApiKey?: boolean;

  /**
   * 保存后是否同时设为默认模型
   */
  isDefault?: boolean;
}
