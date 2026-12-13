import { DEFAULT_WEB_SEARCH_SETTINGS, WEB_SEARCH_PROVIDER_IDS } from '@prismreel/shared';
import type {
  SaveWebSearchSettingsInput,
  WebSearchProviderId,
  WebSearchScope,
  WebSearchSettings,
  WebSearchTestResult,
} from '@prismreel/shared';

import type { AgentWebSearchReply, HttpFetcher, StoredWebSearchConfig, StoredWebSearchKeyRecord } from '@/types';

import { decryptSecret, encryptSecret, maskApiKey } from './secret-service';
import { persistWebSearchConfig, readWebSearchConfig } from './store-service';
import { getWebSearchProviderLabel, runWebSearchQuery, toAgentWebSearchReply } from './web-search-engine';
import { performWebFetch } from './web-search-providers';

const PROVIDER_SET = new Set<string>(WEB_SEARCH_PROVIDER_IDS);

const isPlain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isValidProvider = (value: unknown): value is WebSearchProviderId =>
  typeof value === 'string' && PROVIDER_SET.has(value);

/**
 * 规范化本地持久化的联网搜索配置，自动修复缺省或受损字段
 */
const parseStoredConfig = (raw: unknown): StoredWebSearchConfig => {
  const base: StoredWebSearchConfig = {
    enabled: DEFAULT_WEB_SEARCH_SETTINGS.enabled,
    provider: DEFAULT_WEB_SEARCH_SETTINGS.provider,
    apiKeys: {},
  };
  if (!isPlain(raw)) return base;

  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled;
  const provider = isValidProvider(raw.provider) ? raw.provider : base.provider;
  const apiKeys: Partial<Record<WebSearchProviderId, StoredWebSearchKeyRecord>> = {};

  if (isPlain(raw.apiKeys)) {
    for (const [key, entry] of Object.entries(raw.apiKeys)) {
      if (!isValidProvider(key) || key === 'auto' || !isPlain(entry)) continue;
      if (typeof entry.encrypted === 'string' && entry.encrypted.trim()) {
        apiKeys[key] = {
          encrypted: entry.encrypted.trim(),
          hint: typeof entry.hint === 'string' ? entry.hint.trim() : '••••',
        };
      }
    }
  }

  return { enabled, provider, apiKeys };
};

/**
 * 将主进程存储结构转换为渲染端安全的脱敏配置快照（不含密文与明文密钥）
 */
const toPublicSettings = (config: StoredWebSearchConfig): WebSearchSettings => {
  const activeKey = config.provider === 'auto' ? undefined : config.apiKeys[config.provider];
  const configuredProviders = WEB_SEARCH_PROVIDER_IDS.filter(
    (id) => id !== 'auto' && Boolean(config.apiKeys[id]?.encrypted)
  );
  return {
    enabled: config.enabled,
    provider: config.provider,
    hasApiKey: Boolean(activeKey?.encrypted),
    apiKeyHint: activeKey?.hint ?? '',
    configuredProviders,
  };
};

/**
 * 读取当前脱敏联网搜索设置
 */
export const getWebSearchSettings = (): WebSearchSettings => toPublicSettings(parseStoredConfig(readWebSearchConfig()));

/**
 * 判断当前是否允许 AI 导演调用联网搜索工具
 */
export const isWebSearchEnabled = (): boolean => parseStoredConfig(readWebSearchConfig()).enabled;

/**
 * 校验并持久化联网搜索设置；若包含明文 API Key 则经操作系统 safeStorage 加密后落盘
 */
export const saveWebSearchSettings = async (rawInput: unknown): Promise<WebSearchSettings> => {
  if (!isPlain(rawInput)) {
    throw new Error('联网搜索配置参数格式无效。');
  }
  const input = rawInput as SaveWebSearchSettingsInput;
  const current = parseStoredConfig(readWebSearchConfig());

  const nextEnabled = typeof input.enabled === 'boolean' ? input.enabled : current.enabled;
  let nextProvider = current.provider;
  if (input.provider !== undefined) {
    if (!isValidProvider(input.provider)) {
      throw new Error('不支持的搜索引擎类型。');
    }
    nextProvider = input.provider;
  }

  const nextApiKeys: Partial<Record<WebSearchProviderId, StoredWebSearchKeyRecord>> = { ...current.apiKeys };
  if (nextProvider !== 'auto') {
    if (input.clearApiKey) {
      delete nextApiKeys[nextProvider];
    } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
      const plaintext = input.apiKey.trim();
      if (plaintext.length > 512) {
        throw new Error('API Key 长度超出允许范围。');
      }
      const encrypted = await encryptSecret(plaintext);
      nextApiKeys[nextProvider] = {
        encrypted,
        hint: maskApiKey(plaintext),
      };
    }
  }

  const nextConfig: StoredWebSearchConfig = {
    enabled: nextEnabled,
    provider: nextProvider,
    apiKeys: nextApiKeys,
  };
  persistWebSearchConfig(nextConfig);
  return toPublicSettings(nextConfig);
};

/**
 * 在主进程内存中解密指定引擎的 API Key，并在系统要求升级密文时顺带重加密落盘
 */
const resolveDecryptedApiKey = async (
  config: StoredWebSearchConfig,
  provider: WebSearchProviderId
): Promise<string> => {
  if (provider === 'auto') return '';
  const record = config.apiKeys[provider];
  if (!record?.encrypted) return '';
  const decrypted = await decryptSecret(record.encrypted);
  if (decrypted.shouldReEncrypt && decrypted.plaintext) {
    try {
      const upgraded = await encryptSecret(decrypted.plaintext);
      const nextConfig: StoredWebSearchConfig = {
        ...config,
        apiKeys: {
          ...config.apiKeys,
          [provider]: { encrypted: upgraded, hint: record.hint || maskApiKey(decrypted.plaintext) },
        },
      };
      persistWebSearchConfig(nextConfig);
    } catch {
      // 重加密升级失败不阻断本次检索。
    }
  }
  return decrypted.plaintext;
};

/**
 * 供 AI 导演调用的统一主进程联网搜索入口：校验总开关、按需解密 BYOK 密钥并执行检索
 */
export const executeDirectorWebSearch = async ({
  query,
  scope = 'general',
  signal,
  fetcher = performWebFetch,
}: {
  query: string;
  scope?: WebSearchScope;
  signal?: AbortSignal;
  fetcher?: HttpFetcher;
}): Promise<AgentWebSearchReply> => {
  const config = parseStoredConfig(readWebSearchConfig());
  if (!config.enabled) {
    const msg = '联网搜索已在设置中关闭，如需查询外部资料请在「设置 → 联网搜索」中开启。';
    return { ok: false, summary: msg, error: msg };
  }

  let effectiveProvider: WebSearchProviderId = config.provider;
  let apiKey = '';
  let fallbackNote: string | undefined;

  if (config.provider !== 'auto') {
    try {
      apiKey = await resolveDecryptedApiKey(config, config.provider);
    } catch {
      const msg = `无法解密 ${getWebSearchProviderLabel(config.provider)} API Key，请检查系统安全存储或重新保存密钥。`;
      return { ok: false, summary: msg, error: msg };
    }
    if (!apiKey) {
      effectiveProvider = 'auto';
      fallbackNote = `未保存 ${getWebSearchProviderLabel(config.provider)} 密钥，已自动回退公开聚合`;
    }
  }

  try {
    const result = await runWebSearchQuery({
      query,
      scope,
      provider: effectiveProvider,
      apiKey,
      signal,
      fetcher,
    });
    return toAgentWebSearchReply(result, fallbackNote);
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw error;
    }
    const message = error instanceof Error ? error.message : '联网检索暂时不可用，请检查网络连接。';
    return { ok: false, summary: message, error: message };
  }
};

/**
 * 供设置面板调用的联网搜索连通性测试（支持保存前临时传入 provider 与 apiKey 预先验证）
 */
export const testWebSearchConnection = async (
  rawInput?: unknown,
  fetcher: HttpFetcher = performWebFetch
): Promise<WebSearchTestResult> => {
  const start = Date.now();
  const config = parseStoredConfig(readWebSearchConfig());
  const input = isPlain(rawInput) ? rawInput : {};
  const provider = isValidProvider(input.provider) ? input.provider : config.provider;
  const providerLabel = getWebSearchProviderLabel(provider);

  let apiKey = '';
  if (provider !== 'auto') {
    if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
      apiKey = input.apiKey.trim();
    } else {
      try {
        apiKey = await resolveDecryptedApiKey(config, provider);
      } catch (error) {
        return {
          ok: false,
          providerLabel,
          resultCount: 0,
          durationMs: Date.now() - start,
          error: error instanceof Error ? error.message : '无法解密已保存的 API Key。',
        };
      }
    }
    if (!apiKey) {
      return {
        ok: false,
        providerLabel,
        resultCount: 0,
        durationMs: Date.now() - start,
        error: `请先输入 ${providerLabel} API Key 再测试连通性。`,
      };
    }
  }

  try {
    const result = await runWebSearchQuery({
      query: 'aespa LEMONADE song',
      scope: 'music',
      provider,
      apiKey,
      fetcher,
    });
    return {
      ok: result.ok,
      providerLabel: result.providerLabel,
      resultCount: result.hits.length,
      durationMs: Date.now() - start,
      ...(result.hits[0]?.title ? { sampleTitle: result.hits[0].title } : {}),
      ...(result.error ? { error: result.error } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      providerLabel,
      resultCount: 0,
      durationMs: Date.now() - start,
      error: error instanceof Error ? error.message : '网络请求超时或无法连接搜索服务。',
    };
  }
};
