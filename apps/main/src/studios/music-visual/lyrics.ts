import type { LrclibCandidate, TrackTags } from '@/types';
import { parseFile } from 'music-metadata';
import { parse } from 'node:path';

const cleanFileNamePart = (raw: string): string =>
  raw
    .trim()
    .replace(/(?:_(?:l|h|sq|hq|flac|mp3|wav|aac|320k|128k|lossless))+$/gi, '')
    .replace(
      /\s*[[(（【]\s*(?:hq|sq|flac|lossless|无损|高品质|官方版|mv|歌词版|试听版|320k|128k)\s*[\])）】]\s*$/gi,
      ''
    )
    .trim();

const parseFileNameTrack = (fileName: string): { trackTitle: string; artist: string } => {
  const stem = parse(fileName).name.trim();
  const spaced = /^(.+?)\s+[-–—]\s+(.+)$/.exec(stem);
  const compact = spaced ? null : /^([^-–—]+?)[-–—]([^-–—]+)$/.exec(stem);
  const pieces = spaced ?? compact;
  if (!pieces) return { trackTitle: cleanFileNamePart(stem) || stem, artist: '' };
  const artist = cleanFileNamePart(pieces[1]!.replace(/^\d{1,2}\.\s+/, ''));
  const trackTitle = cleanFileNamePart(pieces[2]!);
  return { trackTitle: trackTitle || pieces[2]!.trim(), artist };
};

/**
 * 只读受控音轨。标签缺失时识别“歌手 - 曲名”文件名并清理常见音质后缀。
 */
export async function readTrackTags(path: string, fileName: string): Promise<TrackTags> {
  const metadata = await parseFile(path, { skipCovers: true }).catch(() => undefined);
  const tags = metadata?.common;
  const fallback = parseFileNameTrack(fileName);
  const tracks = tags?.lyrics ?? [];
  const lyrics = tracks.map((item) => {
    // ID3 SYLT 的格式 2 为毫秒，格式 1 是 MPEG 帧编号，不可直接当毫秒使用。
    const synced = (item.syncText ?? [])
      .map(({ text, timestamp }) => {
        if (item.timeStampFormat !== 2 || timestamp === undefined || !Number.isFinite(timestamp) || timestamp < 0)
          return text;
        const minutes = Math.floor(timestamp / 60000);
        const seconds = ((timestamp % 60000) / 1000).toFixed(3).padStart(6, '0');
        return '[' + String(minutes).padStart(2, '0') + ':' + seconds + ']' + text;
      })
      .join('\n')
      .trim();
    return synced || item.text?.trim() || '';
  });
  const text = lyrics.find((line) => /\[\d+:\d/.test(line)) || lyrics.find(Boolean) || '';
  return {
    trackTitle: (tags?.title?.trim() || fallback.trackTitle).slice(0, 512),
    artist: (tags?.artist?.trim() || fallback.artist).slice(0, 512),
    album: tags?.album?.trim(),
    duration: metadata?.format.duration,
    lyrics: text.length <= 2097152 ? text : '',
  };
}

const stripTitleDecorators = (value: string): string =>
  cleanFileNamePart(value)
    .replace(/\s*[[(（【][^\]）)】]{1,32}[\])）】]\s*$/g, '')
    .trim();

const norm = (value: unknown): string =>
  typeof value === 'string'
    ? value
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[\s\-_'"’‘.,!?()（）【】[\]·・/]+/g, '')
    : '';

const hasNonAscii = (value: string): boolean => /[^\u0020-\u007e]/.test(value);
const isAsciiOnly = (value: string): boolean => /^[\u0020-\u007e]+$/.test(value);

const MAX_DURATION_DIFF_SEC = 12;

const pickBestLyrics = (items: LrclibCandidate[], title: string, artist: string, duration: number): string => {
  const targetTitle = norm(title);
  const baseTitle = norm(stripTitleDecorators(title));
  const targetArtist = norm(artist);
  if (!targetTitle) return '';

  const scored: { lyrics: string; score: number; diff: number }[] = [];
  for (const item of items) {
    if (
      !item ||
      typeof item.syncedLyrics !== 'string' ||
      !/\[\d+:\d/.test(item.syncedLyrics) ||
      typeof item.duration !== 'number' ||
      !Number.isFinite(item.duration)
    )
      continue;
    const diff = Math.abs(item.duration - duration);
    if (diff > MAX_DURATION_DIFF_SEC) continue;

    const candTitle = norm(item.trackName);
    const candBase = typeof item.trackName === 'string' ? norm(stripTitleDecorators(item.trackName)) : '';
    const exactTitle =
      candTitle === targetTitle || (baseTitle.length > 0 && (candBase === baseTitle || candTitle === baseTitle));
    const looseTitle =
      !exactTitle &&
      baseTitle.length >= 2 &&
      candBase.length >= 2 &&
      (candBase.includes(baseTitle) || baseTitle.includes(candBase));
    if (!exactTitle && !looseTitle) continue;

    const candArtist = norm(item.artistName);
    let artistScore = 0;
    if (targetArtist) {
      const exactArtist = candArtist === targetArtist;
      const containsArtist =
        !exactArtist &&
        targetArtist.length >= 2 &&
        candArtist.length >= 2 &&
        (candArtist.includes(targetArtist) || targetArtist.includes(candArtist));
      // 兼容中文歌手名与海外曲库英文译名（如 周杰伦 ↔ Jay Chou），仅在精确歌名且时长误差 <= 3 秒时放行。
      const crossScript =
        !exactArtist &&
        !containsArtist &&
        exactTitle &&
        diff <= 3 &&
        candArtist.length > 0 &&
        ((hasNonAscii(targetArtist) && isAsciiOnly(candArtist)) ||
          (isAsciiOnly(targetArtist) && hasNonAscii(candArtist)));
      if (!exactArtist && !containsArtist && !crossScript) continue;
      artistScore = exactArtist ? 100 : containsArtist ? 80 : 40;
    }

    const titleScore = exactTitle ? 100 : 60;
    scored.push({ lyrics: item.syncedLyrics, score: artistScore + titleScore, diff });
  }

  if (!scored.length) return '';
  if (!targetArtist && scored.length > 1) {
    const exact = scored.filter((item) => item.score >= 100 && item.diff <= 3);
    if (!exact.length) return '';
    exact.sort((a, b) => a.diff - b.diff);
    return exact[0]!.lyrics;
  }
  scored.sort((a, b) => b.score - a.score || a.diff - b.diff);
  return scored[0]!.lyrics;
};

const readLrclibJson = async (
  url: string,
  signal: AbortSignal,
  request: typeof fetch
): Promise<LrclibCandidate[] | null> => {
  const response = await request(url, {
    signal,
    redirect: 'error',
    headers: { 'User-Agent': 'PrismReel (https://github.com/liangy0323/prismreel)' },
  });
  if (response.status === 404) return null;
  if (!response.ok || !response.body) throw new Error('歌词检索失败');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > 4194304) {
      await reader.cancel();
      throw new Error('歌词响应过大');
    }
    chunks.push(part.value);
  }
  const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  return (Array.isArray(data) ? data : [data]) as LrclibCandidate[];
};

/**
 * 仅查询固定公开端点，不上传音频、文件路径或凭据。按歌名、歌手与时长误差排除错版。
 */
export async function lookupLyrics(
  title: string,
  artist: string,
  duration?: number,
  album?: string,
  request = fetch
): Promise<string> {
  if (
    !title ||
    !duration ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    [title, artist, album ?? ''].some((x) => x.length > 512 || /[\\/]/.test(x))
  )
    return '';

  const cleanTitle = stripTitleDecorators(title) || title.trim();
  const cleanArtist = artist.trim();
  const signal = AbortSignal.timeout(6500);
  const queries: { endpoint: 'get' | 'search'; params: URLSearchParams }[] = [];

  if (cleanArtist && album) {
    const getParams = new URLSearchParams({
      track_name: title.trim(),
      artist_name: cleanArtist,
      duration: String(Math.round(duration)),
      album_name: album,
    });
    queries.push({ endpoint: 'get', params: getParams });
  }

  const structured = new URLSearchParams({ track_name: cleanTitle });
  if (cleanArtist) structured.set('artist_name', cleanArtist);
  queries.push({ endpoint: 'search', params: structured });

  // 精确字段未命中时退回关键词模糊检索，兼容中文歌手名在海外曲库使用英文名的情况。
  if (cleanArtist) {
    queries.push({ endpoint: 'search', params: new URLSearchParams({ q: `${cleanArtist} ${cleanTitle}` }) });
    if (hasNonAscii(cleanArtist)) {
      queries.push({ endpoint: 'search', params: new URLSearchParams({ q: cleanTitle }) });
    }
  }

  for (const { endpoint, params } of queries) {
    const items = await readLrclibJson('https://lrclib.net/api/' + endpoint + '?' + params, signal, request);
    if (!items) continue;
    const matched = pickBestLyrics(items, cleanTitle, cleanArtist, duration);
    if (matched) return matched;
  }
  return '';
}
