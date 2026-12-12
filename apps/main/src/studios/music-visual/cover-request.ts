import { MAX_COVER_BYTES, detectImageMime, encodeCoverBytesToDataUrl } from './cover-format';

/**
 * 免 Key 公开封面接口（iTunes / Openverse / Wikimedia Commons）单次网络请求超时时间（毫秒）
 */
export const COVER_FETCH_TIMEOUT_MS = 9_000;

export type HttpFetcher = (url: string, init: RequestInit) => Promise<Response>;

/**
 * 优先使用 Electron 主进程 `net.fetch`（原生继承系统代理与系统证书），纯 Node 单测环境平滑回退 `globalThis.fetch`
 */
export const performHttpFetch: HttpFetcher = async (url, init) => {
  if (typeof process !== 'undefined' && process.versions?.electron) {
    try {
      const electronModule = await import('electron');
      if (typeof electronModule.net?.fetch === 'function') {
        // 网络错误交给图库调用方处理，避免绕过系统代理再次发送同一查询。
        return electronModule.net.fetch(url, init);
      }
    } catch {
      // 非 Electron 主进程环境静默回退标准 fetch。
    }
  }
  return fetch(url, init);
};

/**
 * 规范化并筛选允许视频二创与公开发布的开源 CC 许可证（过滤缺失许可、NC 非商业、ND 禁止演绎及未知版权）
 *
 * 仅接受明确可改编与分发的公开许可：CC0、PDM（公有领域）、CC BY、CC BY-SA。
 */
export const normalizeAllowedCcLicense = (rawLicense?: string, rawVersion?: string): string | null => {
  if (typeof rawLicense !== 'string') {
    return null;
  }
  const normalized = rawLicense.trim().toLowerCase().replace(/\s+/g, ' ');
  const match = /^(.+?)(?: (\d+\.\d+)(?: (?:international|unported))?)?$/.exec(normalized);
  const name = match?.[1];
  if (!name) {
    return null;
  }

  const statedVersion = typeof rawVersion === 'string' ? rawVersion.trim() : '';
  if (statedVersion && (!/^\d+\.\d+$/.test(statedVersion) || (match[2] && match[2] !== statedVersion))) {
    return null;
  }
  const version = match[2] ?? statedVersion;
  const suffix = version ? ` ${version}` : '';

  if (/^(?:cc0|cc 0|cc-zero|creative commons zero)$/.test(name)) {
    return `CC0${suffix}`;
  }

  if (/^(?:pdm|public domain(?: mark)?)$/.test(name)) {
    return 'PDM';
  }

  if (/^(?:(?:cc[ -]?)?by[ -]sa|(?:creative commons )?attribution[ -]sharealike)$/.test(name)) {
    return `CC BY-SA${suffix}`;
  }

  if (/^(?:(?:cc[ -]?)?by|(?:creative commons )?attribution)$/.test(name)) {
    return `CC BY${suffix}`;
  }

  return null;
};

/**
 * 校验外部来源页面 URL（仅接受 http/https）
 */
export const sanitizeSourcePageUrl = (raw?: string): string | undefined => {
  if (typeof raw !== 'string' || !raw.trim()) {
    return undefined;
  }
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 512);
    }
  } catch {
    return undefined;
  }
  return undefined;
};

/**
 * 在线检索请求头（标识开源桌面端身份，遵守 Openverse / iTunes 友好调用礼仪）
 */
export const COVER_FETCH_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'PrismReel/0.1 (Open-Source Desktop Music Visualizer)',
};

/**
 * 清理 Wikimedia 扩展元数据中的 HTML 标签与冗余空白
 */
export const stripHtmlMetadata = (raw?: string): string =>
  (raw ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * 安全下载远程位图，严格限制体积 <= 8MB 并执行字节魔数校验（绝不信任远程 Content-Type）
 */
export const downloadVerifiedImageAsDataUrl = async (
  url: string,
  fetcher: HttpFetcher = performHttpFetch
): Promise<string | null> => {
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return null;
    }

    const response = await fetcher(parsedUrl.toString(), {
      headers: { 'User-Agent': COVER_FETCH_HEADERS['User-Agent'] },
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }

    const contentLengthHeader = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_COVER_BYTES) {
      return null;
    }

    const reader = response.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let received = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > MAX_COVER_BYTES) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const arrayBuffer = Buffer.concat(chunks, received);
    if (arrayBuffer.byteLength < 64 || arrayBuffer.byteLength > MAX_COVER_BYTES) {
      return null;
    }

    const bytes = new Uint8Array(arrayBuffer);
    const mime = detectImageMime(bytes);
    if (!mime) {
      return null;
    }

    return encodeCoverBytesToDataUrl(bytes, mime);
  } catch {
    return null;
  }
};

/**
 * 中文音乐情绪/意象词到高审美英文摄影意境关键词的映射表（离线无模型或 Demo 小样搜图兜底）
 */
export const MOOD_KEYWORD_DICTIONARY: readonly [RegExp, string][] = [
  [/午夜|深夜|暗夜|凌晨|黑夜|夜色|晚安|失眠|night|midnight/i, 'midnight dark atmospheric moody'],
  [/雨|暴雨|梅雨|烟雨|雨滴|窗外|rain|drizzle/i, 'rainy night window neon reflection'],
  [/海|海洋|深海|海浪|潮汐|海岸|月海|ocean|sea|wave|tide/i, 'dark ocean waves moonlight reflection'],
  [/樱|樱花|落花|花瓣|春|sakura|cherry|blossom/i, 'cherry blossom night aesthetic petals'],
  [/星|星空|银河|宇宙|黑洞|星球|流星|star|galaxy|cosmos|space/i, 'deep space nebula starry night sky'],
  [/日落|落日|黄昏|晚霞|夕阳|余晖|sunset|dusk|golden/i, 'cinematic sunset golden hour clouds'],
  [/赛博|霓虹|电音|未来|都市|街头|cyber|neon|synth|city/i, 'cyberpunk neon city street night'],
  [/森林|山|云|雾|风|清晨|森|forest|mountain|mist|cloud/i, 'misty pine forest atmospheric landscape'],
  [/江南|古风|国风|水墨|青花|江湖|禅|竹|烟|ink|bamboo|ancient/i, 'misty chinese mountain lake ink aesthetic'],
  [/黑胶|咖啡|爵士|慵懒|复古|旧时光|vinyl|lofi|jazz|retro/i, 'vintage vinyl record warm cafe aesthetic'],
  [/雪|冬|冰|极光|寒|snow|winter|aurora/i, 'winter snowfall aurora night sky'],
  [/火焰|燃烧|摇滚|高燃|狂欢|fire|flame|rock|live/i, 'concert stage dramatic spotlight glow'],
  [
    /孤独|回忆|思念|梦|梦幻|温柔|治愈|寂寞|失落|等待|爱|恋|心动|想念|dream|memory|lonely|love/i,
    'dreamy minimalist twilight silhouette',
  ],
];

/**
 * 将中文歌名、歌手或用户关键词映射为高审美英文摄影意境词，供免 Key Openverse CC 图库检索
 *
 * @param rawQuery 用户主动输入的意境检索词或 AI 建议词
 * @param trackTitle 可选曲目标题
 * @param artist 可选歌手名
 */
export const buildMoodSearchQuery = (rawQuery = '', trackTitle = '', artist = ''): string => {
  const cleanedRaw = rawQuery.trim();
  // 若已包含明确的英文摄影关键词且不含中文或本地路径特征，清洗为纯英文词组后保留
  if (
    cleanedRaw &&
    /[a-z]{3,}/i.test(cleanedRaw) &&
    !/[\u4e00-\u9fa5]/.test(cleanedRaw) &&
    !/[\\/:]/.test(cleanedRaw)
  ) {
    const safeWords = cleanedRaw
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter((word) => word.length >= 2)
      .slice(0, 8);
    if (safeWords.length > 0) {
      return safeWords.join(' ').slice(0, 80);
    }
  }

  const combinedText = [cleanedRaw, trackTitle, artist].filter(Boolean).join(' ');
  const matchedPhrases: string[] = [];
  for (const [pattern, phrase] of MOOD_KEYWORD_DICTIONARY) {
    if (pattern.test(combinedText)) {
      matchedPhrases.push(phrase);
      if (matchedPhrases.length >= 2) {
        break;
      }
    }
  }

  if (matchedPhrases.length > 0) {
    return `${matchedPhrases.join(' ')} cinematic`;
  }

  return 'midnight atmospheric abstract light minimal aesthetic';
};
