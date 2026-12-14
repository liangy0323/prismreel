import { withOwnerAssets } from './asset-owner-queue';
import { createProjectImageAssetStore } from './asset-store';
import { join } from 'node:path';
import { cp, lstat, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { app, nativeImage } from 'electron';

import {
  assertSafeIdentifier,
  buildTemplateAssetOwnerId,
  MAX_NORMALIZED_IMAGE_EDGE,
  normalizedDimensions,
  parseWebpDimensions,
} from './asset-manifest';
import type { NormalizedImageOutput } from '@/types';

/**
 * 未超分辨上限时可直接无损原样保留的最大原始字节数（8 MiB）
 */
const DIRECT_KEEP_MAX_BYTES = 8 * 1024 * 1024;

/**
 * 缩放后 PNG 体积超过该阈值时转存高质量 JPEG，兼顾清晰度与磁盘/加载效率
 */
const NORMALIZED_PNG_FALLBACK_JPEG_BYTES = 10 * 1024 * 1024;

/**
 * 判断原始图片是否可直接无损原样入库（边长与体积均未超上限）
 */
const canKeepOriginalImage = (width: number, height: number, byteLength: number): boolean =>
  Math.max(width, height) <= MAX_NORMALIZED_IMAGE_EDGE && byteLength <= DIRECT_KEEP_MAX_BYTES;

/**
 * 将 nativeImage 编码为高质量 JPEG 输出对象
 */
const encodeJpegOutput = (
  image: Electron.NativeImage,
  size: { width: number; height: number }
): NormalizedImageOutput => {
  const jpegBuf = image.toJPEG(92);
  return {
    bytes: new Uint8Array(jpegBuf.buffer, jpegBuf.byteOffset, jpegBuf.byteLength),
    mimeType: 'image/jpeg',
    width: size.width,
    height: size.height,
  };
};

/**
 * 使用 Electron 内置 nativeImage 解码校验位图真实像素，并在超分辨率上限（2560px）时等比缩放
 */
const decodeAndNormalizeWithNativeImage = (
  rawBytes: Uint8Array,
  detectedMime: 'image/png' | 'image/jpeg' | 'image/webp'
): NormalizedImageOutput => {
  const image = nativeImage.createFromBuffer(Buffer.from(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength));
  if (image.isEmpty()) {
    // Electron nativeImage 仅原生解码 PNG/JPEG；WebP 通过解析 RIFF 头部尺寸并原样无损保留。
    if (detectedMime === 'image/webp') {
      const webpSize = parseWebpDimensions(rawBytes);
      if (webpSize) {
        if (canKeepOriginalImage(webpSize.width, webpSize.height, rawBytes.byteLength)) {
          return {
            bytes: rawBytes,
            mimeType: 'image/webp',
            width: webpSize.width,
            height: webpSize.height,
          };
        }
        throw new Error('该 WebP 图片分辨率或体积超出上限，请缩小至 2560px 以内或转为 PNG/JPG 后重试。');
      }
    }
    throw new Error('图片解码失败，文件可能已损坏或不受支持，请更换有效的 PNG、JPG 或 WebP 图片。');
  }

  const size = image.getSize();
  if (size.width <= 0 || size.height <= 0) {
    throw new Error('无法识别图片有效尺寸，请更换有效的图片文件。');
  }

  if (canKeepOriginalImage(size.width, size.height, rawBytes.byteLength)) {
    return {
      bytes: rawBytes,
      mimeType: detectedMime,
      width: size.width,
      height: size.height,
    };
  }

  const dimensions = normalizedDimensions(size.width, size.height);
  const resized =
    Math.max(size.width, size.height) > MAX_NORMALIZED_IMAGE_EDGE
      ? image.resize({ ...dimensions, quality: 'best' })
      : image;
  const finalSize = resized.getSize();

  if (detectedMime === 'image/jpeg') {
    return encodeJpegOutput(resized, finalSize);
  }

  const pngBuf = resized.toPNG();
  if (pngBuf.byteLength > NORMALIZED_PNG_FALLBACK_JPEG_BYTES) {
    return encodeJpegOutput(resized, finalSize);
  }

  return {
    bytes: new Uint8Array(pngBuf.buffer, pngBuf.byteOffset, pngBuf.byteLength),
    mimeType: 'image/png',
    width: finalSize.width,
    height: finalSize.height,
  };
};

const assetStore = createProjectImageAssetStore({
  getAssetsRootDir: () => join(app.getPath('userData'), 'assets'),
  decodeAndNormalizeImage: decodeAndNormalizeWithNativeImage,
});

/**
 * 校验并将用户点选、拖入或显式确认的本地图片落盘为项目受控资产
 */
export const importProjectImageAsset = assetStore.importImageAsset;

/**
 * 按受控项目与资产 ID 读取项目图片资产二进制数据
 */
export const readProjectImageAsset = assetStore.readImageAsset;

/**
 * 跨项目/模板复制受控图片资产（保障模板与衍生项目拥有独立磁盘副本）
 */
export const copyProjectImageAsset = assetStore.copyImageAsset;

/**
 * 列出指定项目当前可用的图片资产摘要列表
 */
export const listProjectImageAssets = assetStore.listImageAssets;

/**
 * 清理指定项目或模板在本地资产目录中的全部图片文件
 */
export const cleanupProjectImageAssets = (id: string): Promise<void> =>
  withOwnerAssets(id, () => assetStore.cleanupProjectAssets(id));

export { buildTemplateAssetOwnerId };

/**
 * 从工程或模板归属编号获取本地受控目录，调用方只接收资源编号。
 */
export const ownerDirectory = (ownerId: string): string =>
  join(app.getPath('userData'), 'assets', assertSafeIdentifier(ownerId, '归属编号'));

/**
 * 复制归属方资产快照并原子发布，保留场景及历史版本中引用的资源编号。
 */
const copyDirectory = async (fromOwnerId: string, toOwnerId: string): Promise<void> => {
  const from = ownerDirectory(fromOwnerId);
  const to = ownerDirectory(toOwnerId);
  if (from === to) throw new Error('不能复制到当前归属目录。');
  try {
    await lstat(from);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw err;
  }
  const temp = ownerDirectory('copy-' + randomUUID());
  try {
    await cp(from, temp, {
      recursive: true,
      errorOnExist: true,
      force: false,
      filter: async (p) => !(await lstat(p)).isSymbolicLink(),
    });
    await rename(temp, to);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
};

/**
 * 在来源工程的素材操作队列中复制资产，避免与写入和清理并发。
 */
export const copyProjectAssets = (from: string, to: string): Promise<void> =>
  withOwnerAssets(from, () => copyDirectory(from, to));
