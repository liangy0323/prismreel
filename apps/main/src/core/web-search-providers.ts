import type { HttpFetcher, WebSearchHit, WebSearchMusicMetadata } from '@/types';

/**
 * 开源桌面端标准请求标识，遵守维基百科、iTunes 与 MusicBrainz 公开 API 调用礼仪
 */
export const WEB_SEARCH_USER_AGENT = 'PrismReel/0.1 (Open-Source Desktop Creative Studio)';

/**
 * 通用公开网页搜索使用的标准桌面浏览器标识，避免被必应/DuckDuckGo 误判降级为首页空壳
 */
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

/**
 * 单次网页或接口响应读取的最大字节上限（512 KB），防止超大响应占用过多内存
 */
const MAX_RESPONSE_BYTES = 512 * 1024;

/**
 * 网页结果单条摘要的最大字符长度
 */
const MAX_SNIPPET_CHARS = 320;

/**
 * 维基百科精读正文单条最大字符长度（保留曲风、编曲与视觉概念等高密度信息）
 */
const MAX_WIKI_EXTRACT_CHARS = 750;

/**
 * 优先使用 Electron 主进程 net.fetch（自动继承系统代理与根证书），纯 Node 单测环境自动回退 fetch
 */
export const performWebFetch: HttpFetcher = async (url, init) => {
  if (typeof process !== 'undefined' && process.versions?.electron) {
    try {
      const electronModule = await import('electron');
      if (typeof electronModule.net?.fetch === 'function') {
        return electronModule.net.fetch(url, init);
      }
    } catch {
      // 非 Electron 主进程环境静默回退标准 fetch。
    }
  }
  return fetch(url, init);
};

/**
 * 合并上游取消信号与单路请求超时，保证用户停止回合或单源卡顿时及时中止网络请求
 */
export const createTimedSignal = (timeoutMs: number, signal?: AbortSignal): AbortSignal => {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
};

/**
 * 以严格字节上限读取响应正文，避免异常大包导致内存抖动
 */
export const readBoundedText = async (response: Response, maxBytes = MAX_RESPONSE_BYTES): Promise<string> => {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, maxBytes);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      if (remaining <= 0) {
        await reader.cancel().catch(() => undefined);
        break;
      }
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
};

/**
 * 解码常见 HTML 与 XML 命名/数字实体
 */
export const decodeHtmlEntities = (raw: string): string =>
  raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ');

/**
 * 清洗网页或接口返回的富文本摘要，移除脚本/标签并折叠多余空白
 */
export const cleanSnippet = (raw: unknown, maxChars = MAX_SNIPPET_CHARS): string => {
  if (typeof raw !== 'string') return '';
  const stripped = decodeHtmlEntities(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length <= maxChars) return stripped;
  return stripped.slice(0, Math.max(1, maxChars - 1)).trimEnd() + '…';
};

/**
 * 从公开结果链接中仅提取简短站点域名，避免把含跟踪参数的完整 URL 传入上下文
 */
export const extractSourceHost = (rawUrl: unknown, fallback: string): string => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return fallback;
  try {
    const normalized = rawUrl.trim().startsWith('//') ? `https:${rawUrl.trim()}` : rawUrl.trim();
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback;
    // 解包 DuckDuckGo 跳转链接中的真实目标域名
    if (parsed.hostname.endsWith('duckduckgo.com') && parsed.searchParams.has('uddg')) {
      const target = parsed.searchParams.get('uddg');
      if (target) return extractSourceHost(target, fallback);
    }
    return parsed.hostname.replace(/^www\./i, '').slice(0, 80) || fallback;
  } catch {
    return fallback;
  }
};

const isPlain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const hasCjk = (text: string): boolean => /[\u4e00-\u9fff]/.test(text);

/**
 * 解析带清晰容错的 JSON 响应
 */
const readJsonSafely = async (response: Response): Promise<unknown> => {
  const text = await readBoundedText(response);
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

/**
 * 免 Key：查询 iTunes Search 公开接口，提取准确的曲名、艺人、专辑、主流派与发行年份
 */
export const searchItunesMusic = async (
  query: string,
  fetcher: HttpFetcher = performWebFetch,
  signal?: AbortSignal,
  timeoutMs = 5_000
): Promise<{ music?: WebSearchMusicMetadata; hits: WebSearchHit[] }> => {
  const url = `https://itunes.apple.com/search?media=music&entity=song&limit=4&term=${encodeURIComponent(query)}`;
  const response = await fetcher(url, {
    headers: { Accept: 'application/json', 'User-Agent': WEB_SEARCH_USER_AGENT },
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) return { hits: [] };

  const payload = await readJsonSafely(response);
  if (!isPlain(payload) || !Array.isArray(payload.results)) return { hits: [] };

  const items = payload.results.filter(isPlain);
  if (!items.length) return { hits: [] };

  const first = items[0]!;
  const releaseRaw = typeof first.releaseDate === 'string' ? first.releaseDate : '';
  const yearMatch = /^(\d{4})/.exec(releaseRaw);
  const music: WebSearchMusicMetadata = {
    ...(typeof first.trackName === 'string' && first.trackName.trim() ? { trackName: first.trackName.trim() } : {}),
    ...(typeof first.artistName === 'string' && first.artistName.trim() ? { artistName: first.artistName.trim() } : {}),
    ...(typeof first.collectionName === 'string' && first.collectionName.trim()
      ? { albumName: first.collectionName.trim() }
      : {}),
    ...(typeof first.primaryGenreName === 'string' && first.primaryGenreName.trim()
      ? { genre: first.primaryGenreName.trim() }
      : {}),
    ...(yearMatch?.[1] ? { releaseYear: yearMatch[1] } : {}),
  };

  const hits: WebSearchHit[] = [];
  for (const item of items.slice(0, 2)) {
    const track = cleanSnippet(item.trackName, 80);
    const artist = cleanSnippet(item.artistName, 80);
    const album = cleanSnippet(item.collectionName, 100);
    const genre = cleanSnippet(item.primaryGenreName, 40);
    const year = typeof item.releaseDate === 'string' ? item.releaseDate.slice(0, 4) : '';
    if (!track && !artist) continue;
    const parts = [
      artist ? `艺人：${artist}` : '',
      album ? `专辑：《${album}》` : '',
      genre ? `曲风：${genre}` : '',
      /^\d{4}$/.test(year) ? `发行年份：${year}` : '',
    ].filter(Boolean);
    hits.push({
      title: [artist, track].filter(Boolean).join(' - '),
      snippet: parts.join('；'),
      source: 'itunes.apple.com',
      kind: 'music',
    });
  }

  return { music, hits };
};

/**
 * 免 Key：查询 MusicBrainz 公开录音接口，补充细分曲风与风格标签
 */
export const searchMusicBrainzTags = async (
  query: string,
  fetcher: HttpFetcher = performWebFetch,
  signal?: AbortSignal,
  timeoutMs = 3_500
): Promise<{ tags: string[]; hit?: WebSearchHit }> => {
  const url = `https://musicbrainz.org/ws/2/recording/?fmt=json&limit=3&query=${encodeURIComponent(query)}`;
  const response = await fetcher(url, {
    headers: { Accept: 'application/json', 'User-Agent': WEB_SEARCH_USER_AGENT },
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) return { tags: [] };

  const payload = await readJsonSafely(response);
  if (!isPlain(payload) || !Array.isArray(payload.recordings)) return { tags: [] };

  const tagWeights = new Map<string, number>();
  let topTitle = '';
  let topArtist = '';
  for (const recording of payload.recordings.filter(isPlain)) {
    if (!topTitle && typeof recording.title === 'string') topTitle = cleanSnippet(recording.title, 80);
    if (!topArtist && Array.isArray(recording['artist-credit'])) {
      const credit = recording['artist-credit'].find(isPlain);
      if (credit && typeof credit.name === 'string') topArtist = cleanSnippet(credit.name, 80);
    }
    if (!Array.isArray(recording.tags)) continue;
    for (const tag of recording.tags.filter(isPlain)) {
      const name = cleanSnippet(tag.name, 40).toLowerCase();
      if (!name) continue;
      const count = typeof tag.count === 'number' && Number.isFinite(tag.count) ? tag.count : 1;
      tagWeights.set(name, (tagWeights.get(name) ?? 0) + count);
    }
  }

  const tags = [...tagWeights.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name)
    .slice(0, 8);
  if (!tags.length) return { tags: [] };

  return {
    tags,
    hit: {
      title: [topArtist, topTitle].filter(Boolean).join(' - ') || query,
      snippet: `MusicBrainz 细分流派与社区标签：${tags.join('、')}`,
      source: 'musicbrainz.org',
      kind: 'music',
    },
  };
};

/**
 * 免 Key：按 pageid 精读单篇维基百科条目正文前段（含曲风、编曲、MV 概念等核心章节）
 */
const fetchWikipediaExtract = async (
  lang: 'zh' | 'en',
  pageId: number,
  fetcher: HttpFetcher,
  signal?: AbortSignal,
  timeoutMs = 3_000
): Promise<string> => {
  const url =
    `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&utf8=1&prop=extracts&explaintext=1&exchars=1100&pageids=` +
    String(pageId);
  const response = await fetcher(url, {
    headers: { Accept: 'application/json', 'User-Agent': WEB_SEARCH_USER_AGENT },
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) return '';

  const payload = await readJsonSafely(response);
  if (!isPlain(payload) || !isPlain(payload.query) || !isPlain(payload.query.pages)) return '';
  const page = payload.query.pages[String(pageId)];
  if (!isPlain(page) || typeof page.extract !== 'string') return '';
  return cleanSnippet(page.extract.replace(/==+\s*([^=]+?)\s*==+/g, '【$1】'), MAX_WIKI_EXTRACT_CHARS);
};

/**
 * 免 Key：查询单语种维基百科词条并优先精读前 2 篇匹配正文；网络不可达或超时时返回 null（区别于空命中 []）
 */
const queryWikipediaLang = async (
  lang: 'zh' | 'en',
  query: string,
  fetcher: HttpFetcher,
  signal?: AbortSignal,
  timeoutMs = 3_800
): Promise<WebSearchHit[] | null> => {
  const url =
    `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1&srlimit=3&srsearch=` +
    encodeURIComponent(query);
  const response = await fetcher(url, {
    headers: { Accept: 'application/json', 'User-Agent': WEB_SEARCH_USER_AGENT },
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) return null;

  const payload = await readJsonSafely(response);
  if (!isPlain(payload) || !isPlain(payload.query) || !Array.isArray(payload.query.search)) return [];

  const entries = payload.query.search.filter(isPlain).slice(0, 3);
  if (!entries.length) return [];

  // 对排名前 2 且有合法 pageid 的条目并发拉取精读正文，失败则平滑回退用 search snippet
  const enriched: Array<WebSearchHit | null> = await Promise.all(
    entries.map(async (entry, index): Promise<WebSearchHit | null> => {
      const title = cleanSnippet(entry.title, 100);
      const fallbackSnippet = cleanSnippet(entry.snippet, MAX_SNIPPET_CHARS);
      if (!title) return null;
      const pageId = typeof entry.pageid === 'number' && Number.isInteger(entry.pageid) ? entry.pageid : undefined;
      const extract =
        index < 2 && pageId !== undefined
          ? await fetchWikipediaExtract(lang, pageId, fetcher, signal, 2_800).catch(() => '')
          : '';
      const snippet = extract || fallbackSnippet;
      if (!snippet) return null;
      return {
        title,
        snippet,
        source: `${lang}.wikipedia.org`,
        kind: 'wiki',
      };
    })
  );

  return enriched.filter((item): item is WebSearchHit => item !== null);
};

/**
 * 免 Key：按查询语种优先检索中文或英文维基百科；仅在首语种网络畅通但无词条时回退另一语种
 */
export const searchWikipedia = async (
  query: string,
  fetcher: HttpFetcher = performWebFetch,
  signal?: AbortSignal
): Promise<WebSearchHit[]> => {
  const primary: 'zh' | 'en' = hasCjk(query) ? 'zh' : 'en';
  const secondary: 'zh' | 'en' = primary === 'zh' ? 'en' : 'zh';
  const primaryHits = await queryWikipediaLang(primary, query, fetcher, signal).catch(() => null);
  if (primaryHits === null) return [];
  if (primaryHits.length > 0) return primaryHits;
  return (await queryWikipediaLang(secondary, query, fetcher, signal).catch(() => null)) ?? [];
};

/**
 * 免 Key：解析 DuckDuckGo 无脚本公开 HTML 搜索页，适合多语种网页与视觉资料检索；若未包含正常结果列表则直接返回空数组
 */
export const searchDuckDuckGoHtml = async (
  query: string,
  fetcher: HttpFetcher = performWebFetch,
  signal?: AbortSignal,
  timeoutMs = 5_500
): Promise<WebSearchHit[]> => {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const response = await fetcher(url, {
    headers: {
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      'Accept-Language': hasCjk(query) ? 'zh-CN,zh;q=0.9,en;q=0.8' : 'en-US,en;q=0.9,zh-CN;q=0.8',
      'User-Agent': BROWSER_USER_AGENT,
    },
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) return [];

  const html = await readBoundedText(response);
  if (!html.includes('result__a')) return [];

  const hits: WebSearchHit[] = [];
  const chunks = html.split(/class="result__title"/i).slice(1);
  for (const chunk of chunks) {
    const linkMatch = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(chunk);
    if (!linkMatch) continue;
    const rawHref = decodeHtmlEntities(linkMatch[1] ?? '');
    const title = cleanSnippet(linkMatch[2], 120);
    const snippetMatch = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i.exec(chunk);
    const snippet = cleanSnippet(snippetMatch?.[1], MAX_SNIPPET_CHARS);
    if (!title || !snippet) continue;
    hits.push({
      title,
      snippet,
      source: extractSourceHost(rawHref, 'duckduckgo.com'),
      kind: 'web',
    });
    if (hits.length >= 6) break;
  }
  return hits;
};

/**
 * 从 XML 片段中提取指定标签的原始文本
 */
const readXmlTag = (block: string, tag: string): string => {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  return pattern.exec(block)?.[1] ?? '';
};

/**
 * 免 Key：解析 Bing 公开 RSS 检索结果（在国内直连场景下表现优异）
 */
export const searchBingRss = async (
  query: string,
  fetcher: HttpFetcher = performWebFetch,
  signal?: AbortSignal,
  timeoutMs = 5_000
): Promise<WebSearchHit[]> => {
  const url = `https://cn.bing.com/search?format=rss&q=${encodeURIComponent(query)}`;
  const response = await fetcher(url, {
    headers: {
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9',
      'Accept-Language': hasCjk(query) ? 'zh-CN,zh;q=0.9,en;q=0.8' : 'en-US,en;q=0.9,zh-CN;q=0.8',
      'User-Agent': BROWSER_USER_AGENT,
    },
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) return [];

  const xml = await readBoundedText(response);
  if (!xml.includes('<item')) return [];

  const hits: WebSearchHit[] = [];
  const itemPattern = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  for (const match of xml.matchAll(itemPattern)) {
    const block = match[1] ?? '';
    const title = cleanSnippet(readXmlTag(block, 'title'), 120);
    const snippet = cleanSnippet(readXmlTag(block, 'description'), MAX_SNIPPET_CHARS);
    const link = decodeHtmlEntities(readXmlTag(block, 'link')).trim();
    if (!title || !snippet) continue;
    hits.push({
      title,
      snippet,
      source: extractSourceHost(link, 'bing.com'),
      kind: 'web',
    });
    if (hits.length >= 6) break;
  }
  return hits;
};

/**
 * 免 Key：查询 DuckDuckGo Instant Answer 公开接口作为补充百科摘要
 */
export const searchDuckDuckGoInstant = async (
  query: string,
  fetcher: HttpFetcher = performWebFetch,
  signal?: AbortSignal,
  timeoutMs = 3_500
): Promise<{ answer?: string; hits: WebSearchHit[] }> => {
  const url = `https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&q=${encodeURIComponent(query)}`;
  const response = await fetcher(url, {
    headers: { Accept: 'application/json', 'User-Agent': WEB_SEARCH_USER_AGENT },
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) return { hits: [] };

  const payload = await readJsonSafely(response);
  if (!isPlain(payload)) return { hits: [] };

  const hits: WebSearchHit[] = [];
  const abstractText = cleanSnippet(payload.AbstractText, MAX_SNIPPET_CHARS);
  const heading = cleanSnippet(payload.Heading, 100) || query;
  const source = extractSourceHost(payload.AbstractURL, cleanSnippet(payload.AbstractSource, 40) || 'duckduckgo.com');
  if (abstractText) {
    hits.push({ title: heading, snippet: abstractText, source, kind: 'wiki' });
  }

  if (Array.isArray(payload.RelatedTopics)) {
    for (const item of payload.RelatedTopics) {
      if (!isPlain(item)) continue;
      const text = cleanSnippet(item.Text, MAX_SNIPPET_CHARS);
      if (!text) continue;
      const topicSource = extractSourceHost(item.FirstURL, 'duckduckgo.com');
      hits.push({
        title: text.split(' - ')[0]?.slice(0, 80) || heading,
        snippet: text,
        source: topicSource,
        kind: 'web',
      });
      if (hits.length >= 4) break;
    }
  }

  return {
    ...(abstractText ? { answer: abstractText } : {}),
    hits,
  };
};

/**
 * 将 BYOK 引擎 HTTP 状态码映射为不泄露密钥的清晰中文提示
 */
const throwProviderHttpError = (providerName: string, status: number): never => {
  if (status === 401 || status === 403) {
    throw new Error(`${providerName} API Key 无效或无访问权限，请在「设置 → 联网搜索」核对密钥。`);
  }
  if (status === 429) {
    throw new Error(`${providerName} 请求额度已达上限或触发限流，请稍后再试或切换免 Key 公开聚合模式。`);
  }
  throw new Error(`${providerName} 搜索服务返回异常状态（HTTP ${status}）。`);
};

/**
 * BYOK：调用 Tavily Search API（AI 专用结构化检索）
 */
export const searchTavily = async (
  query: string,
  apiKey: string,
  fetcher: HttpFetcher = performWebFetch,
  signal?: AbortSignal,
  timeoutMs = 8_500
): Promise<{ answer?: string; hits: WebSearchHit[] }> => {
  const response = await fetcher('https://api.tavily.com/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'User-Agent': WEB_SEARCH_USER_AGENT,
    },
    body: JSON.stringify({
      query,
      search_depth: 'basic',
      max_results: 6,
      include_answer: true,
    }),
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) throwProviderHttpError('Tavily', response.status);

  const payload = await readJsonSafely(response);
  if (!isPlain(payload)) return { hits: [] };

  const answer = cleanSnippet(payload.answer, 420);
  const hits: WebSearchHit[] = [];
  if (Array.isArray(payload.results)) {
    for (const row of payload.results.filter(isPlain)) {
      const title = cleanSnippet(row.title, 120);
      const snippet = cleanSnippet(row.content, MAX_SNIPPET_CHARS);
      if (!title || !snippet) continue;
      hits.push({
        title,
        snippet,
        source: extractSourceHost(row.url, 'tavily.com'),
        kind: 'web',
      });
      if (hits.length >= 6) break;
    }
  }
  return { ...(answer ? { answer } : {}), hits };
};

/**
 * BYOK：调用博查 Bocha Web Search API（面向中文与国内直连的高速检索）
 */
export const searchBocha = async (
  query: string,
  apiKey: string,
  fetcher: HttpFetcher = performWebFetch,
  signal?: AbortSignal,
  timeoutMs = 8_500
): Promise<{ hits: WebSearchHit[] }> => {
  const response = await fetcher('https://api.bochaai.com/v1/web-search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'User-Agent': WEB_SEARCH_USER_AGENT,
    },
    body: JSON.stringify({
      query,
      summary: true,
      count: 6,
    }),
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) throwProviderHttpError('博查 Bocha', response.status);

  const payload = await readJsonSafely(response);
  if (!isPlain(payload)) return { hits: [] };
  const container = isPlain(payload.data) ? payload.data : payload;
  const webPages = isPlain(container.webPages) ? container.webPages : null;
  const rows = webPages && Array.isArray(webPages.value) ? webPages.value.filter(isPlain) : [];

  const hits: WebSearchHit[] = [];
  for (const row of rows) {
    const title = cleanSnippet(row.name ?? row.title, 120);
    const snippet = cleanSnippet(row.summary ?? row.snippet, MAX_SNIPPET_CHARS);
    if (!title || !snippet) continue;
    hits.push({
      title,
      snippet,
      source: extractSourceHost(row.url, cleanSnippet(row.siteName, 40) || 'bochaai.com'),
      kind: 'web',
    });
    if (hits.length >= 6) break;
  }
  return { hits };
};

/**
 * BYOK：调用 Brave Search API
 */
export const searchBrave = async (
  query: string,
  apiKey: string,
  fetcher: HttpFetcher = performWebFetch,
  signal?: AbortSignal,
  timeoutMs = 8_500
): Promise<{ hits: WebSearchHit[] }> => {
  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=6`;
  const response = await fetcher(url, {
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': apiKey,
      'User-Agent': WEB_SEARCH_USER_AGENT,
    },
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) throwProviderHttpError('Brave Search', response.status);

  const payload = await readJsonSafely(response);
  if (!isPlain(payload) || !isPlain(payload.web) || !Array.isArray(payload.web.results)) return { hits: [] };

  const hits: WebSearchHit[] = [];
  for (const row of payload.web.results.filter(isPlain)) {
    const title = cleanSnippet(row.title, 120);
    const snippet = cleanSnippet(row.description, MAX_SNIPPET_CHARS);
    if (!title || !snippet) continue;
    hits.push({
      title,
      snippet,
      source: extractSourceHost(row.url, 'search.brave.com'),
      kind: 'web',
    });
    if (hits.length >= 6) break;
  }
  return { hits };
};

/**
 * BYOK：调用 Serper (Google Search) API
 */
export const searchSerper = async (
  query: string,
  apiKey: string,
  fetcher: HttpFetcher = performWebFetch,
  signal?: AbortSignal,
  timeoutMs = 8_500
): Promise<{ answer?: string; hits: WebSearchHit[] }> => {
  const response = await fetcher('https://google.serper.dev/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-API-KEY': apiKey,
      'User-Agent': WEB_SEARCH_USER_AGENT,
    },
    body: JSON.stringify({
      q: query,
      num: 6,
      hl: hasCjk(query) ? 'zh-cn' : 'en',
    }),
    signal: createTimedSignal(timeoutMs, signal),
  });
  if (!response.ok) throwProviderHttpError('Serper', response.status);

  const payload = await readJsonSafely(response);
  if (!isPlain(payload)) return { hits: [] };

  let answer = '';
  const hits: WebSearchHit[] = [];
  if (isPlain(payload.answerBox)) {
    answer = cleanSnippet(payload.answerBox.answer ?? payload.answerBox.snippet, 360);
  }
  if (isPlain(payload.knowledgeGraph)) {
    const kgTitle = cleanSnippet(payload.knowledgeGraph.title, 100);
    const kgDesc = cleanSnippet(payload.knowledgeGraph.description, MAX_SNIPPET_CHARS);
    if (kgTitle && kgDesc) {
      hits.push({ title: kgTitle, snippet: kgDesc, source: 'google.com', kind: 'wiki' });
    }
  }
  if (Array.isArray(payload.organic)) {
    for (const row of payload.organic.filter(isPlain)) {
      const title = cleanSnippet(row.title, 120);
      const snippet = cleanSnippet(row.snippet, MAX_SNIPPET_CHARS);
      if (!title || !snippet) continue;
      hits.push({
        title,
        snippet,
        source: extractSourceHost(row.link, 'google.com'),
        kind: 'web',
      });
      if (hits.length >= 6) break;
    }
  }
  return { ...(answer ? { answer } : {}), hits };
};
