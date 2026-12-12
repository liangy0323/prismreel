import {
  ALLOWED_PROJECT_IMAGE_EXTENSIONS,
  MAX_IMPORT_IMAGE_BYTES,
  SAFE_ID_PATTERN,
  assertSafeIdentifier,
  assertInsideDirectory,
  mimeToExtension,
  sanitizeDisplayFileName,
  validateLocalImageSourcePath,
  sanitizeAssetAttribution,
  readOwnerManifest,
  writeOwnerManifestAtomic,
} from './asset-manifest';

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type {
  ImportMusicImageAssetInput,
  LocalImageBinaryPayload,
  MusicAssetAttribution,
  MusicProjectImageAssetSummary,
  ReadMusicImageAssetInput,
} from '@prismreel/shared';
import { detectImageMime } from './cover-format';
import type {
  CopyImageAssetInput,
  ProjectImageAssetStoreDeps,
  StoredAssetManifestEntry,
  SupportedImageMime,
  ProjectImageAssetStore,
} from '@/types';

/**
 * 创建项目与模板受控本地图片资产存储管理器（纯 Node 实现，支持隔离单元测试）
 *
 * 并发与一致性保障：
 * 1. 按归属方（项目或模板 ID）维度的异步串行锁保护清单读-合-写与删除，并发多图导入零条目丢失；
 * 2. 清单写入采用同目录临时文件原子替换；任一落盘或清单更新失败时自动回滚清理新写入文件，已有资产不受影响；
 * 3. 支持跨归属方受控资产复制，确保模板与衍生项目各自拥有独立可持久读取的图片副本。
 */
export const createProjectImageAssetStore = (deps: ProjectImageAssetStoreDeps): ProjectImageAssetStore => {
  const writeManifestImpl = deps.writeManifest ?? writeOwnerManifestAtomic;
  const ownerLocks = new Map<string, Promise<void>>();

  /**
   * 按归属方 ID 串行化清单与目录变更操作，彻底消除并发读写覆盖竞态
   */
  const withOwnerLock = async <T>(ownerId: string, task: () => Promise<T>): Promise<T> => {
    const previous = ownerLocks.get(ownerId) ?? Promise.resolve();
    let releaseCurrent!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => current);
    ownerLocks.set(ownerId, tail);

    await previous.catch(() => undefined);
    try {
      return await task();
    } finally {
      releaseCurrent();
      if (ownerLocks.get(ownerId) === tail) {
        ownerLocks.delete(ownerId);
      }
    }
  };

  const resolveOwnerDir = (ownerId: string): string => {
    const rootDir = deps.getAssetsRootDir();
    return assertInsideDirectory(join(rootDir, ownerId), rootDir);
  };

  /**
   * 在归属锁内将规范化后的图片字节写入磁盘并原子追加清单条目；清单写入失败时清理孤立图片文件
   */
  const persistNormalizedAssetLocked = async (
    ownerId: string,
    payload: {
      bytes: Uint8Array;
      mimeType: SupportedImageMime;
      width: number;
      height: number;
      fileName: string;
      attribution?: MusicAssetAttribution;
    }
  ): Promise<MusicProjectImageAssetSummary> => {
    const ownerDir = resolveOwnerDir(ownerId);
    await mkdir(ownerDir, { recursive: true });

    const assetId = `img-${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const ext = mimeToExtension(payload.mimeType);
    const diskFileName = `${assetId}${ext}`;
    const diskPath = assertInsideDirectory(join(ownerDir, diskFileName), ownerDir);

    await writeFile(diskPath, payload.bytes);

    const safeAttribution = sanitizeAssetAttribution(payload.attribution);
    const entry: StoredAssetManifestEntry = {
      assetId,
      fileName: sanitizeDisplayFileName(payload.fileName, ext),
      mimeType: payload.mimeType,
      width: Math.round(payload.width),
      height: Math.round(payload.height),
      byteLength: payload.bytes.byteLength,
      ...(safeAttribution ? { attribution: safeAttribution } : {}),
      diskFileName,
      importedAt: Date.now(),
    };

    try {
      const existing = await readOwnerManifest(ownerDir);
      const nextManifest = [...existing.filter((item) => item.assetId !== assetId), entry];
      await writeManifestImpl(ownerDir, nextManifest);
    } catch (error) {
      await rm(diskPath, { force: true }).catch(() => undefined);
      throw new Error('保存图片资产清单失败，已回滚本次导入且保留原有素材。', { cause: error });
    }

    return {
      assetId: entry.assetId,
      fileName: entry.fileName,
      mimeType: entry.mimeType,
      width: entry.width,
      height: entry.height,
      byteLength: entry.byteLength,
      ...(entry.attribution ? { attribution: { ...entry.attribution } } : {}),
    };
  };

  /**
   * 校验并导入一张本地图片到指定项目的受控资产目录
   */
  const importImageAsset = async (rawInput: unknown): Promise<MusicProjectImageAssetSummary> => {
    if (!rawInput || typeof rawInput !== 'object') {
      throw new Error('图片导入参数格式无效。');
    }

    const input = rawInput as Partial<ImportMusicImageAssetInput>;
    const projectId = assertSafeIdentifier(input.projectId, '项目 ID');

    let rawBytes: Uint8Array;
    let displayFileName: string;

    if (typeof input.sourcePath === 'string' && input.sourcePath.trim()) {
      const safePath = validateLocalImageSourcePath(input.sourcePath);
      displayFileName = sanitizeDisplayFileName(input.fileName || basename(safePath), extname(safePath) || '.png');

      let fileInfo;
      try {
        fileInfo = await stat(safePath);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === 'ENOENT') {
          throw new Error('指定的图片文件不存在，请检查路径或重新选择图片。', { cause: error });
        }
        if (code === 'EACCES' || code === 'EPERM') {
          throw new Error('无权读取指定图片文件，请检查文件权限或重新选择图片。', { cause: error });
        }
        throw new Error('无法访问指定的图片文件，请重新选择图片。', { cause: error });
      }

      if (!fileInfo.isFile()) {
        throw new Error('指定路径不是有效的图片文件，请重新选择图片。');
      }
      if (fileInfo.size <= 0) {
        throw new Error('指定的图片文件为空，请更换为有效的图片文件。');
      }
      if (fileInfo.size > MAX_IMPORT_IMAGE_BYTES) {
        throw new Error('图片体积超过 50 MB 上限，请压缩后再导入。');
      }

      try {
        const buf = await readFile(safePath);
        rawBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === 'EACCES' || code === 'EPERM') {
          throw new Error('无权读取指定图片文件，请检查文件权限或重新选择图片。', { cause: error });
        }
        throw new Error('读取图片文件失败，请重新选择图片。', { cause: error });
      }
    } else if (input.bytes instanceof Uint8Array && input.bytes.byteLength > 0) {
      if (input.bytes.byteLength > MAX_IMPORT_IMAGE_BYTES) {
        throw new Error('图片体积超过 50 MB 上限，请压缩后再导入。');
      }
      if (!ALLOWED_PROJECT_IMAGE_EXTENSIONS.has(extname(input.fileName ?? '').toLowerCase())) {
        throw new Error('仅支持 PNG、JPEG 和 WebP 文件扩展名。');
      }
      rawBytes = input.bytes;
      displayFileName = sanitizeDisplayFileName(input.fileName, '.png');
    } else {
      throw new Error('缺少可导入的图片文件，请通过选文件或拖入重新添加。');
    }

    const detectedMime = detectImageMime(rawBytes);
    if (!detectedMime) {
      throw new Error('文件内容不是有效的 PNG、JPG 或 WebP 位图，已拒绝导入。');
    }

    const normalized = await deps.decodeAndNormalizeImage(rawBytes, detectedMime);
    if (!normalized.bytes || normalized.bytes.byteLength === 0 || normalized.width <= 0 || normalized.height <= 0) {
      throw new Error('图片解码失败，文件可能已损坏，请更换其他图片。');
    }

    const attribution = sanitizeAssetAttribution(input.attribution);
    return withOwnerLock(projectId, () =>
      persistNormalizedAssetLocked(projectId, {
        bytes: normalized.bytes,
        mimeType: normalized.mimeType,
        width: normalized.width,
        height: normalized.height,
        fileName: displayFileName,
        ...(attribution ? { attribution } : {}),
      })
    );
  };

  /**
   * 按受控归属 ID 与资产 ID 读取已落盘图片二进制数据
   */
  const readImageAsset = async (rawInput: unknown): Promise<LocalImageBinaryPayload> => {
    if (!rawInput || typeof rawInput !== 'object') {
      throw new Error('读取图片资产参数无效。');
    }

    const input = rawInput as Partial<ReadMusicImageAssetInput>;
    const ownerId = assertSafeIdentifier(input.projectId, '项目 ID');
    const assetId = assertSafeIdentifier(input.assetId, '图片资产 ID');
    const ownerDir = resolveOwnerDir(ownerId);
    const manifest = await readOwnerManifest(ownerDir);
    const entry = manifest.find((item) => item.assetId === assetId);
    if (!entry) {
      throw new Error('该项目下未找到对应的背景图片素材，可能已被清理。');
    }

    const diskPath = assertInsideDirectory(join(ownerDir, entry.diskFileName), ownerDir);
    let buf: Buffer;
    try {
      buf = await readFile(diskPath);
    } catch (error) {
      throw new Error('背景图片素材文件已丢失或无法读取，请重新导入图片。', { cause: error });
    }

    return {
      assetId: entry.assetId,
      fileName: entry.fileName,
      mimeType: entry.mimeType,
      width: entry.width,
      height: entry.height,
      byteLength: buf.byteLength,
      ...(entry.attribution ? { attribution: { ...entry.attribution } } : {}),
      data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
    };
  };

  /**
   * 将指定归属方下的单个受控图片资产独立复制到另一个归属方（如项目 → 模板，或模板 → 新项目），返回新资产摘要
   */
  const copyImageAsset = async (rawInput: CopyImageAssetInput): Promise<MusicProjectImageAssetSummary> => {
    const fromOwnerId = assertSafeIdentifier(rawInput.fromOwnerId, '来源资产归属 ID');
    const assetId = assertSafeIdentifier(rawInput.assetId, '图片资产 ID');
    const toOwnerId = assertSafeIdentifier(rawInput.toOwnerId, '目标资产归属 ID');

    const source = await readImageAsset({ projectId: fromOwnerId, assetId });
    return withOwnerLock(toOwnerId, () =>
      persistNormalizedAssetLocked(toOwnerId, {
        bytes: source.data,
        mimeType: source.mimeType,
        width: source.width,
        height: source.height,
        fileName: source.fileName,
        ...(source.attribution ? { attribution: { ...source.attribution } } : {}),
      })
    );
  };

  /**
   * 列出指定归属方当前磁盘可用图片资产清单
   */
  const listImageAssets = async (rawOwnerId: unknown): Promise<MusicProjectImageAssetSummary[]> => {
    const ownerId = assertSafeIdentifier(rawOwnerId, '项目 ID');
    const ownerDir = resolveOwnerDir(ownerId);
    const manifest = await readOwnerManifest(ownerDir);
    if (manifest.length === 0) {
      return [];
    }

    const valid: MusicProjectImageAssetSummary[] = [];
    for (const entry of manifest) {
      try {
        const diskPath = assertInsideDirectory(join(ownerDir, entry.diskFileName), ownerDir);
        const info = await stat(diskPath);
        if (info.isFile() && info.size > 0) {
          valid.push({
            assetId: entry.assetId,
            fileName: entry.fileName,
            mimeType: entry.mimeType,
            width: entry.width,
            height: entry.height,
            byteLength: info.size,
            ...(entry.attribution ? { attribution: { ...entry.attribution } } : {}),
          });
        }
      } catch {
        // 忽略磁盘上已缺失的陈旧条目。
      }
    }
    return valid;
  };

  /**
   * 清理指定归属方的受控图片资产目录（删除项目或模板时调用）
   */
  const cleanupProjectAssets = async (rawOwnerId: unknown): Promise<void> => {
    if (typeof rawOwnerId !== 'string' || !SAFE_ID_PATTERN.test(rawOwnerId.trim())) {
      return;
    }
    const ownerId = rawOwnerId.trim();
    await withOwnerLock(ownerId, async () => {
      const ownerDir = resolveOwnerDir(ownerId);
      await rm(ownerDir, { recursive: true, force: true });
    });
  };

  return {
    importImageAsset,
    readImageAsset,
    copyImageAsset,
    listImageAssets,
    cleanupProjectAssets,
  };
};
