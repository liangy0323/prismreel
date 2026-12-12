import { detectImageMime } from './cover-format';
import type { ExtractedEmbeddedCover } from '@/types';

/**
 * 读取 ID3v2 synchsafe 28 位整数
 */
export const readSynchsafeInt = (buf: Uint8Array, offset: number): number =>
  ((buf[offset]! & 0x7f) << 21) |
  ((buf[offset + 1]! & 0x7f) << 14) |
  ((buf[offset + 2]! & 0x7f) << 7) |
  (buf[offset + 3]! & 0x7f);

/**
 * 读取大端无符号 32 位整数
 */
export const readUint32BE = (buf: Uint8Array, offset: number): number =>
  ((buf[offset]! << 24) | (buf[offset + 1]! << 16) | (buf[offset + 2]! << 8) | buf[offset + 3]!) >>> 0;

/**
 * 在 ID3 载荷中查找空终止符位置（适配单字节 ISO/UTF-8 与双字节 UTF-16）
 */
export const findId3Terminator = (bytes: Uint8Array, startOffset: number, encoding: number): number => {
  const isTwoByte = encoding === 1 || encoding === 2;
  if (!isTwoByte) {
    for (let i = startOffset; i < bytes.length; i += 1) {
      if (bytes[i] === 0) {
        return i;
      }
    }
    return bytes.length;
  }

  for (let i = startOffset; i + 1 < bytes.length; i += 2) {
    if (bytes[i] === 0 && bytes[i + 1] === 0) {
      return i;
    }
  }
  return bytes.length;
};

/**
 * 解析 MP3 内嵌 ID3v2.3 / ID3v2.4 `APIC` 专辑封面帧（优先选取 Front Cover 类型 0x03）
 */
const restoreId3Bytes = (source: Uint8Array) => {
  const bytes = new Uint8Array(source.length);
  let n = 0;
  for (let i = 0; i < source.length; i++) {
    bytes[n++] = source[i]!;
    if (source[i] === 255 && source[i + 1] === 0) i++;
  }
  return bytes.subarray(0, n);
};
/**
 * 从 ID3v2 标签提取内嵌封面，未找到可用图片时返回空值。
 */
export const extractId3v2Cover = (input: Uint8Array): ExtractedEmbeddedCover | null => {
  let buf = input;
  if (buf.length < 10 || buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) {
    return null;
  }
  const majorVersion = buf[3]!;
  if (majorVersion !== 2 && majorVersion !== 3 && majorVersion !== 4) {
    return null;
  }

  const flags = buf[5]!;
  const tagSize = readSynchsafeInt(buf, 6);
  let tagEnd = Math.min(buf.length, 10 + tagSize);
  if (majorVersion < 4 && flags & 128) {
    buf = restoreId3Bytes(buf.subarray(0, tagEnd));
    tagEnd = buf.length;
  }
  const legacy = majorVersion === 2;
  const header = legacy ? 6 : 10;
  let cursor = 10;

  if ((flags & 0x40) !== 0 && cursor + 4 <= tagEnd) {
    const extSize = majorVersion === 4 ? readSynchsafeInt(buf, cursor) : readUint32BE(buf, cursor);
    cursor += majorVersion === 4 ? extSize : extSize + 4;
  }

  let fallbackCover: ExtractedEmbeddedCover | null = null;

  while (cursor + header <= tagEnd) {
    const frameId = String.fromCharCode(...buf.subarray(cursor, cursor + (legacy ? 3 : 4)));
    if (!/^[A-Z0-9]{3,4}$/.test(frameId)) break;
    const frameSize = legacy
      ? (buf[cursor + 3]! << 16) | (buf[cursor + 4]! << 8) | buf[cursor + 5]!
      : majorVersion === 4
        ? readSynchsafeInt(buf, cursor + 4)
        : readUint32BE(buf, cursor + 4);
    const unsync = majorVersion === 4 && ((flags & 128) !== 0 || (buf[cursor + 9]! & 2) !== 0);
    const indicator = majorVersion === 4 && (buf[cursor + 9]! & 1) !== 0;
    const dataStart = cursor + header;
    const dataEnd = Math.min(tagEnd, dataStart + frameSize);
    cursor = dataEnd;

    if (frameId !== (legacy ? 'PIC' : 'APIC') || dataEnd - dataStart < 16) {
      continue;
    }

    const raw = buf.subarray(dataStart + (indicator ? 4 : 0), dataEnd);
    const payload = unsync ? restoreId3Bytes(raw) : raw;
    const encoding = payload[0]!;
    const mimeEnd = findId3Terminator(payload, 1, 0);
    const pictureTypeOffset = legacy ? 4 : mimeEnd + 1;
    if (pictureTypeOffset + 1 >= payload.length) {
      continue;
    }

    const pictureType = payload[pictureTypeOffset]!;
    const descStart = pictureTypeOffset + 1;
    const descEnd = findId3Terminator(payload, descStart, encoding);
    const imgStart = descEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
    if (imgStart >= payload.length) {
      continue;
    }

    const imgBytes = payload.subarray(imgStart);
    const mime = detectImageMime(imgBytes);
    if (!mime) {
      continue;
    }

    const candidate: ExtractedEmbeddedCover = { mime, bytes: imgBytes };
    if (pictureType === 0x03) {
      return candidate;
    }
    if (!fallbackCover) {
      fallbackCover = candidate;
    }
  }

  return fallbackCover;
};

/**
 * 解析 FLAC 内嵌 `METADATA_BLOCK_PICTURE`（块类型 6）封面图片
 */
export const extractFlacCover = (buf: Uint8Array): ExtractedEmbeddedCover | null => {
  if (buf.length < 8 || buf[0] !== 0x66 || buf[1] !== 0x4c || buf[2] !== 0x61 || buf[3] !== 0x43) {
    return null;
  }

  let cursor = 4;
  let fallbackCover: ExtractedEmbeddedCover | null = null;

  while (cursor + 4 <= buf.length) {
    const header = buf[cursor]!;
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = (buf[cursor + 1]! << 16) | (buf[cursor + 2]! << 8) | buf[cursor + 3]!;
    const blockStart = cursor + 4;
    const blockEnd = Math.min(buf.length, blockStart + blockLen);
    cursor = blockEnd;

    if (blockType === 6 && blockEnd - blockStart >= 32) {
      const payload = buf.subarray(blockStart, blockEnd);
      const pictureType = readUint32BE(payload, 0);
      const mimeLen = readUint32BE(payload, 4);
      let pos = 8 + mimeLen;
      if (pos + 4 <= payload.length) {
        const descLen = readUint32BE(payload, pos);
        pos += 4 + descLen + 16;
        if (pos + 4 <= payload.length) {
          const dataLen = readUint32BE(payload, pos);
          pos += 4;
          if (dataLen > 12 && pos + dataLen <= payload.length) {
            const imgBytes = payload.subarray(pos, pos + dataLen);
            const mime = detectImageMime(imgBytes);
            if (mime) {
              const found: ExtractedEmbeddedCover = { mime, bytes: imgBytes };
              if (pictureType === 3) {
                return found;
              }
              if (!fallbackCover) {
                fallbackCover = found;
              }
            }
          }
        }
      }
    }

    if (isLast) {
      break;
    }
  }

  return fallbackCover;
};

/**
 * 递归遍历 MP4 / M4A ISO-BMFF 容器盒，提取 `moov → udta → meta → ilst → covr → data` 内嵌封面
 */
export const walkMp4BoxesForCovr = (
  buf: Uint8Array,
  start: number,
  end: number,
  depth = 0
): ExtractedEmbeddedCover | null => {
  if (depth > 8 || end - start < 8) {
    return null;
  }

  let cursor = start;
  while (cursor + 8 <= end) {
    let boxSize = readUint32BE(buf, cursor);
    const boxType = String.fromCharCode(buf[cursor + 4]!, buf[cursor + 5]!, buf[cursor + 6]!, buf[cursor + 7]!);
    let headerSize = 8;

    if (boxSize === 1 && cursor + 16 <= end) {
      const hi = readUint32BE(buf, cursor + 8);
      const lo = readUint32BE(buf, cursor + 12);
      boxSize = hi * 0x100000000 + lo;
      headerSize = 16;
    } else if (boxSize === 0) {
      boxSize = end - cursor;
    }

    if (boxSize < headerSize) {
      break;
    }

    const boxEnd = Math.min(end, cursor + boxSize);
    const bodyStart = cursor + headerSize;

    if (boxType === 'covr') {
      // covr 内嵌套一个或多个 data 盒（data 载荷前 8 字节为 type + locale，之后为图片原字节）
      let inner = bodyStart;
      while (inner + 16 <= boxEnd) {
        const innerSize = readUint32BE(buf, inner);
        const innerType = String.fromCharCode(buf[inner + 4]!, buf[inner + 5]!, buf[inner + 6]!, buf[inner + 7]!);
        if (innerSize < 16) {
          break;
        }
        const innerEnd = Math.min(boxEnd, inner + innerSize);
        if (innerType === 'data' && innerEnd > inner + 16) {
          const imgBytes = buf.subarray(inner + 16, innerEnd);
          const mime = detectImageMime(imgBytes);
          if (mime) {
            return { mime, bytes: imgBytes };
          }
        }
        inner = innerEnd;
      }
    } else if (boxType === 'moov' || boxType === 'udta' || boxType === 'ilst') {
      const found = walkMp4BoxesForCovr(buf, bodyStart, boxEnd, depth + 1);
      if (found) {
        return found;
      }
    } else if (boxType === 'meta' && bodyStart + 4 < boxEnd) {
      // meta 属于 FullBox，跳过 4 字节 version + flags 后继续遍历子盒
      const found = walkMp4BoxesForCovr(buf, bodyStart + 4, boxEnd, depth + 1);
      if (found) {
        return found;
      }
    }

    cursor = boxEnd;
  }

  return null;
};

/**
 * 从 MP3 / FLAC / M4A 音频二进制字节流中原生离线提取内嵌专辑封面
 *
 * @param buf 音频二进制切片
 * @param ext 音频后缀（如 `.mp3` / `.flac` / `.m4a`）
 */
export const extractEmbeddedCoverFromBuffer = (buf: Uint8Array, ext = ''): ExtractedEmbeddedCover | null => {
  const normalizedExt = ext.toLowerCase();
  if (normalizedExt === '.flac' || (buf.length >= 4 && buf[0] === 0x66 && buf[1] === 0x4c && buf[2] === 0x61)) {
    return extractFlacCover(buf);
  }
  if (normalizedExt === '.m4a' || (buf.length >= 8 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79)) {
    return walkMp4BoxesForCovr(buf, 0, buf.length);
  }
  const id3 = extractId3v2Cover(buf);
  if (id3) {
    return id3;
  }
  return walkMp4BoxesForCovr(buf, 0, buf.length);
};
