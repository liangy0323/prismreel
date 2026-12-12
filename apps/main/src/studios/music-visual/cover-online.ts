import {
  COVER_FETCH_TIMEOUT_MS,
  performHttpFetch,
  normalizeAllowedCcLicense,
  sanitizeSourcePageUrl,
  COVER_FETCH_HEADERS,
  stripHtmlMetadata,
  downloadVerifiedImageAsDataUrl,
} from './cover-request';
import type { HttpFetcher } from './cover-request';
import type { MusicCoverCandidate } from '@prismreel/shared';

/**
 * 第 3 级：查询免 Key 开源 CC 协议图库 Openverse 获取 4~6 张高契合意境候选图（天然适配 Demo 小样与原创曲）
 */
export const queryOpenverseCovers = async (
  query: string,
  limit = 4,
  fetcher: HttpFetcher = performHttpFetch
): Promise<MusicCoverCandidate[]> => {
  const safeLimit = Math.min(6, Math.max(1, Math.round(limit)));
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return [];
  }

  try {
    const params = new URLSearchParams({
      q: cleanQuery,
      page_size: String(Math.min(12, safeLimit * 3)),
      license_type: 'commercial,modification',
      mature: 'false',
    });
    const response = await fetcher(`https://api.openverse.org/v1/images/?${params.toString()}`, {
      headers: COVER_FETCH_HEADERS,
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Openverse 请求失败（HTTP ${response.status}）。`);
    }

    const payload = (await response.json()) as OpenverseSearchResult;
    const rawItems = Array.isArray(payload.results) ? payload.results : [];

    // 严格校验开源许可（仅保留允许二创和公开发布的 CC0/PDM/CC BY/CC BY-SA），同时过滤极端宽高比
    const filtered = rawItems
      .map((item) => ({
        item,
        normalizedLicense: normalizeAllowedCcLicense(item.license, item.license_version),
      }))
      .filter(({ item, normalizedLicense }) => {
        if (!normalizedLicense) {
          return false;
        }
        const targetUrl = item.thumbnail || item.url;
        if (!targetUrl) {
          return false;
        }
        if (item.width && item.height) {
          const aspect = item.width / Math.max(1, item.height);
          if (aspect < 0.45 || aspect > 2.4) {
            return false;
          }
        }
        return true;
      });

    const batch = filtered.slice(0, safeLimit + 2);
    const settled = await Promise.allSettled(
      batch.map(async ({ item, normalizedLicense }, index): Promise<MusicCoverCandidate | null> => {
        const imgUrl = item.thumbnail || item.url || '';
        const dataUrl = await downloadVerifiedImageAsDataUrl(imgUrl, fetcher);
        if (!dataUrl || !normalizedLicense) {
          return null;
        }
        const creator = item.creator?.trim().slice(0, 60) || 'Openverse Contributor';
        const sourcePageUrl = sanitizeSourcePageUrl(item.foreign_landing_url || item.url);
        return {
          id: `openverse-${item.id || index}`,
          source: 'openverse',
          dataUrl,
          title: item.title?.trim().slice(0, 40) || `意境候选 ${index + 1}`,
          creator,
          license: normalizedLicense,
          ...(sourcePageUrl ? { sourcePageUrl } : {}),
          attribution: `${creator} (${normalizedLicense}) · Openverse`,
        };
      })
    );

    const candidates: MusicCoverCandidate[] = [];
    for (const entry of settled) {
      if (entry.status === 'fulfilled' && entry.value) {
        candidates.push(entry.value);
        if (candidates.length >= safeLimit) {
          break;
        }
      }
    }
    return candidates;
  } catch (error) {
    throw new Error('Openverse 图片检索失败。', { cause: error });
  }
};

/**
 * 第 3 级冗余源：查询免 Key Wikimedia Commons 开源 CC 摄影图库（如实标注 `source: 'wikimedia'` 并按许可严格筛选）
 */
export const queryWikimediaCommonsCovers = async (
  query: string,
  limit = 4,
  fetcher: HttpFetcher = performHttpFetch
): Promise<MusicCoverCandidate[]> => {
  const safeLimit = Math.min(6, Math.max(1, Math.round(limit)));
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return [];
  }

  try {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: `filetype:bitmap ${cleanQuery}`,
      gsrnamespace: '6',
      gsrlimit: String(Math.min(10, safeLimit * 2 + 2)),
      prop: 'imageinfo',
      iiprop: 'url|size|mime|extmetadata',
      iiurlwidth: '1280',
      format: 'json',
    });

    const response = await fetcher(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      headers: COVER_FETCH_HEADERS,
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Wikimedia Commons 请求失败（HTTP ${response.status}）。`);
    }

    const payload = (await response.json()) as WikimediaCommonsSearchResult;
    const pages = Object.values(payload.query?.pages ?? {});
    const filtered = pages
      .map((page) => {
        const info = page.imageinfo?.[0];
        const rawLicense = stripHtmlMetadata(info?.extmetadata?.LicenseShortName?.value);
        return {
          page,
          info,
          normalizedLicense: normalizeAllowedCcLicense(rawLicense),
        };
      })
      .filter(({ info, normalizedLicense }) => {
        if (!info || !normalizedLicense) {
          return false;
        }
        if (info.mime !== 'image/jpeg' && info.mime !== 'image/png' && info.mime !== 'image/webp') {
          return false;
        }
        const targetUrl = info.thumburl || info.url;
        if (!targetUrl) {
          return false;
        }
        if (info.width && info.height) {
          if (info.width < 480 || info.height < 320) {
            return false;
          }
          const aspect = info.width / Math.max(1, info.height);
          if (aspect < 0.45 || aspect > 2.4) {
            return false;
          }
        }
        return true;
      });

    const batch = filtered.slice(0, safeLimit + 2);
    const settled = await Promise.allSettled(
      batch.map(async ({ page, info, normalizedLicense }, index): Promise<MusicCoverCandidate | null> => {
        const imgUrl = info?.thumburl || info?.url || '';
        if (!imgUrl || !normalizedLicense) {
          return null;
        }
        const dataUrl = await downloadVerifiedImageAsDataUrl(imgUrl, fetcher);
        if (!dataUrl) {
          return null;
        }
        const rawTitle = (page.title ?? '')
          .replace(/^File:/i, '')
          .replace(/\.[^.]+$/, '')
          .replace(/_/g, ' ')
          .trim();
        const creator = stripHtmlMetadata(info?.extmetadata?.Artist?.value).slice(0, 60) || 'Wikimedia Contributor';
        const sourcePageUrl = sanitizeSourcePageUrl(info?.descriptionurl || info?.url);
        return {
          id: `wikimedia-${page.pageid || index}`,
          source: 'wikimedia',
          dataUrl,
          title: rawTitle.slice(0, 40) || `意境候选 ${index + 1}`,
          creator,
          license: normalizedLicense,
          ...(sourcePageUrl ? { sourcePageUrl } : {}),
          attribution: `${creator} (${normalizedLicense}) · Wikimedia Commons`,
        };
      })
    );

    const candidates: MusicCoverCandidate[] = [];
    for (const entry of settled) {
      if (entry.status === 'fulfilled' && entry.value) {
        candidates.push(entry.value);
        if (candidates.length >= safeLimit) {
          break;
        }
      }
    }
    return candidates;
  } catch (error) {
    throw new Error('Wikimedia Commons 图片检索失败。', { cause: error });
  }
};

/**
 * 并行查询免 Key Openverse 与 Wikimedia Commons 开源摄影图库并汇总去重，避免单源 504 导致搜图空手而归
 */
export const queryFreeCcMoodCovers = async (
  query: string,
  limit = 4,
  fetcher: HttpFetcher = performHttpFetch
): Promise<MusicCoverCandidate[]> => {
  const safeLimit = Math.min(6, Math.max(1, Math.round(limit)));
  const [openverseRes, wikimediaRes] = await Promise.allSettled([
    queryOpenverseCovers(query, safeLimit, fetcher),
    queryWikimediaCommonsCovers(query, safeLimit, fetcher),
  ]);
  if (openverseRes.status === 'rejected' && wikimediaRes.status === 'rejected') {
    throw new AggregateError([openverseRes.reason, wikimediaRes.reason], '开源图库连接失败，请稍后重试。');
  }

  const combined: MusicCoverCandidate[] = [];
  const seenIds = new Set<string>();
  const lists = [
    openverseRes.status === 'fulfilled' ? openverseRes.value : [],
    wikimediaRes.status === 'fulfilled' ? wikimediaRes.value : [],
  ];

  for (const list of lists) {
    for (const item of list) {
      if (seenIds.has(item.id)) {
        continue;
      }
      seenIds.add(item.id);
      combined.push(item);
      if (combined.length >= safeLimit) {
        return combined;
      }
    }
  }
  return combined;
};

export interface OpenverseSearchResult {
  results?: {
    id?: string;
    title?: string;
    url?: string;
    thumbnail?: string;
    foreign_landing_url?: string;
    creator?: string;
    license?: string;
    license_version?: string;
    width?: number;
    height?: number;
  }[];
}

export interface WikimediaCommonsSearchResult {
  query?: {
    pages?: Record<
      string,
      {
        pageid?: number;
        title?: string;
        imageinfo?: {
          url?: string;
          thumburl?: string;
          descriptionurl?: string;
          mime?: string;
          width?: number;
          height?: number;
          extmetadata?: {
            Artist?: { value?: string };
            LicenseShortName?: { value?: string };
          };
        }[];
      }
    >;
  };
}
