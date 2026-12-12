import type { TrackTags } from '@/types';
import { parseFile } from 'music-metadata';
import { parse } from 'node:path';

/**
 * 只读受控音轨。标签缺失时识别“歌手 - 曲名”文件名。
 */
export async function readTrackTags(path: string, fileName: string): Promise<TrackTags> {
  const metadata = await parseFile(path, { skipCovers: true }).catch(() => undefined);
  const tags = metadata?.common;
  const stem = parse(fileName).name;
  const pieces = /^(.+?)\s+-\s+(.+)$/.exec(stem);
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
    trackTitle: (tags?.title?.trim() || pieces?.[2] || stem).slice(0, 512),
    artist: (tags?.artist?.trim() || pieces?.[1] || '').slice(0, 512),
    album: tags?.album?.trim(),
    duration: metadata?.format.duration,
    lyrics: text.length <= 2097152 ? text : '',
  };
}
const norm = (value: unknown) =>
  typeof value === 'string' ? value.normalize('NFKC').toLowerCase().replace(/\s+/g, '') : '';

/**
 * 仅查询固定公开端点，不上传音频、文件路径或凭据。按时长和歌手排除同名版本。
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
  const params = new URLSearchParams({ track_name: title });
  if (artist) params.set('artist_name', artist);
  const signal = AbortSignal.timeout(6500);
  for (const endpoint of artist && album ? ['get', 'search'] : ['search']) {
    const query = new URLSearchParams(params);
    if (endpoint === 'get') {
      query.set('duration', String(Math.round(duration)));
      query.set('album_name', album!);
    }
    const response = await request('https://lrclib.net/api/' + endpoint + '?' + query, {
      signal,
      redirect: 'error',
      headers: { 'User-Agent': 'PrismReel (https://github.com/liangy0323/prismreel)' },
    });
    if (response.status === 404) continue;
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
    const matches = (Array.isArray(data) ? data : [data]).filter(
      (item) =>
        item &&
        norm(item.trackName) === norm(title) &&
        (!artist || norm(item.artistName) === norm(artist)) &&
        Number.isFinite(item.duration) &&
        Math.abs(item.duration - duration) <= 2 &&
        typeof item.syncedLyrics === 'string' &&
        /\[\d+:\d/.test(item.syncedLyrics)
    );
    if (matches.length && (artist || matches.length === 1))
      return String(
        matches.sort((p, q) => Math.abs(p.duration - duration) - Math.abs(q.duration - duration))[0].syncedLyrics
      );
  }
  return '';
}
