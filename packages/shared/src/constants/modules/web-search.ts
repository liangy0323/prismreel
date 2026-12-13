import type { WebSearchProviderPreset, WebSearchSettings } from '../../types/modules/web-search';

/**
 * AI 导演联网搜索引擎标识列表（'auto' 为开箱即用的免 Key 公开聚合模式，其余为自带 API Key 增强源）
 */
export const WEB_SEARCH_PROVIDER_IDS = ['auto', 'tavily', 'bocha', 'brave', 'serper'] as const;

/**
 * AI 导演单轮最多执行的联网搜索次数上限，避免过度消耗步数与上下文窗口
 */
export const DIRECTOR_MAX_WEB_SEARCH_CALLS = 3;

/**
 * 各联网搜索引擎元数据，供设置界面与主进程服务共用
 */
export const WEB_SEARCH_PROVIDERS: readonly WebSearchProviderPreset[] = [
  {
    id: 'auto',
    name: '免 Key 公开聚合（默认）',
    shortName: '公开聚合',
    description: '开箱即用，自动融合 iTunes 曲风元数据、MusicBrainz 标签、维基百科与公开网页搜索，无需配置密钥。',
    requiresApiKey: false,
    keyPlaceholder: '',
  },
  {
    id: 'bocha',
    name: '博查 Bocha Search',
    shortName: '博查',
    description: '面向中文与国内直连环境优化的 AI 搜索接口，查询华语与流行音乐背景速度极快。',
    requiresApiKey: true,
    keyPlaceholder: '输入博查 API Key（sk-…）',
  },
  {
    id: 'tavily',
    name: 'Tavily Search',
    shortName: 'Tavily',
    description: '专为 AI Agent 设计的结构化网页检索服务，全球音乐资料与视觉参考摘要质量高。',
    requiresApiKey: true,
    keyPlaceholder: '输入 Tavily API Key（tvly-…）',
  },
  {
    id: 'brave',
    name: 'Brave Search',
    shortName: 'Brave',
    description: '独立网页索引且注重隐私的搜索 API，适合多语种歌曲、专辑与艺术流派检索。',
    requiresApiKey: true,
    keyPlaceholder: '输入 Brave Search Subscription Token',
  },
  {
    id: 'serper',
    name: 'Serper (Google)',
    shortName: 'Serper',
    description: '低延迟 Google 实时搜索结果接口，覆盖全球 MV、艺人与视觉风格资料。',
    requiresApiKey: true,
    keyPlaceholder: '输入 Serper API Key',
  },
];

/**
 * 联网搜索默认配置（开箱即用，默认开启免 Key 公开聚合，用户可随时关闭或切换 BYOK）
 */
export const DEFAULT_WEB_SEARCH_SETTINGS: WebSearchSettings = {
  enabled: true,
  provider: 'auto',
  hasApiKey: false,
  apiKeyHint: '',
  configuredProviders: [],
};
