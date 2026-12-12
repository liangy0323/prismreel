import type { LocalAudioLocation, LocalAudioFile } from '@/types';
import { randomUUID } from 'node:crypto';
import { basename, extname, join, dirname, isAbsolute } from 'node:path';
import { decodeLrcBytes, type MusicLyricQuery, type MusicLyricResult } from '@prismreel/shared';
import { readTrackTags, lookupLyrics } from './lyrics';
import { readdir, mkdir, readFile, stat, rename, rm, writeFile } from 'node:fs/promises';
import type { MusicAssetsAPI, ImportMusicAudioInput, MusicAudioAssetRef } from '@prismreel/shared';
import { ownerDirectory } from './asset-service';
import { tryReadSiblingCover } from './cover-local';

const allowed = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.wav']);
const audioLimit = 150 * 1024 * 1024;

const audioDirectory = (input: MusicAudioAssetRef): string => {
  if (!/^audio-[a-f0-9-]{36}$/.test(input.audioId)) throw new Error('音频编号无效。');
  return join(ownerDirectory(input.projectId), input.audioId);
};

/**
 * 限制磁盘读取得到的字节数并验证文件类型。
 */
const readLimited = async (file: string, limit: number): Promise<Buffer> => {
  const info = await stat(file);
  if (!info.isFile() || info.size < 1 || info.size > limit) throw new Error('音频或伴随文件大小无效。');
  const data = await readFile(file);
  if (data.length > limit) throw new Error('文件大小超过上限。');
  return data;
};

/**
 * 导入音轨与同目录素材，完整就绪后一次发布。重开工程无需原文件。
 */
export const importAudioAsset = async (
  input: ImportMusicAudioInput
): ReturnType<MusicAssetsAPI['importAudioAsset']> => {
  const fileName = basename(input.fileName);
  const ext = extname(fileName).toLowerCase();
  if (!fileName || !allowed.has(ext)) throw new Error('音频格式不受支持。');
  const source = input.sourcePath;
  if (source && (!isAbsolute(source) || !allowed.has(extname(source).toLowerCase()))) throw new Error('音频路径无效。');
  const bytes = source ? await readLimited(source, audioLimit) : input.bytes;
  if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > audioLimit)
    throw new Error('音频超过体积上限或为空。');
  const audioId = 'audio-' + randomUUID();
  const dir = audioDirectory({ projectId: input.projectId, audioId });
  const temp = dir + '.part';
  await mkdir(temp, { recursive: true });
  try {
    await writeFile(join(temp, 'track' + ext), bytes);
    await writeFile(join(temp, 'info.json'), JSON.stringify({ fileName }));
    if (source) {
      try {
        const expected = basename(source, extname(source)) + '.lrc';
        const entries = await readdir(dirname(source), { withFileTypes: true });
        const siblingName = entries.find(
          (entry) => entry.isFile() && entry.name.normalize().toLowerCase() === expected.normalize().toLowerCase()
        );
        if (siblingName)
          await writeFile(
            join(temp, 'track.lrc'),
            await readLimited(join(dirname(source), siblingName.name), 2 * 1024 * 1024)
          );
      } catch {
        // 不可读或过大的伴随歌词不妨碍保存原始音轨。
      }
      const cover = await tryReadSiblingCover(source);
      if (cover) {
        const match = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(cover.dataUrl);
        if (match) await writeFile(join(temp, 'cover.' + match[1]), Buffer.from(match[2]!, 'base64'));
      }
    }
    await rename(temp, dir);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  return { audioId, fileName };
};

/**
 * 使用归属和编号找到受控音轨，不向页面传输绝对路径。
 */
export const locateAudio = async (input: MusicAudioAssetRef): Promise<LocalAudioLocation> => {
  const dir = audioDirectory(input);
  const { fileName } = JSON.parse(await readFile(join(dir, 'info.json'), 'utf8')) as { fileName: string };
  const ext = extname(fileName).toLowerCase();
  if (!allowed.has(ext)) throw new Error('音频描述损坏。');
  return { fileName: basename(fileName), path: join(dir, 'track' + ext) };
};

/**
 * 根据工程和音轨标识限量读取音频，返回文件名与字节内容。
 */
export const readLocalAudioFile = async (input: MusicAudioAssetRef): Promise<LocalAudioFile> => {
  const audio = await locateAudio(input);
  return { fileName: audio.fileName, data: await readLimited(audio.path, audioLimit) };
};

/**
 * 依次尝试内嵌歌词、同名歌词文件和用户允许的在线检索。
 */
export const resolveMusicLyrics = async (input: MusicLyricQuery): Promise<MusicLyricResult> => {
  const track = await locateAudio(input);
  const tags = await readTrackTags(track.path, track.fileName);
  const trackTitle = (typeof input.trackTitle === 'string' ? input.trackTitle.trim() : '') || tags.trackTitle;
  const artist = (typeof input.artist === 'string' ? input.artist.trim() : '') || tags.artist;
  const result = (source: MusicLyricResult['source'], text: string, message: string) => ({
    trackTitle,
    artist,
    source,
    text,
    message,
  });
  if (tags.lyrics) return result('embedded', tags.lyrics, '已读取音频内嵌歌词');
  try {
    const text = decodeLrcBytes(await readLimited(join(audioDirectory(input), 'track.lrc'), 2097152));
    if (text.trim()) return result('sibling', text, '已读取同名歌词');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (input.allowOnline === true) {
    try {
      const found = await lookupLyrics(trackTitle, artist, input.durationSec ?? tags.duration, tags.album);
      if (found) return result('lrclib', found, '已从 LRCLIB 匹配同步歌词');
    } catch {
      return result('none', '', 'LRCLIB 暂时不可用，请稍后再试或导入本地歌词。');
    }
  }
  return result('none', '', '未找到匹配歌词，请核对歌名和歌手，或导入 .lrc。');
};
