/**
 * 内嵌二进制封面提取结果
 */
export interface ExtractedEmbeddedCover {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  bytes: Uint8Array;
}

/**
 * 单个本地或在线封面图片允许读取/下载的最大体积上限（8 MB，严格遵守安全红线）
 */
export const MAX_COVER_BYTES = 8 * 1024 * 1024;

/**
 * 通过文件魔数严格嗅探位图真实 MIME 类型（仅允许 JPEG / PNG / WebP，拒绝 SVG/HTML 等非位图载荷）
 *
 * @param bytes 原始图像字节切片
 */
export const detectImageMime = (bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null => {
  if (bytes.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
};

/**
 * 将通过魔数校验的图片字节转换为安全位图 Data URL
 */
export const encodeCoverBytesToDataUrl = (
  bytes: Uint8Array,
  mime: 'image/jpeg' | 'image/png' | 'image/webp'
): string => {
  const base64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  return `data:${mime};base64,${base64}`;
};
