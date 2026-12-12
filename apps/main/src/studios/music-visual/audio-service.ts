import { randomUUID } from 'node:crypto';
import { basename, extname, join, dirname, isAbsolute } from 'node:path';
import { mkdir, readFile, stat, rename, rm, writeFile } from 'node:fs/promises';
import type { ImportMusicAudioInput, MusicAudioAssetRef } from '@prismreel/shared';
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
export const importAudioAsset = async (input: ImportMusicAudioInput) => {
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
      const sibling = join(dirname(source), basename(source, extname(source)) + '.lrc');
      try {
        await writeFile(join(temp, 'track.lrc'), await readLimited(sibling, 2 * 1024 * 1024));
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
export const locateAudio = async (input: MusicAudioAssetRef) => {
  const dir = audioDirectory(input);
  const { fileName } = JSON.parse(await readFile(join(dir, 'info.json'), 'utf8')) as { fileName: string };
  const ext = extname(fileName).toLowerCase();
  if (!allowed.has(ext)) throw new Error('音频描述损坏。');
  return { fileName: basename(fileName), path: join(dir, 'track' + ext) };
};

export const readLocalAudioFile = async (input: MusicAudioAssetRef) => {
  const audio = await locateAudio(input);
  return { fileName: audio.fileName, data: await readLimited(audio.path, audioLimit) };
};

export const resolveMusicLyrics = async (input: MusicAudioAssetRef): Promise<string | null> => {
  try {
    const data = await readLimited(join(audioDirectory(input), 'track.lrc'), 2 * 1024 * 1024);
    if (data[0] === 0xff && data[1] === 0xfe) return data.subarray(2).toString('utf16le');
    const text = data.toString('utf8');
    return text.includes('�') ? new TextDecoder('gb18030').decode(data) : text;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
};
