import type { WebSearchProviderId, WebSearchScope } from '@prismreel/shared';

/**
 * 单个 BYOK 搜索引擎在本地存储中的加密密钥记录（绝不保存明文 API Key）
 */
export interface StoredWebSearchKeyRecord {
  /**
   * 经 Electron safeStorage 异步加密后的 Base64 密文
   */
  encrypted: string;

  /**
   * 供设置界面回显的脱敏掩码（如 tvly••••8a2f）
   */
  hint: string;
}

/**
 * electron-store 持久化的联网搜索完整配置结构
 */
export interface StoredWebSearchConfig {
  /**
   * 是否允许 AI 导演调用联网检索工具
   */
  enabled: boolean;

  /**
   * 当前生效的搜索引擎标识
   */
  provider: WebSearchProviderId;

  /**
   * 按引擎分别保存的加密密钥表，切换引擎时无需重复录入
   */
  apiKeys: Partial<Record<WebSearchProviderId, StoredWebSearchKeyRecord>>;
}

/**
 * 单条清洗后的联网检索命中记录（不包含敏感 URL 参数与本地路径）
 */
export interface WebSearchHit {
  /**
   * 词条或网页标题
   */
  title: string;

  /**
   * 已剥离 HTML 与冗余空白的纯文本摘要
   */
  snippet: string;

  /**
   * 来源站点或数据源名称（仅保留域名或公开源标识）
   */
  source: string;

  /**
   * 资料类别，便于排序与去重
   */
  kind: 'music' | 'wiki' | 'web';
}

/**
 * 面向音乐视效场景聚合的结构化歌曲元数据
 */
export interface WebSearchMusicMetadata {
  /**
   * 匹配的曲目名称
   */
  trackName?: string;

  /**
   * 匹配的艺人或组合名称
   */
  artistName?: string;

  /**
   * 所属专辑名称
   */
  albumName?: string;

  /**
   * 主流派（如 K-Pop / Electronic / Hip-Hop/Rap）
   */
  genre?: string;

  /**
   * 发行年份（4 位数字字符串）
   */
  releaseYear?: string;

  /**
   * 来自公开音乐数据库的细分风格标签列表
   */
  tags?: string[];
}

/**
 * 主进程联网搜索执行结果
 */
export interface WebSearchExecutionResult {
  /**
   * 本次查询是否成功获得可用参考资料
   */
  ok: boolean;

  /**
   * 本次查询实际使用的引擎显示名
   */
  providerLabel: string;

  /**
   * 规范化后的检索词
   */
  query: string;

  /**
   * 本次检索主题范围
   */
  scope: WebSearchScope;

  /**
   * 可选的一句话综合答复（如 Tavily Answer 或 DuckDuckGo Abstract）
   */
  answer?: string;

  /**
   * 音乐场景聚合到的结构化曲目元数据
   */
  music?: WebSearchMusicMetadata;

  /**
   * 排序并去重后的参考结果列表
   */
  hits: WebSearchHit[];

  /**
   * 本次实际贡献结果的公开源或搜索引擎名称列表
   */
  sources: string[];

  /**
   * 失败时的可读错误说明
   */
  error?: string;
}

/**
 * 导演工作进程经主进程执行联网检索后的紧凑协议回包
 */
export interface AgentWebSearchReply {
  /**
   * 本次检索是否成功
   */
  ok: boolean;

  /**
   * 供任务轨迹展示的一行简洁摘要
   */
  summary: string;

  /**
   * 供模型消费的脱敏结构化参考资料
   */
  data?: Record<string, unknown>;

  /**
   * 失败或未启用时的可读错误原因
   */
  error?: string;
}
