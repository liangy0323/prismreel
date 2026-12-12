import type { ComposerAttachment, MusicLyricLine } from '@/types';

/**
 * 解析 LRC 时间戳、重复歌词与全局偏移。元数据和无时间戳的行跳过。
 */
export const parseLrc = (text: string): MusicLyricLine[] => {
  const offsetSec = Number(/^\s*\[offset:\s*([+-]?\d+)\]\s*$/im.exec(text)?.[1] ?? 0) / 1000;
  const lyrics: MusicLyricLine[] = [];
  for (const row of text.split(/\r?\n/)) {
    const timestamp = /\[(\d+):([0-5]\d)(?:[.:](\d{1,3}))?\]/g;
    const prefix = row.trim().match(/^(?:\[\d+:[0-5]\d(?:[.:]\d{1,3})?\])+/)?.[0];
    if (!prefix) continue;
    const line = row.trim().slice(prefix.length).trim();
    for (const [, minutes, seconds, fraction] of prefix.matchAll(timestamp)) {
      const timeSec = Number(minutes) * 60 + Number(seconds) + Number('0.' + (fraction ?? '0'));
      lyrics.push({ timeSec: Math.max(0, Math.round((timeSec - offsetSec) * 1000) / 1000), text: line });
    }
  }
  const grouped: MusicLyricLine[] = [];
  for (const line of lyrics.sort((left, right) => left.timeSec - right.timeSec)) {
    const previous = grouped.at(-1);
    if (previous && previous.timeSec === line.timeSec) {
      if (!previous.text) previous.text = line.text;
      else if (line.text && previous.text !== line.text && previous.translation !== line.text) {
        previous.translation = previous.translation ? previous.translation + ' / ' + line.text : line.text;
      }
    } else grouped.push(line);
  }
  return grouped;
};

/**
 * 查找当前播放位置对应的歌词。歌曲前奏可能尚无字幕。
 */
export const findLyricIndex = (lines: readonly MusicLyricLine[], timeSec: number): number => {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index]!.timeSec <= timeSec) return index;
  }
  return -1;
};

/**
 * 优先关联同名 LRC。单独显式选中的一份歌词也可关联当前音轨。
 */
export const findCompanionLrc = (attachments: readonly ComposerAttachment[], audioName: string): File | undefined => {
  const files = attachments.flatMap(({ file }) => (file && /\.lrc$/i.test(file.name) ? [file] : []));
  const stem = audioName
    .replace(/\.[^/.]+$/, '')
    .normalize()
    .toLowerCase();
  return (
    files.find((file) => file.name.slice(0, -4).normalize().toLowerCase() === stem) ??
    (files.length === 1 ? files[0] : undefined)
  );
};
