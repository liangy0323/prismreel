import { normalizeAllowedCcLicense } from './cover-request';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, normalize, relative } from 'node:path';
import type { MusicAssetAttribution } from '@prismreel/shared';
import type { StoredAssetManifestEntry, SupportedImageMime, NormalizedImageOutput } from '@/types';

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
export const normalizedDimensions = (
  width: number,
  height: number
): Pick<NormalizedImageOutput, 'width' | 'height'> => {
  const scale = Math.min(1, MAX_NORMALIZED_IMAGE_EDGE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
};

/**
 * 限制素材标识的长度和字符范围，避免拼接目录时引入路径分隔符。
 */
export const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{4,120}$/;

/**
 * 每个工程或模板素材目录下用于记录图片元数据的清单文件名。
 */
export const MANIFEST_FILE_NAME = 'manifest.json';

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
export { stripLocalPathsFromText } from '@prismreel/shared';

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
 * 解析标准 RIFF/WEBP（VP8 / VP8L / VP8X）容器头部的真实宽高，补齐 Electron nativeImage 不解码 WebP 的缺口。
 */
export const parseWebpDimensions = (bytes: Uint8Array): { width: number; height: number } | null => {
  if (bytes.byteLength < 30) return null;
  if (
    bytes[0] !== 0x52 ||
    bytes[1] !== 0x49 ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x46 ||
    bytes[8] !== 0x57 ||
    bytes[9] !== 0x45 ||
    bytes[10] !== 0x42 ||
    bytes[11] !== 0x50
  ) {
    return null;
  }
  const chunk = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  if (chunk === 'VP8X') {
    const width = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16));
    const height = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16));
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8 ') {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const width = (bytes[26]! | (bytes[27]! << 8)) & 0x3fff;
    const height = (bytes[28]! | (bytes[29]! << 8)) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8L') {
    if (bytes[20] !== 0x2f) return null;
    const bits = bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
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

/**
 * 导入与复制图片时允许保留的署名来源。
 */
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
