import type { WEB_SEARCH_PROVIDER_IDS } from '../../constants/modules/web-search';

/**
 * AI 导演联网搜索引擎标识
 */
export type WebSearchProviderId = (typeof WEB_SEARCH_PROVIDER_IDS)[number];

/**
 * 联网检索主题范围：music 额外聚合结构化曲风/专辑元数据，general 用于通用艺术与视觉参考检索
 */
export type WebSearchScope = 'general' | 'music';

/**
 * 联网搜索引擎预设描述
 */
export interface WebSearchProviderPreset {
  /**
   * 引擎唯一标识
   */
  id: WebSearchProviderId;

  /**
   * 面向用户的完整显示名称
   */
  name: string;

  /**
   * 用于徽章与状态摘要的简短名称
   */
  shortName: string;

  /**
   * 引擎适用场景与特点说明
   */
  description: string;

  /**
   * 是否需要用户自带 API Key
   */
  requiresApiKey: boolean;

  /**
   * API Key 输入框占位提示
   */
  keyPlaceholder: string;
}

/**
 * 渲染端可见的脱敏联网搜索配置快照（严禁包含明文 API Key）
 */
export interface WebSearchSettings {
  /**
   * 是否允许 AI 导演在对话与创作中执行只读联网检索
   */
  enabled: boolean;

  /**
   * 当前生效的搜索引擎标识
   */
  provider: WebSearchProviderId;

  /**
   * 当前选定引擎是否已安全保存 API Key
   */
  hasApiKey: boolean;

  /**
   * 当前选定引擎 API Key 的脱敏掩码（如 tvly••••8a2f）
   */
  apiKeyHint: string;

  /**
   * 本地已加密保存密钥的 BYOK 引擎列表，便于切换时快速识别
   */
  configuredProviders: WebSearchProviderId[];
}

/**
 * 保存联网搜索配置时的请求入参
 */
export interface SaveWebSearchSettingsInput {
  /**
   * 更新总开关状态
   */
  enabled?: boolean;

  /**
   * 切换生效搜索引擎
   */
  provider?: WebSearchProviderId;

  /**
   * 为指定（或当前）引擎写入新的明文 API Key（主进程将立即加密后落盘）
   */
  apiKey?: string;

  /**
   * 显式清除指定（或当前）引擎已加密保存的 API Key
   */
  clearApiKey?: boolean;
}

/**
 * 联网搜索连通性测试结果
 */
export interface WebSearchTestResult {
  /**
   * 本次测试查询是否成功返回有效结果
   */
  ok: boolean;

  /**
   * 本次测试实际使用的引擎显示名
   */
  providerLabel: string;

  /**
   * 命中的有效结果条数
   */
  resultCount: number;

  /**
   * 本次测试总耗时（毫秒）
   */
  durationMs: number;

  /**
   * 首条命中结果标题示例，用于向用户直观证明检索链路已打通
   */
  sampleTitle?: string;

  /**
   * 失败时的可读错误说明
   */
  error?: string;
}

/**
 * 联网搜索配置管理 IPC 接口（由主进程 safeStorage 与 net.fetch 承载）
 */
export interface WebSearchAPI {
  /**
   * 读取脱敏后的联网搜索配置
   */
  getSettings: () => Promise<WebSearchSettings>;

  /**
   * 保存联网搜索配置并按需使用系统安全存储加密 API Key
   */
  saveSettings: (input: SaveWebSearchSettingsInput) => Promise<WebSearchSettings>;

  /**
   * 发起一次轻量连通性测试查询，验证当前网络代理与密钥配置是否畅通
   */
  test: (input?: {
    /**
     * 可选临时指定待测试的搜索引擎（默认使用已保存配置）
     */
    provider?: WebSearchProviderId;
    /**
     * 可选临时明文 Key，支持用户在保存前先测试刚输入的密钥
     */
    apiKey?: string;
  }) => Promise<WebSearchTestResult>;
}
