import {
  COVER_FETCH_TIMEOUT_MS,
  performHttpFetch,
  normalizeAllowedCcLicense,
  sanitizeSourcePageUrl,
  COVER_FETCH_HEADERS,
  downloadVerifiedImageAsDataUrl,
} from './cover-request';

import type { MusicCoverCandidate } from '@prismreel/shared';

/**
 * 规整字符串以便进行歌名/歌手相似度匹配
 */
export const normalizeMatchText = (value: string): string =>
  value
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]|（.*?）|【.*?】/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();

export interface ItunesSearchResult {
  results?: {
    trackName?: string;
    license?: string;
    trackViewUrl?: string;
    artistName?: string;
    trackTimeMillis?: number;
    artworkUrl100?: string;
    artworkUrl60?: string;
  }[];
}

/**
 * 第 2 级：查询免 Key iTunes Search API 获取正规发行歌曲高清专辑封面（带时长容差防串歌）
 */
export const queryItunesCover = async (
  trackTitle: string,
  artist: string,
  durationSec: number
): Promise<MusicCoverCandidate | null> => {
  const cleanTitle = trackTitle.trim();
  const cleanArtist = artist.trim();
  if (!cleanTitle) {
    return null;
  }

  try {
    const term = [cleanArtist, cleanTitle].filter(Boolean).join(' ');
    const params = new URLSearchParams({
      term,
      entity: 'song',
      limit: '6',
    });
    const response = await performHttpFetch(`https://itunes.apple.com/search?${params.toString()}`, {
      headers: COVER_FETCH_HEADERS,
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as ItunesSearchResult;
    const list = Array.isArray(payload.results) ? payload.results : [];
    if (list.length === 0) {
      return null;
    }

    const normTitle = normalizeMatchText(cleanTitle);
    const normArtist = normalizeMatchText(cleanArtist);

    let bestItem: NonNullable<ItunesSearchResult['results']>[number] | null = null;
    let bestScore = -1;

    for (const item of list) {
      if (!item.artworkUrl100 && !item.artworkUrl60) {
        continue;
      }
      const itemTitle = normalizeMatchText(item.trackName ?? '');
      const itemArtist = normalizeMatchText(item.artistName ?? '');
      if (!itemTitle) {
        continue;
      }

      let score = 0;
      if (itemTitle === normTitle) {
        score += 5;
      } else if (itemTitle.includes(normTitle) || normTitle.includes(itemTitle)) {
        score += 3;
      } else {
        continue;
      }

      if (normArtist && itemArtist) {
        if (itemArtist === normArtist || itemArtist.includes(normArtist) || normArtist.includes(itemArtist)) {
          score += 3;
        }
      }

      if (durationSec > 10 && typeof item.trackTimeMillis === 'number' && item.trackTimeMillis > 0) {
        const diffSec = Math.abs(item.trackTimeMillis / 1000 - durationSec);
        if (diffSec <= 6) {
          score += 4;
        } else if (diffSec > 18) {
          score -= 4;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }

    if (!bestItem || bestScore < 3) {
      return null;
    }

    const license = normalizeAllowedCcLicense(bestItem.license);
    if (!license) return null;
    const rawArtUrl = bestItem.artworkUrl100 ?? bestItem.artworkUrl60 ?? '';
    const highResUrl = rawArtUrl.replace(/\/\d+x\d+bb\.(jpg|png|webp)/i, '/600x600bb.jpg');
    const dataUrl = await downloadVerifiedImageAsDataUrl(highResUrl);
    if (!dataUrl) {
      return null;
    }

    const label = [bestItem.artistName, bestItem.trackName].filter(Boolean).join(' - ') || cleanTitle;
    return {
      id: `itunes-${Date.now()}`,
      source: 'itunes',
      license,
      creator: bestItem.artistName,
      sourcePageUrl: sanitizeSourcePageUrl(bestItem.trackViewUrl),
      attribution: [bestItem.artistName, license].filter(Boolean).join(' · '),
      dataUrl,
      title: `专辑封面 · ${label}`,
    };
  } catch {
    return null;
  }
};
