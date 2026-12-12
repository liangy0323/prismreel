import { normalizeAllowedCcLicense } from './cover-request';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, normalize, relative } from 'node:path';
import type { MusicAssetAttribution, MusicProjectImageAssetSummary } from '@prismreel/shared';

/**
 * 允许作为本地图片背景导入的文件扩展名白名单
 */
export const ALLOWED_PROJECT_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

/**
 * 允许导入的单个本地原始图片体积上限（50 MiB，足够覆盖 8K 高清 PNG 素材）
 */
export const MAX_IMPORT_IMAGE_BYTES = 50 * 1024 * 1024;

/**
 * 规范化落盘图片的最长边像素上限（兼顾 1080p/2K 清晰度与 WebGL2 显存开销）
 */
export const MAX_NORMALIZED_IMAGE_EDGE = 2560;

/**
 * 按最长边 2560px 等比缩放，短边至少保留一个像素。
 */
export const normalizedDimensions = (width: number, height: number) => {
  const scale = Math.min(1, MAX_NORMALIZED_IMAGE_EDGE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
};

export const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{4,120}$/;

export const MANIFEST_FILE_NAME = 'manifest.json';

export type SupportedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

/**
 * 落盘清单单条资产元数据
 */
export interface StoredAssetManifestEntry extends MusicProjectImageAssetSummary {
  diskFileName: string;
  importedAt: number;
}

/**
 * 图像解码与尺寸规范化钩子返回结构
 */
export interface NormalizedImageOutput {
  bytes: Uint8Array;
  mimeType: SupportedImageMime;
  width: number;
  height: number;
}

/**
 * 跨归属方复制受控图片资产入参（用于项目 ↔ 模板之间建立独立资产副本）
 */
export interface CopyImageAssetInput {
  fromOwnerId: string;
  assetId: string;
  toOwnerId: string;
}

/**
 * 项目图片资产存储服务外部依赖（便于单元测试隔离 Electron 运行时与故障注入）
 */
export interface ProjectImageAssetStoreDeps {
  /**
   * 返回存放全部项目与模板图片资产的根目录绝对路径（如 `userData/assets`）
   */
  getAssetsRootDir: () => string;

  /**
   * 解码校验真实像素并在超限时等比缩放图片
   */
  decodeAndNormalizeImage: (
    rawBytes: Uint8Array,
    detectedMime: SupportedImageMime
  ) => Promise<NormalizedImageOutput> | NormalizedImageOutput;

  /**
   * 可选清单写入钩子（供单元测试注入写入失败故障，默认执行临时文件原子替换）
   */
  writeManifest?: (ownerDir: string, entries: StoredAssetManifestEntry[]) => Promise<void>;
}

/**
 * 构造个人模板专属受控资产目录标识，彻底与源项目目录物理隔离
 *
 * @param templateId 模板 UUID
 */
export const buildTemplateAssetOwnerId = (templateId: string): string => {
  return `tpl-${templateId.trim()}`;
};

/**
 * 从自然语言输入中剥离本地磁盘文件路径文本（含引号包裹与中文/空格），避免截断路径污染项目标题
 *
 * @param raw 原始输入文本
 */
export const stripLocalPathsFromText = (raw: string): string => {
  if (!raw) {
    return '';
  }

  return (
    raw
      // 1. 引号包裹的 Windows 或 POSIX 绝对路径（允许包含空格与中文）
      .replace(/["'“”‘’](?:[a-zA-Z]:[\\/]|\/)[^"'“”‘’\r\n]+["'“”‘’]/g, ' ')
      // 2. 非引号包裹的 Windows 盘符路径（匹配至换行或空白）
      .replace(/(?:^|[\s,，；;])([a-zA-Z]:[\\/][^\s"'<>|?*]+)/g, ' ')
      // 3. 非引号包裹的 POSIX 常见目录路径（如 /Users/... /home/... /tmp/...）
      .replace(/(?:^|[\s,，；;])(\/(?:Users|home|tmp|var|mnt|Volumes|opt|srv)\/[^\s"'<>|?*]+)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
};

/**
 * 校验受控标识（projectId / templateOwnerId / assetId）格式合法性，彻底杜绝目录穿越字符
 */
export const assertSafeIdentifier = (raw: unknown, label: string): string => {
  if (typeof raw !== 'string') {
    throw new Error(`${label}格式无效。`);
  }
  const trimmed = raw.trim();
  if (!SAFE_ID_PATTERN.test(trimmed)) {
    throw new Error(`${label}包含非法字符，已拒绝访问。`);
  }
  return trimmed;
};

/**
 * 确认目标路径严格位于指定根目录内部
 */
export const assertInsideDirectory = (targetPath: string, rootDir: string): string => {
  const normTarget = normalize(targetPath);
  const normRoot = normalize(rootDir);
  const rel = relative(normRoot, normTarget);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('检测到越权资产路径，已拒绝访问。');
  }
  return normTarget;
};

/**
 * 将 MIME 类型映射为受控落盘后缀
 */
export const mimeToExtension = (mimeType: SupportedImageMime): string => {
  if (mimeType === 'image/jpeg') {
    return '.jpg';
  }
  if (mimeType === 'image/webp') {
    return '.webp';
  }
  return '.png';
};

/**
 * 清洗展示用图片文件名，剔除路径分隔符并限制长度
 */
export const sanitizeDisplayFileName = (raw: unknown, fallbackExt: string): string => {
  if (typeof raw !== 'string') {
    return `image${fallbackExt}`;
  }
  const base = basename(raw.trim())
    .replace(/[<>:"/\\|?*\0]/g, '')
    .trim();
  return base ? base.slice(0, 180) : `image${fallbackExt}`;
};

/**
 * 校验用户显式确认的本地图片绝对路径
 */
export const validateLocalImageSourcePath = (rawPath: string): string => {
  const trimmed = rawPath
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
  if (!trimmed || trimmed.includes('\0') || !isAbsolute(trimmed)) {
    throw new Error('请提供有效的本地图片绝对路径。');
  }
  const normalized = normalize(trimmed);
  const ext = extname(normalized).toLowerCase();
  if (!ALLOWED_PROJECT_IMAGE_EXTENSIONS.has(ext)) {
    throw new Error('暂不支持该图片格式，请选择 PNG、JPG 或 WebP 图片。');
  }
  return normalized;
};

export const ALLOWED_ATTRIBUTION_SOURCES = new Set<MusicAssetAttribution['source']>([
  'openverse',
  'wikimedia',
  'itunes',
  'local',
]);

/**
 * 校验并规整可选图片资产来源与许可署名元数据，确保落盘与重开项目安全无注入
 */
export const sanitizeAssetAttribution = (raw: unknown): MusicAssetAttribution | undefined => {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  const source =
    typeof obj.source === 'string' && ALLOWED_ATTRIBUTION_SOURCES.has(obj.source as MusicAssetAttribution['source'])
      ? (obj.source as MusicAssetAttribution['source'])
      : null;
  if (!source) {
    return undefined;
  }

  const pickText = (value: unknown, maxLen: number): string | undefined => {
    if (typeof value !== 'string') {
      return undefined;
    }
    const trimmed = value.trim().slice(0, maxLen);
    return trimmed || undefined;
  };

  let sourcePageUrl: string | undefined;
  if (typeof obj.sourcePageUrl === 'string' && obj.sourcePageUrl.trim()) {
    try {
      const parsed = new URL(obj.sourcePageUrl.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        sourcePageUrl = parsed.toString().slice(0, 512);
      }
    } catch {
      sourcePageUrl = undefined;
    }
  }

  const title = pickText(obj.title, 120);
  const creator = pickText(obj.creator, 100);
  const rawLicense = pickText(obj.license, 48);
  const license = source === 'local' ? rawLicense : normalizeAllowedCcLicense(rawLicense);
  if (source !== 'local' && !license) throw new Error('在线图片缺少可二创的开放许可证。');

  return {
    source,
    ...(title ? { title } : {}),
    ...(creator ? { creator } : {}),
    ...(license ? { license } : {}),
    ...(sourcePageUrl ? { sourcePageUrl } : {}),
  };
};

/**
 * 读取指定归属目录的图片资产清单文件，缺失时返回空清单，损坏时中止写入以保护既有资产
 */
export const readOwnerManifest = async (ownerDir: string): Promise<StoredAssetManifestEntry[]> => {
  const manifestPath = join(ownerDir, MANIFEST_FILE_NAME);
  try {
    const text = await readFile(manifestPath, 'utf8');
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error('图片清单格式无效。');
    }
    const entries: StoredAssetManifestEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const obj = item as Record<string, unknown>;
      if (
        typeof obj.assetId !== 'string' ||
        !SAFE_ID_PATTERN.test(obj.assetId) ||
        typeof obj.diskFileName !== 'string' ||
        !obj.diskFileName.trim()
      ) {
        continue;
      }
      const mimeType: SupportedImageMime =
        obj.mimeType === 'image/jpeg' || obj.mimeType === 'image/webp' ? obj.mimeType : 'image/png';
      const attribution = sanitizeAssetAttribution(obj.attribution);
      entries.push({
        assetId: obj.assetId,
        fileName: sanitizeDisplayFileName(obj.fileName, mimeToExtension(mimeType)),
        mimeType,
        width: typeof obj.width === 'number' && Number.isFinite(obj.width) ? Math.max(1, Math.round(obj.width)) : 0,
        height: typeof obj.height === 'number' && Number.isFinite(obj.height) ? Math.max(1, Math.round(obj.height)) : 0,
        byteLength:
          typeof obj.byteLength === 'number' && Number.isFinite(obj.byteLength)
            ? Math.max(0, Math.round(obj.byteLength))
            : 0,
        ...(attribution ? { attribution } : {}),
        diskFileName: basename(obj.diskFileName),
        importedAt: typeof obj.importedAt === 'number' && Number.isFinite(obj.importedAt) ? obj.importedAt : 0,
      });
    }
    return entries;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new Error('图片资产清单无法读取。', { cause: error });
  }
};

/**
 * 通过同目录临时文件 + rename 原子替换资产清单（Windows 短时文件锁自动轻重试）
 */
export const writeOwnerManifestAtomic = async (
  ownerDir: string,
  entries: StoredAssetManifestEntry[]
): Promise<void> => {
  const manifestPath = join(ownerDir, MANIFEST_FILE_NAME);
  const tempPath = join(ownerDir, `.manifest-${randomUUID().replace(/-/g, '').slice(0, 12)}.tmp`);

  try {
    await writeFile(tempPath, JSON.stringify(entries, null, 2), 'utf8');

    let lastError: unknown = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        await rename(tempPath, manifestPath);
        return;
      } catch (error) {
        lastError = error;
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
          await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
          continue;
        }
        break;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('原子写入图片资产清单失败。');
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
};
