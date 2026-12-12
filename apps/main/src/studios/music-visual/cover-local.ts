import { MAX_COVER_BYTES, detectImageMime, encodeCoverBytesToDataUrl } from './cover-format';
import { extractEmbeddedCoverFromBuffer } from './cover-embedded';
import { open, readFile, stat, type FileHandle } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, normalize } from 'node:path';
import type { MusicCoverCandidate } from '@prismreel/shared';

/**
 * 允许提取内嵌封面的本地音频后缀白名单
 */
export const ALLOWED_AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg']);

/**
 * 允许读取的同目录封面图片后缀清单（按优先级排序）
 */
export const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;

/**
 * 解析 MP3 / FLAC / M4A 内嵌封面时的最大头部预读字节数（8 MB，覆盖高分辨率无损内嵌封面）
 */
export const MAX_EMBEDDED_COVER_SCAN_BYTES = 8 * 1024 * 1024;

/**
 * 校验本地音频绝对路径合法性（严防任意路径穿越）
 */
export const validateLocalAudioPath = (rawPath: unknown): string | null => {
  if (typeof rawPath !== 'string') {
    return null;
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0') || !isAbsolute(trimmed)) {
    return null;
  }
  const normalized = normalize(trimmed);
  if (!ALLOWED_AUDIO_EXTENSIONS.has(extname(normalized).toLowerCase())) {
    return null;
  }
  return normalized;
};

/**
 * 沿 ISO BMFF 顶层盒长度寻址，仅从磁盘读取包含封面元数据的 moov，不载入 mdat 音轨。
 */
const locateMovieMetadata = async (
  handle: FileHandle,
  size: number
): Promise<{ start: number; length: number } | null> => {
  const header = Buffer.alloc(16);
  let position = 0;
  while (position + 8 <= size) {
    const { bytesRead } = await handle.read(header, 0, 16, position);
    if (bytesRead < 8) return null;
    const length32 = header.readUInt32BE(0);
    if (length32 === 1 && bytesRead < 16) return null;
    const length = length32 === 0 ? size - position : length32 === 1 ? Number(header.readBigUInt64BE(8)) : length32;
    if (!Number.isSafeInteger(length) || length < (length32 === 1 ? 16 : 8) || length > size - position) return null;
    if (header.toString('ascii', 4, 8) === 'moov')
      return length <= MAX_EMBEDDED_COVER_SCAN_BYTES ? { start: position, length } : null;
    position += length;
  }
  return null;
};

/**
 * 预读音频文件头并提取内嵌封面（最多预读 8MB，避免完整读取超大无损文件）
 */
export const tryReadEmbeddedCoverFromFile = async (audioPath: string): Promise<MusicCoverCandidate | null> => {
  const handle = await open(audioPath, 'r');
  try {
    const fileStat = await handle.stat();
    const ext = extname(audioPath).toLowerCase();
    const section =
      ext === '.m4a'
        ? await locateMovieMetadata(handle, fileStat.size)
        : { start: 0, length: Math.min(fileStat.size, MAX_EMBEDDED_COVER_SCAN_BYTES) };
    if (!section) return null;
    const readSize = section.length;
    if (readSize <= 16) {
      return null;
    }
    const buffer = Buffer.allocUnsafe(readSize);
    const { bytesRead } = await handle.read(buffer, 0, readSize, section.start);
    const extracted = extractEmbeddedCoverFromBuffer(buffer.subarray(0, bytesRead), ext);
    if (!extracted || extracted.bytes.byteLength > MAX_COVER_BYTES) {
      return null;
    }
    return {
      id: `embedded-${basename(audioPath)}`,
      source: 'embedded',
      dataUrl: encodeCoverBytesToDataUrl(extracted.bytes, extracted.mime),
      title: '音频内嵌封面',
    };
  } catch {
    return null;
  } finally {
    await handle.close();
  }
};

/**
 * 扫描音频文件同目录下的同名图片或常见封面文件（`<track>.*` / `cover.*` / `folder.*` / `front.*`）
 */
export const tryReadSiblingCover = async (audioPath: string): Promise<MusicCoverCandidate | null> => {
  const dir = dirname(audioPath);
  const stem = basename(audioPath, extname(audioPath));
  const stemNames = [stem, 'cover', 'Cover', 'folder', 'Folder', 'front'];

  for (const name of stemNames) {
    for (const ext of ALLOWED_IMAGE_EXTENSIONS) {
      const candidatePath = join(dir, `${name}${ext}`);
      try {
        const info = await stat(candidatePath);
        if (!info.isFile() || info.size < 16 || info.size > MAX_COVER_BYTES) {
          continue;
        }
        const rawBuffer = await readFile(candidatePath);
        const bytes = new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
        const mime = detectImageMime(bytes);
        if (!mime) {
          continue;
        }
        return {
          id: `sibling-${basename(candidatePath)}`,
          source: 'sibling',
          dataUrl: encodeCoverBytesToDataUrl(bytes, mime),
          title: `同目录封面 · ${basename(candidatePath)}`,
        };
      } catch {
        // 文件不存在属于正常情况，继续扫描下一个候选名。
      }
    }
  }

  return null;
};
