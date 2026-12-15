import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, normalize, relative } from 'node:path';
import {
  UPDATE_ALLOWED_ASSET_EXTENSIONS,
  UPDATE_AUTO_CHECK_COOLDOWN_MS,
  UPDATE_DEFAULT_PREFERENCES,
  UPDATE_DOWNLOAD_TIMEOUT_MS,
  UPDATE_GITHUB_LATEST_RELEASE_API_URL,
  UPDATE_GITHUB_RELEASES_API_URL,
  UPDATE_GITHUB_RELEASES_BASE_URL,
  UPDATE_MANIFEST_SCHEMA_VERSION,
  UPDATE_MANIFEST_TIMEOUT_MS,
  UPDATE_PROGRESS_THROTTLE_MS,
  UPDATE_STARTUP_DELAY_MS,
} from '@prismreel/shared';
import type {
  UpdateAssetInfo,
  UpdateClearCacheResult,
  UpdateErrorCode,
  UpdateInstallResult,
  UpdateManifest,
  UpdatePackageKind,
  UpdatePreferences,
  UpdatePreferencesPatch,
  UpdatePreferencesResponse,
  UpdateProgress,
  UpdateReleaseSummary,
  UpdateStateSnapshot,
  UpdateVerifyLocalFileInput,
  UpdateVerifyLocalFileResult,
} from '@prismreel/shared';

import {
  applyMirrorPrefix,
  buildAssetDownloadUrl,
  buildManifestRequestUrl,
  isSafeAssetFileName,
  isTrustedReleasePageUrl,
  normalizeMirrorBaseUrl,
  normalizeSha256,
  parseSha256SumsText,
  parseUpdateManifest,
  selectAssetForFlavor,
} from './update-manifest';
import { compareSemVer, isNewerSemVer, parseSemVer } from './update-semver';
import type { ReadyLocalPackageRecord, UpdateFetchResponse, UpdateManagerDeps, UpdateManager } from '@/types';

const TMP_DIR_NAME = '.tmp';
const STALE_PART_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DISK_SPACE_SAFETY_MULTIPLIER = 2.2;
const ALLOWED_EXT_SET = new Set<string>(UPDATE_ALLOWED_ASSET_EXTENSIONS);

/**
 * 校验目标路径是否严格位于指定根目录之下（防止路径穿越写出受控缓存目录外）
 */
const isPathInsideDirectory = (targetPath: string, rootDir: string): boolean => {
  const normTarget = normalize(targetPath);
  const normRoot = normalize(rootDir);
  const rel = relative(normRoot, normTarget);
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
};

/**
 * 流式计算本地文件的 64 位小写 SHA-256 摘要，避免将上百 MB 安装包一次性读入内存
 *
 * @param filePath 本地文件绝对路径。
 */
export const computeFileSha256 = (filePath: string): Promise<string> => {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => {
      hash.update(chunk);
    });
    stream.once('error', reject);
    stream.once('end', () => {
      resolve(hash.digest('hex').toLowerCase());
    });
  });
};

/**
 * 递归统计本地目录占用的总字节数，目录不存在或局部读取失败时安全返回 0
 *
 * @param dirPath 待统计的目录绝对路径。
 */
export const calculateDirectoryBytes = async (dirPath: string): Promise<number> => {
  if (!dirPath || !existsSync(dirPath)) {
    return 0;
  }

  let total = 0;
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch {
    return 0;
  }

  for (const entry of entries) {
    const fullPath = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += await calculateDirectoryBytes(fullPath);
    } else if (entry.isFile()) {
      try {
        const info = await stat(fullPath);
        total += info.size;
      } catch {
        // 忽略并发清理造成的瞬时文件缺失。
      }
    }
  }

  return total;
};

/**
 * 回收更新缓存目录中已过期的版本包（version <= currentVersion）及超过 7 天的残留 .part 分片
 *
 * @param updatesRootDir 更新缓存根目录（userData/updates）。
 * @param currentVersion 当前运行的客户端版本号。
 * @param nowMs 当前毫秒时间戳。
 */
export const cleanupStaleUpdateCache = async (
  updatesRootDir: string,
  currentVersion: string,
  nowMs = Date.now()
): Promise<UpdateClearCacheResult> => {
  const beforeBytes = await calculateDirectoryBytes(updatesRootDir);
  if (!existsSync(updatesRootDir)) {
    return { freedBytes: 0, cacheBytes: 0 };
  }

  let entries;
  try {
    entries = await readdir(updatesRootDir, { withFileTypes: true });
  } catch {
    return { freedBytes: 0, cacheBytes: beforeBytes };
  }

  for (const entry of entries) {
    const fullPath = join(updatesRootDir, entry.name);
    if (!isPathInsideDirectory(fullPath, updatesRootDir)) {
      continue;
    }

    if (entry.isDirectory() && entry.name === TMP_DIR_NAME) {
      try {
        const tmpFiles = await readdir(fullPath, { withFileTypes: true });
        for (const tmpEntry of tmpFiles) {
          const tmpPath = join(fullPath, tmpEntry.name);
          if (!tmpEntry.isFile()) continue;
          const info = await stat(tmpPath).catch(() => null);
          if (info && nowMs - info.mtimeMs >= STALE_PART_TTL_MS) {
            await rm(tmpPath, { force: true }).catch(() => undefined);
          }
        }
      } catch {
        // 忽略临时目录遍历异常。
      }
      continue;
    }

    if (entry.isDirectory() && parseSemVer(entry.name) && parseSemVer(currentVersion)) {
      if (compareSemVer(entry.name, currentVersion) <= 0) {
        await rm(fullPath, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }

  const afterBytes = await calculateDirectoryBytes(updatesRootDir);
  return {
    freedBytes: Math.max(0, beforeBytes - afterBytes),
    cacheBytes: afterBytes,
  };
};

/**
 * 将已通过校验的 .part 文件原子重命名为最终缓存文件（兼容 Windows 短时文件锁重试）
 */
const commitVerifiedPartFile = async (partPath: string, finalPath: string): Promise<void> => {
  await mkdir(dirname(finalPath), { recursive: true });
  await rm(finalPath, { force: true }).catch(() => undefined);

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await rename(partPath, finalPath);
      return;
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
        await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
        continue;
      }
      break;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('落盘已校验更新包失败。');
};

/**
 * 依据离线本地安装包扩展名推断其安装包形态，用于本地校验后触发对应平台的安装引导
 */
const inferPackageKindFromFileName = (fileName: string, platform: NodeJS.Platform): UpdatePackageKind | null => {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.exe')) return 'nsis';
  if (lower.endsWith('.dmg')) return 'dmg';
  if (lower.endsWith('.zip')) {
    return platform === 'darwin' ? 'mac-zip' : 'portable-zip';
  }
  return null;
};

/**
 * 归一化读取的持久化更新偏好，确保异常值平滑回退到默认配置
 */
export const sanitizeUpdatePreferences = (raw: unknown): UpdatePreferences => {
  if (!raw || typeof raw !== 'object') {
    return { ...UPDATE_DEFAULT_PREFERENCES };
  }
  const source = raw as Partial<UpdatePreferences>;
  const mirrorResult = normalizeMirrorBaseUrl(source.mirrorBaseUrl ?? '');
  return {
    autoCheck: typeof source.autoCheck === 'boolean' ? source.autoCheck : UPDATE_DEFAULT_PREFERENCES.autoCheck,
    includePrerelease:
      typeof source.includePrerelease === 'boolean'
        ? source.includePrerelease
        : UPDATE_DEFAULT_PREFERENCES.includePrerelease,
    skippedVersion: typeof source.skippedVersion === 'string' ? source.skippedVersion.trim().slice(0, 64) : '',
    mirrorBaseUrl: mirrorResult.ok ? mirrorResult.value : '',
    lastCheckedAt:
      typeof source.lastCheckedAt === 'number' && Number.isFinite(source.lastCheckedAt) && source.lastCheckedAt >= 0
        ? Math.floor(source.lastCheckedAt)
        : 0,
  };
};

/**
 * 创建与 Electron 宿主解耦的本地受控更新状态机管理器
 *
 * 负责版本检查、并发去重、断点续传下载、SHA-256 完整性核验、本地离线包验证、活跃导出拦截及缓存回收。
 */
export const createUpdateManager = (deps: UpdateManagerDeps): UpdateManager => {
  const now = deps.now ?? (() => Date.now());
  const allowDevLocalhost = deps.installFlavor === 'dev' && Boolean(deps.devManifestOverrideUrl?.trim());

  let preferences: UpdatePreferences = sanitizeUpdatePreferences(deps.readPreferences());
  let latestManifest: UpdateManifest | null = null;
  let readyPackage: ReadyLocalPackageRecord | null = null;
  let inFlightCheckPromise: Promise<UpdateStateSnapshot> | null = null;
  let inFlightDownloadPromise: Promise<UpdateStateSnapshot> | null = null;
  let inFlightInstallPromise: Promise<UpdateInstallResult> | null = null;
  let activeDownloadAbort: AbortController | null = null;
  let startupTimer: ReturnType<typeof setTimeout> | null = null;
  let cachedPrereleaseApiEtag = '';
  let cachedPrereleaseTag = '';

  let snapshot: UpdateStateSnapshot = {
    status: 'idle',
    currentVersion: deps.currentVersion,
    installFlavor: deps.installFlavor,
    isRosettaTranslated: deps.isRosettaTranslated,
    lastCheckedAt: preferences.lastCheckedAt,
    release: null,
    progress: null,
    downloadedFileName: null,
    downloadedSha256: null,
    isLocalManualPackage: false,
    isSkipped: false,
    errorCode: null,
    message: '',
  };

  /**
   * 克隆状态快照，避免外部调用方误修改内部状态引用
   */
  const cloneSnapshot = (): UpdateStateSnapshot => ({
    ...snapshot,
    release: snapshot.release
      ? {
          ...snapshot.release,
          highlights: [...snapshot.release.highlights],
          matchedAsset: snapshot.release.matchedAsset ? { ...snapshot.release.matchedAsset } : null,
        }
      : null,
    progress: snapshot.progress ? { ...snapshot.progress } : null,
  });

  /**
   * 更新内部状态并向渲染进程广播最新快照
   */
  const commitState = (patch: Partial<UpdateStateSnapshot>): UpdateStateSnapshot => {
    snapshot = {
      ...snapshot,
      ...patch,
      isSkipped: Boolean(
        (patch.release !== undefined ? patch.release?.version : snapshot.release?.version) &&
        preferences.skippedVersion &&
        (patch.release !== undefined ? patch.release?.version : snapshot.release?.version) ===
          preferences.skippedVersion
      ),
    };
    const next = cloneSnapshot();
    deps.emitStateChanged(next);
    return next;
  };

  /**
   * 分类常见网络与超时错误，返回标准错误码与用户可读中文提示
   */
  const classifyNetworkError = (
    error: unknown,
    fallbackMessage: string
  ): { code: UpdateErrorCode; message: string } => {
    if (error instanceof Error) {
      if (error.name === 'TimeoutError' || /timeout|timed out|ETIMEDOUT/i.test(error.message)) {
        return {
          code: 'NETWORK_TIMEOUT',
          message: '连接更新源超时，请检查网络连接、系统代理，或在设置中配置 HTTPS 下载镜像。',
        };
      }
      if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ERR_INTERNET_DISCONNECTED|fetch failed|net::/i.test(error.message)) {
        return {
          code: 'NETWORK_UNREACHABLE',
          message: '无法连接更新源，请检查网络或前往 GitHub Releases 手动下载安装包。',
        };
      }
      return {
        code: 'NETWORK_UNREACHABLE',
        message: error.message || fallbackMessage,
      };
    }
    return { code: 'UNKNOWN', message: fallbackMessage };
  };

  /**
   * 计算已校验更新包在本地缓存目录中的最终落盘路径
   */
  const resolveFinalAssetPath = (version: string, fileName: string): string => {
    const safeVersion = version.replace(/[^0-9A-Za-z._-]/g, '');
    const target = join(deps.updatesRootDir, safeVersion, fileName);
    if (!isPathInsideDirectory(target, deps.updatesRootDir)) {
      throw new Error('更新包落盘路径越界，已阻止写入。');
    }
    return target;
  };

  /**
   * 计算下载中的 .part 临时文件路径
   */
  const resolveTempPartPath = (version: string, fileName: string): string => {
    const safeVersion = version.replace(/[^0-9A-Za-z._-]/g, '');
    const target = join(deps.updatesRootDir, TMP_DIR_NAME, `${safeVersion}-${fileName}.part`);
    if (!isPathInsideDirectory(target, deps.updatesRootDir)) {
      throw new Error('更新包临时路径越界，已阻止写入。');
    }
    return target;
  };

  /**
   * 当静态 latest.json 返回 404（例如线上最新 Release 发布于更新清单机制上线之前）时，
   * 降级查询一次 GitHub 最新正式 Release 元数据，避免把已是最新版的客户端误判为报错。
   */
  const tryFallbackLegacyLatestRelease = async (signal: AbortSignal): Promise<UpdateManifest | null> => {
    if (deps.devManifestOverrideUrl?.trim()) {
      return null;
    }

    const response = await deps.fetchUrl(UPDATE_GITHUB_LATEST_RELEASE_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `PrismReel/${deps.currentVersion}`,
      },
      signal,
      mirrorBaseUrl: '',
      allowDevLocalhost: false,
      timeoutMs: UPDATE_MANIFEST_TIMEOUT_MS,
    });

    if (response.status === 404) {
      // 仓库尚无正式 Release 时视当前版本为最新，避免报错干扰用户。
      return {
        schemaVersion: UPDATE_MANIFEST_SCHEMA_VERSION,
        version: deps.currentVersion,
        tag: `v${deps.currentVersion}`,
        publishedAt: '',
        prerelease: deps.currentVersion.includes('-'),
        releaseUrl: UPDATE_GITHUB_RELEASES_BASE_URL,
        highlights: [],
        assets: [],
      };
    }

    if (!response.ok) {
      return null;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(await response.text());
    } catch {
      return null;
    }
    if (!payload || typeof payload !== 'object') {
      return null;
    }

    const item = payload as Record<string, unknown>;
    const tag = typeof item.tag_name === 'string' ? item.tag_name.trim() : '';
    const version = tag.replace(/^v/i, '').trim();
    if (!tag || !parseSemVer(version)) {
      return null;
    }

    const rawUrl = typeof item.html_url === 'string' ? item.html_url.trim() : '';
    return {
      schemaVersion: UPDATE_MANIFEST_SCHEMA_VERSION,
      version,
      tag,
      publishedAt: typeof item.published_at === 'string' ? item.published_at : '',
      prerelease: Boolean(item.prerelease),
      releaseUrl: isTrustedReleasePageUrl(rawUrl)
        ? rawUrl
        : `${UPDATE_GITHUB_RELEASES_BASE_URL}/tag/${encodeURIComponent(tag)}`,
      highlights: [],
      assets: [],
    };
  };

  /**
   * 从指定 URL 拉取并校验 latest.json 清单（遇到 404 时自动尝试兼容尚无 latest.json 的历史 Release）
   */
  const fetchAndParseManifest = async (
    url: string,
    signal: AbortSignal,
    allowLegacyFallback = true
  ): Promise<UpdateManifest> => {
    const response = await deps.fetchUrl(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': `PrismReel/${deps.currentVersion}`,
      },
      signal,
      mirrorBaseUrl: preferences.mirrorBaseUrl,
      allowDevLocalhost,
      timeoutMs: UPDATE_MANIFEST_TIMEOUT_MS,
    });

    if (response.status === 404 && allowLegacyFallback) {
      const legacy = await tryFallbackLegacyLatestRelease(signal);
      if (legacy) {
        return legacy;
      }
    }

    if (!response.ok) {
      throw new Error(`拉取更新清单失败（HTTP ${response.status}）。`);
    }

    const rawText = await response.text();
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new Error('MANIFEST_INVALID:更新清单不是有效的 JSON 格式。');
    }

    const manifest = parseUpdateManifest(parsedJson);
    if (!manifest) {
      throw new Error('MANIFEST_INVALID:更新清单字段不完整或版本格式无效。');
    }

    return manifest;
  };

  /**
   * 当用户显式开启预发布测试版通道时，尝试借助低频 ETag 请求检索最新预发布 Release 标签
   */
  const tryResolveLatestPrereleaseTag = async (signal: AbortSignal): Promise<string | null> => {
    if (!preferences.includePrerelease || deps.devManifestOverrideUrl?.trim()) {
      return null;
    }

    try {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': `PrismReel/${deps.currentVersion}`,
      };
      if (cachedPrereleaseApiEtag) {
        headers['If-None-Match'] = cachedPrereleaseApiEtag;
      }

      const response = await deps.fetchUrl(UPDATE_GITHUB_RELEASES_API_URL, {
        headers,
        signal,
        mirrorBaseUrl: '',
        allowDevLocalhost: false,
        timeoutMs: UPDATE_MANIFEST_TIMEOUT_MS,
      });

      if (response.status === 304) {
        return cachedPrereleaseTag || null;
      }
      if (!response.ok) {
        return null;
      }

      const etag = response.getHeader('etag');
      if (etag) {
        cachedPrereleaseApiEtag = etag;
      }

      const list = JSON.parse(await response.text()) as unknown;
      if (!Array.isArray(list)) {
        return null;
      }

      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const release = item as Record<string, unknown>;
        if (release.draft === true) continue;
        const tagName = typeof release.tag_name === 'string' ? release.tag_name.trim() : '';
        const assets = Array.isArray(release.assets) ? release.assets : [];
        const hasManifest = assets.some((asset) =>
          Boolean(asset && typeof asset === 'object' && (asset as Record<string, unknown>).name === 'latest.json')
        );
        if (tagName && hasManifest) {
          cachedPrereleaseTag = tagName;
          return tagName;
        }
      }
    } catch {
      // 预发布 API 受限或离线时静默回退至正式版静态清单，绝不阻断正常检查。
    }

    return null;
  };

  /**
   * 校验目标版本的最终缓存文件是否已存在且 SHA-256 完整匹配，命中时免重下直接就绪
   */
  const tryReuseVerifiedCache = async (
    version: string,
    asset: UpdateAssetInfo | null
  ): Promise<ReadyLocalPackageRecord | null> => {
    if (!asset || !isSafeAssetFileName(asset.fileName)) {
      return null;
    }
    const finalPath = resolveFinalAssetPath(version, asset.fileName);
    if (!existsSync(finalPath)) {
      return null;
    }
    try {
      const actualSha256 = await computeFileSha256(finalPath);
      if (actualSha256 === asset.sha256) {
        return {
          filePath: finalPath,
          fileName: asset.fileName,
          sha256: actualSha256,
          version,
          packageKind: asset.packageKind,
          isManual: false,
        };
      }
      // 本地缓存已损坏，立刻删除避免误导后续步骤。
      await rm(finalPath, { force: true }).catch(() => undefined);
    } catch {
      return null;
    }
    return null;
  };

  /**
   * 执行检查更新（手动检查不受冷却限制；静默自动检查遵循 autoCheck 开关与 6 小时冷却间隔）
   */
  const checkForUpdates = async (options?: { manual?: boolean }): Promise<UpdateStateSnapshot> => {
    const isManual = Boolean(options?.manual);

    if (snapshot.status === 'downloading' || snapshot.status === 'verifying' || snapshot.status === 'installing') {
      return cloneSnapshot();
    }

    if (inFlightCheckPromise) {
      return inFlightCheckPromise;
    }

    if (!isManual) {
      if (!preferences.autoCheck) {
        return cloneSnapshot();
      }
      if (preferences.lastCheckedAt > 0 && now() - preferences.lastCheckedAt < UPDATE_AUTO_CHECK_COOLDOWN_MS) {
        return cloneSnapshot();
      }
    }

    const previousSnapshot = cloneSnapshot();
    commitState({
      status: 'checking',
      errorCode: null,
      message: '正在检查新版本…',
    });

    const controller = new AbortController();

    inFlightCheckPromise = (async (): Promise<UpdateStateSnapshot> => {
      try {
        let manifest: UpdateManifest;
        const prereleaseTag = await tryResolveLatestPrereleaseTag(controller.signal);

        if (prereleaseTag) {
          const prereleaseManifestUrl = applyMirrorPrefix(
            `${UPDATE_GITHUB_RELEASES_BASE_URL}/download/${encodeURIComponent(prereleaseTag)}/latest.json`,
            preferences.mirrorBaseUrl
          );
          try {
            manifest = await fetchAndParseManifest(prereleaseManifestUrl, controller.signal);
          } catch {
            const stableUrl = buildManifestRequestUrl(preferences.mirrorBaseUrl, deps.devManifestOverrideUrl);
            manifest = await fetchAndParseManifest(stableUrl, controller.signal);
          }
        } else {
          const manifestUrl = buildManifestRequestUrl(preferences.mirrorBaseUrl, deps.devManifestOverrideUrl);
          manifest = await fetchAndParseManifest(manifestUrl, controller.signal);
        }

        const checkedAt = now();
        preferences = {
          ...preferences,
          lastCheckedAt: checkedAt,
        };
        deps.persistPreferences(preferences);
        latestManifest = manifest;

        if (!isNewerSemVer(manifest.version, deps.currentVersion)) {
          readyPackage = snapshot.isLocalManualPackage ? readyPackage : null;
          return commitState({
            status: 'up-to-date',
            lastCheckedAt: checkedAt,
            release: null,
            progress: null,
            downloadedFileName: null,
            downloadedSha256: null,
            isLocalManualPackage: false,
            errorCode: null,
            message: `当前已是最新版本（v${deps.currentVersion}）。`,
          });
        }

        const matchedAsset = selectAssetForFlavor(manifest.assets, deps.installFlavor, deps.platform, deps.arch);
        const releaseSummary: UpdateReleaseSummary = {
          version: manifest.version,
          tag: manifest.tag,
          publishedAt: manifest.publishedAt,
          prerelease: manifest.prerelease,
          releaseUrl: manifest.releaseUrl,
          highlights: manifest.highlights,
          matchedAsset,
        };

        const reusedCache = await tryReuseVerifiedCache(manifest.version, matchedAsset);
        if (reusedCache) {
          readyPackage = reusedCache;
          return commitState({
            status: 'ready',
            lastCheckedAt: checkedAt,
            release: releaseSummary,
            progress: null,
            downloadedFileName: reusedCache.fileName,
            downloadedSha256: reusedCache.sha256,
            isLocalManualPackage: false,
            errorCode: null,
            message: `新版本 v${manifest.version} 安装包已在本地校验就绪，可随时安装。`,
          });
        }

        readyPackage = null;
        return commitState({
          status: 'available',
          lastCheckedAt: checkedAt,
          release: releaseSummary,
          progress: null,
          downloadedFileName: null,
          downloadedSha256: null,
          isLocalManualPackage: false,
          errorCode: null,
          message: matchedAsset
            ? `发现新版本 v${manifest.version}，可下载并校验安装包。`
            : `发现新版本 v${manifest.version}，当前平台未匹配到自动安装包，请前往 Releases 页面下载。`,
        });
      } catch (error) {
        if (!isManual) {
          // 静默检查失败不打扰用户，恢复此前稳定状态。
          snapshot = previousSnapshot;
          const restored = cloneSnapshot();
          deps.emitStateChanged(restored);
          return restored;
        }

        if (error instanceof Error && error.message.startsWith('MANIFEST_INVALID:')) {
          return commitState({
            status: 'error',
            errorCode: 'MANIFEST_INVALID',
            message: error.message.slice('MANIFEST_INVALID:'.length),
          });
        }

        const classified = classifyNetworkError(error, '检查更新失败，请稍后重试。');
        return commitState({
          status: 'error',
          errorCode: classified.code,
          message: classified.message,
        });
      } finally {
        inFlightCheckPromise = null;
      }
    })();

    return inFlightCheckPromise;
  };

  /**
   * 写入 HTTP 流至本地 .part 文件，按 250ms 节流向渲染端同步进度与实时速率
   */
  const writeStreamToPartFile = async (
    response: UpdateFetchResponse,
    partPath: string,
    append: boolean,
    initialBytes: number,
    expectedTotalBytes: number,
    signal: AbortSignal
  ): Promise<void> => {
    if (!response.body) {
      throw new Error('更新源未返回可读取的数据流。');
    }

    await mkdir(dirname(partPath), { recursive: true });
    const writer = createWriteStream(partPath, { flags: append ? 'a' : 'w' });
    const reader = response.body.getReader();

    let transferredBytes = initialBytes;
    let lastEmitAt = 0;
    let lastSpeedSampleAt = now();
    let lastSpeedSampleBytes = initialBytes;
    let smoothedBps = 0;

    const emitProgress = (force: boolean): void => {
      const currentTime = now();
      if (!force && currentTime - lastEmitAt < UPDATE_PROGRESS_THROTTLE_MS) {
        return;
      }
      const elapsedSec = Math.max(0.05, (currentTime - lastSpeedSampleAt) / 1000);
      const instantBps = Math.max(0, (transferredBytes - lastSpeedSampleBytes) / elapsedSec);
      smoothedBps = smoothedBps === 0 ? instantBps : smoothedBps * 0.65 + instantBps * 0.35;
      lastEmitAt = currentTime;
      lastSpeedSampleAt = currentTime;
      lastSpeedSampleBytes = transferredBytes;

      const totalBytes = Math.max(expectedTotalBytes, transferredBytes, 1);
      const percent = Math.min(100, Math.round((transferredBytes / totalBytes) * 1000) / 10);
      const progress: UpdateProgress = {
        transferredBytes,
        totalBytes,
        percent,
        bytesPerSecond: Math.round(smoothedBps),
      };
      commitState({
        status: 'downloading',
        progress,
        errorCode: null,
        message: `正在下载更新包（${percent.toFixed(0)}%）…`,
      });
    };

    const writeChunk = (chunk: Uint8Array): Promise<void> => {
      return new Promise<void>((resolve, reject) => {
        const onError = (err: Error): void => {
          writer.off('drain', onDrain);
          reject(err);
        };
        const onDrain = (): void => {
          writer.off('error', onError);
          resolve();
        };
        writer.once('error', onError);
        if (writer.write(chunk)) {
          writer.off('error', onError);
          resolve();
        } else {
          writer.once('drain', onDrain);
        }
      });
    };

    const closeWriter = (): Promise<void> => {
      return new Promise<void>((resolve, reject) => {
        writer.once('error', reject);
        writer.end(() => {
          writer.off('error', reject);
          resolve();
        });
      });
    };

    const rawContentLen = Number(response.getHeader('content-length') ?? '');
    if (
      expectedTotalBytes > 0 &&
      Number.isFinite(rawContentLen) &&
      rawContentLen > 0 &&
      initialBytes + rawContentLen > expectedTotalBytes
    ) {
      await reader.cancel().catch(() => undefined);
      writer.destroy();
      throw new Error('下载响应声明体积超出更新清单预期，已中止写入。');
    }

    emitProgress(true);

    try {
      while (true) {
        if (signal.aborted) {
          throw new DOMException('已取消下载。', 'AbortError');
        }
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value && value.byteLength > 0) {
          if (expectedTotalBytes > 0 && transferredBytes + value.byteLength > expectedTotalBytes) {
            throw new Error('下载体积超出更新清单声明大小，已中止写入。');
          }
          await writeChunk(value);
          transferredBytes += value.byteLength;
          emitProgress(false);
        }
      }
      emitProgress(true);
      await closeWriter();
    } catch (error) {
      try {
        await reader.cancel();
      } catch {
        // 忽略读取流取消异常。
      }
      writer.destroy();
      throw error;
    }
  };

  const runDownloadUpdate = async (
    release: NonNullable<UpdateStateSnapshot['release']>,
    asset: NonNullable<NonNullable<UpdateStateSnapshot['release']>['matchedAsset']>
  ): Promise<UpdateStateSnapshot> => {
    // 若本地缓存已存在且哈希完整一致，直接复用避免重复拉取上百 MB 文件。
    const reused = await tryReuseVerifiedCache(release.version, asset);
    if (reused) {
      readyPackage = reused;
      return commitState({
        status: 'ready',
        progress: null,
        downloadedFileName: reused.fileName,
        downloadedSha256: reused.sha256,
        isLocalManualPackage: false,
        errorCode: null,
        message: `新版本 v${release.version} 安装包已在本地校验通过，可随时安装。`,
      });
    }

    // 预检磁盘可用空间，确保具备写入临时分片与解包安装的安全余量。
    await mkdir(deps.updatesRootDir, { recursive: true });
    const availableBytes = await deps.getAvailableDiskBytes(deps.updatesRootDir).catch(() => null);
    const requiredBytes = Math.ceil(asset.size * DISK_SPACE_SAFETY_MULTIPLIER);
    if (availableBytes !== null && availableBytes < requiredBytes) {
      const needMb = Math.ceil(requiredBytes / (1024 * 1024));
      return commitState({
        status: 'error',
        errorCode: 'DISK_SPACE_LOW',
        message: `应用缓存磁盘剩余空间不足（建议至少保留 ${needMb} MB），请清理磁盘或更新缓存后重试。`,
      });
    }

    const partPath = resolveTempPartPath(release.version, asset.fileName);
    const finalPath = resolveFinalAssetPath(release.version, asset.fileName);
    const downloadUrl = buildAssetDownloadUrl(
      release.tag,
      asset.fileName,
      preferences.mirrorBaseUrl,
      deps.devManifestOverrideUrl
    );

    const controller = new AbortController();
    activeDownloadAbort = controller;

    commitState({
      status: 'downloading',
      progress: {
        transferredBytes: 0,
        totalBytes: asset.size,
        percent: 0,
        bytesPerSecond: 0,
      },
      errorCode: null,
      message: `正在连接更新源下载 ${asset.fileName}…`,
    });

    try {
      let existingPartSize = 0;
      if (existsSync(partPath)) {
        const info = await stat(partPath).catch(() => null);
        if (info && info.isFile() && info.size > 0 && info.size <= asset.size) {
          existingPartSize = info.size;
        } else if (info && info.size > asset.size) {
          // 超过预期体积的残片必然已损坏，清理后重新拉取。
          await rm(partPath, { force: true }).catch(() => undefined);
        }
      }

      if (existingPartSize !== asset.size) {
        const requestHeaders: Record<string, string> = {
          'User-Agent': `PrismReel/${deps.currentVersion}`,
        };
        if (existingPartSize > 0) {
          requestHeaders.Range = `bytes=${existingPartSize}-`;
        }

        let response = await deps.fetchUrl(downloadUrl, {
          headers: requestHeaders,
          signal: controller.signal,
          mirrorBaseUrl: preferences.mirrorBaseUrl,
          allowDevLocalhost,
          timeoutMs: UPDATE_DOWNLOAD_TIMEOUT_MS,
        });

        // 遇到 416 Range 失效时清理残片并从头重下。
        if (response.status === 416 && existingPartSize > 0) {
          await rm(partPath, { force: true }).catch(() => undefined);
          existingPartSize = 0;
          response = await deps.fetchUrl(downloadUrl, {
            headers: { 'User-Agent': `PrismReel/${deps.currentVersion}` },
            signal: controller.signal,
            mirrorBaseUrl: preferences.mirrorBaseUrl,
            allowDevLocalhost,
            timeoutMs: UPDATE_DOWNLOAD_TIMEOUT_MS,
          });
        }

        if (!response.ok) {
          throw new Error(`下载安装包失败（HTTP ${response.status}）。`);
        }

        const isPartialAppend = response.status === 206 && existingPartSize > 0;
        const startOffset = isPartialAppend ? existingPartSize : 0;
        await writeStreamToPartFile(response, partPath, isPartialAppend, startOffset, asset.size, controller.signal);
      }

      if (controller.signal.aborted) {
        return commitState({
          status: 'available',
          progress: null,
          errorCode: null,
          message: '已取消下载，下次可继续断点续传。',
        });
      }

      commitState({
        status: 'verifying',
        progress: null,
        errorCode: null,
        message: '下载完成，正在核验安装包 SHA-256 完整性…',
      });

      const actualSha256 = await computeFileSha256(partPath);
      if (actualSha256 !== asset.sha256) {
        await rm(partPath, { force: true }).catch(() => undefined);
        return commitState({
          status: 'error',
          progress: null,
          errorCode: 'CHECKSUM_MISMATCH',
          message: '安装包 SHA-256 完整性校验失败，文件可能已损坏或被篡改，已自动删除并阻止安装。',
        });
      }

      await commitVerifiedPartFile(partPath, finalPath);
      readyPackage = {
        filePath: finalPath,
        fileName: asset.fileName,
        sha256: actualSha256,
        version: release.version,
        packageKind: asset.packageKind,
        isManual: false,
      };

      return commitState({
        status: 'ready',
        progress: null,
        downloadedFileName: asset.fileName,
        downloadedSha256: actualSha256,
        isLocalManualPackage: false,
        errorCode: null,
        message: `新版本 v${release.version} 安装包已通过 SHA-256 校验，可随时安装。`,
      });
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
        return commitState({
          status: 'available',
          progress: null,
          errorCode: null,
          message: '已取消下载，未完成分片已保留以便断点续传。',
        });
      }

      const classified = classifyNetworkError(error, '下载安装包时发生错误，请稍后重试。');
      return commitState({
        status: 'error',
        progress: null,
        errorCode: classified.code,
        message: classified.message,
      });
    } finally {
      if (activeDownloadAbort === controller) {
        activeDownloadAbort = null;
      }
    }
  };

  /**
   * 下载当前匹配平台的安装包（入口单飞锁保护，避免并发写同一 .part 分片）
   */
  const downloadUpdate = async (): Promise<UpdateStateSnapshot> => {
    if (inFlightDownloadPromise) {
      return inFlightDownloadPromise;
    }
    if (
      inFlightInstallPromise ||
      snapshot.status === 'downloading' ||
      snapshot.status === 'verifying' ||
      snapshot.status === 'installing'
    ) {
      return cloneSnapshot();
    }

    const release = snapshot.release;
    const asset = release?.matchedAsset;
    if (!release || !asset) {
      return commitState({
        status: 'error',
        errorCode: 'ASSET_NOT_FOUND',
        message: '当前平台暂无可自动下载的安装包，请前往 GitHub Releases 页面手动下载。',
      });
    }

    if (!isSafeAssetFileName(asset.fileName)) {
      return commitState({
        status: 'error',
        errorCode: 'MANIFEST_INVALID',
        message: '更新包文件名未通过安全校验，已中止下载。',
      });
    }

    inFlightDownloadPromise = runDownloadUpdate(release, asset).finally(() => {
      inFlightDownloadPromise = null;
    });
    return inFlightDownloadPromise;
  };

  /**
   * 取消当前正在进行的下载任务
   */
  const cancelDownload = (): UpdateStateSnapshot => {
    if (activeDownloadAbort) {
      activeDownloadAbort.abort();
      activeDownloadAbort = null;
    }
    if (snapshot.status === 'downloading') {
      return commitState({
        status: snapshot.release ? 'available' : 'idle',
        progress: null,
        errorCode: null,
        message: '已取消下载。',
      });
    }
    return cloneSnapshot();
  };

  const runInstallUpdate = async (targetPackage: ReadyLocalPackageRecord): Promise<UpdateInstallResult> => {
    // 安装执行前再次校验一次本地文件完整性，防御落盘后被外部进程修改。
    const recheckedSha256 = await computeFileSha256(targetPackage.filePath).catch(() => null);
    if (!recheckedSha256 || recheckedSha256 !== targetPackage.sha256) {
      if (!targetPackage.isManual) {
        await rm(targetPackage.filePath, { force: true }).catch(() => undefined);
      }
      readyPackage = null;
      commitState({
        status: 'error',
        downloadedFileName: null,
        downloadedSha256: null,
        isLocalManualPackage: false,
        errorCode: 'CHECKSUM_MISMATCH',
        message: '安装前二次校验失败，本地安装包已被修改或损坏，已安全中止安装。',
      });
      return {
        ok: false,
        mode: 'blocked',
        code: 'CHECKSUM_MISMATCH',
        message: '安装前二次校验失败，已安全中止安装。',
      };
    }

    commitState({
      status: 'installing',
      errorCode: null,
      message: '正在准备启动本地安装引导…',
    });

    try {
      const result = await deps.launchLocalPackage(targetPackage);
      if (!result.ok) {
        commitState({
          status: 'ready',
          errorCode: result.code ?? 'INSTALL_FAILED',
          message: result.message,
        });
        return result;
      }

      commitState({
        status: result.mode === 'launched-installer' ? 'installing' : 'ready',
        errorCode: null,
        message: result.message,
      });
      return result;
    } catch (error) {
      const detail = error instanceof Error ? error.message : '唤起本地安装程序失败。';
      commitState({
        status: 'ready',
        errorCode: 'INSTALL_FAILED',
        message: detail,
      });
      return {
        ok: false,
        mode: 'blocked',
        code: 'INSTALL_FAILED',
        message: detail,
      };
    }
  };

  /**
   * 按当前运行形态执行已通过校验的本地安装包安装引导（带入口单飞锁，先拦截开发态与活跃视频导出任务）
   */
  const installUpdate = async (): Promise<UpdateInstallResult> => {
    if (inFlightInstallPromise) {
      return {
        ok: false,
        mode: 'blocked',
        code: 'INSTALL_FAILED',
        message: '正在执行本地安装引导，请勿重复操作。',
      };
    }
    if (inFlightDownloadPromise) {
      return {
        ok: false,
        mode: 'blocked',
        code: 'INSTALL_FAILED',
        message: '更新包正在下载或校验中，请等待完成后再安装。',
      };
    }
    if (!readyPackage || !existsSync(readyPackage.filePath)) {
      readyPackage = null;
      commitState({
        status: snapshot.release ? 'available' : 'idle',
        downloadedFileName: null,
        downloadedSha256: null,
        isLocalManualPackage: false,
        errorCode: 'INSTALL_FAILED',
        message: '未找到已通过校验的本地安装包，请重新下载或校验。',
      });
      return {
        ok: false,
        mode: 'blocked',
        code: 'INSTALL_FAILED',
        message: '未找到已通过校验的本地安装包，请重新下载或校验。',
      };
    }

    if (deps.installFlavor === 'dev') {
      return {
        ok: false,
        mode: 'blocked',
        code: 'DEV_MODE_UNSUPPORTED',
        message: '当前为开发模式，已拦截安装包覆盖操作；你可以在本地缓存目录中查看已校验的安装包。',
      };
    }

    if (deps.hasActiveExport()) {
      return {
        ok: false,
        mode: 'blocked',
        code: 'EXPORT_IN_PROGRESS',
        message: '当前正在导出高清视频，请等待导出完成或手动取消导出后再安装更新。',
      };
    }

    const targetPackage = readyPackage;
    inFlightInstallPromise = runInstallUpdate(targetPackage).finally(() => {
      inFlightInstallPromise = null;
    });
    return inFlightInstallPromise;
  };

  /**
   * 跳过当前发现版本的提醒通知（用户手动检查更新时仍可见到最新版本）
   */
  const skipCurrentVersion = (): UpdateStateSnapshot => {
    const version = snapshot.release?.version;
    if (!version) {
      return cloneSnapshot();
    }
    preferences = {
      ...preferences,
      skippedVersion: version,
    };
    deps.persistPreferences(preferences);
    return commitState({
      isSkipped: true,
      message: `已跳过 v${version} 的提醒提示，后续有更高版本时将自动恢复提醒。`,
    });
  };

  /**
   * 读取持久化更新偏好及本地 updates 缓存目录占用空间
   */
  const getPreferences = async (): Promise<UpdatePreferencesResponse> => {
    const cacheBytes = await calculateDirectoryBytes(deps.updatesRootDir);
    return {
      preferences: { ...preferences },
      cacheBytes,
    };
  };

  /**
   * 校验并保存用户提交的增量更新偏好补丁
   */
  const setPreferences = async (patch: UpdatePreferencesPatch): Promise<UpdatePreferencesResponse> => {
    const next: UpdatePreferences = { ...preferences };

    if (typeof patch.autoCheck === 'boolean') {
      next.autoCheck = patch.autoCheck;
    }
    if (typeof patch.includePrerelease === 'boolean') {
      next.includePrerelease = patch.includePrerelease;
    }
    if (typeof patch.skippedVersion === 'string') {
      next.skippedVersion = patch.skippedVersion.trim().slice(0, 64);
    }
    if (patch.mirrorBaseUrl !== undefined) {
      const normalized = normalizeMirrorBaseUrl(patch.mirrorBaseUrl);
      if (!normalized.ok) {
        throw new Error(normalized.message);
      }
      next.mirrorBaseUrl = normalized.value;
    }

    preferences = next;
    deps.persistPreferences(preferences);
    commitState({});

    const cacheBytes = await calculateDirectoryBytes(deps.updatesRootDir);
    return {
      preferences: { ...preferences },
      cacheBytes,
    };
  };

  /**
   * 清理整个本地更新缓存目录（若正在下载或校验中则拒绝清理，防止破坏正在写入的分片）
   */
  const clearCache = async (): Promise<UpdateClearCacheResult> => {
    if (snapshot.status === 'downloading' || snapshot.status === 'verifying' || snapshot.status === 'installing') {
      throw new Error('当前正在下载或安装更新，请等待完成或取消下载后再清理缓存。');
    }

    const beforeBytes = await calculateDirectoryBytes(deps.updatesRootDir);
    if (existsSync(deps.updatesRootDir)) {
      await rm(deps.updatesRootDir, { recursive: true, force: true });
    }

    if (readyPackage && !readyPackage.isManual) {
      readyPackage = null;
      commitState({
        status: snapshot.release ? 'available' : 'idle',
        downloadedFileName: null,
        downloadedSha256: null,
        isLocalManualPackage: false,
        message: '已清理本地更新缓存。',
      });
    }

    const afterBytes = await calculateDirectoryBytes(deps.updatesRootDir);
    return {
      freedBytes: Math.max(0, beforeBytes - afterBytes),
      cacheBytes: afterBytes,
    };
  };

  /**
   * 使用系统浏览器打开白名单受信任的 GitHub Releases 页面
   */
  const openReleasePage = async (): Promise<boolean> => {
    const candidate = snapshot.release?.releaseUrl || UPDATE_GITHUB_RELEASES_BASE_URL;
    const targetUrl = isTrustedReleasePageUrl(candidate) ? candidate : UPDATE_GITHUB_RELEASES_BASE_URL;
    return deps.openExternalReleaseUrl(targetUrl);
  };

  /**
   * 在系统文件管理器中定位当前已通过校验的本地更新安装包
   */
  const revealDownloaded = async (): Promise<boolean> => {
    if (!readyPackage || !existsSync(readyPackage.filePath)) {
      return false;
    }
    return deps.revealLocalFile(readyPackage.filePath);
  };

  /**
   * 弹出系统文件选择框校验本地离线安装包 SHA-256（仅校验比对一致后登记为可安全引导安装）
   */
  const verifyLocalFile = async (input?: UpdateVerifyLocalFileInput): Promise<UpdateVerifyLocalFileResult> => {
    const rawExpected = input?.expectedSha256?.trim() ?? '';
    let userExpectedSha256: string | null = null;
    if (rawExpected) {
      userExpectedSha256 = normalizeSha256(rawExpected);
      if (!userExpectedSha256) {
        return {
          canceled: false,
          matched: false,
          readyForInstall: false,
          message: '输入的期望 SHA-256 格式无效，请填写 64 位十六进制哈希值（或留空以自动读取同目录 SHA256SUMS.txt）。',
        };
      }
    }

    const pickedPath = await deps.pickLocalPackageFile();
    if (!pickedPath) {
      return {
        canceled: true,
        matched: false,
        readyForInstall: false,
        message: '',
      };
    }

    const fileName = basename(pickedPath);
    const ext = extname(fileName).toLowerCase();
    if (!ALLOWED_EXT_SET.has(ext) || !existsSync(pickedPath)) {
      return {
        canceled: false,
        fileName,
        matched: false,
        readyForInstall: false,
        message: '仅支持校验 .exe、.dmg 或 .zip 格式的本地安装包文件。',
      };
    }

    const fileInfo = await stat(pickedPath);
    const actualSha256 = await computeFileSha256(pickedPath);

    let expectedSha256: string | null = userExpectedSha256;
    let expectedSource: UpdateVerifyLocalFileResult['expectedSource'] = userExpectedSha256 ? 'user-input' : 'none';

    if (!expectedSha256 && latestManifest) {
      const manifestAsset = latestManifest.assets.find(
        (item) => item.fileName.toLowerCase() === fileName.toLowerCase()
      );
      if (manifestAsset) {
        expectedSha256 = manifestAsset.sha256;
        expectedSource = 'manifest';
      }
    }

    if (!expectedSha256) {
      const siblingChecksumPath = join(dirname(pickedPath), 'SHA256SUMS.txt');
      if (existsSync(siblingChecksumPath)) {
        const sumsText = await readFile(siblingChecksumPath, 'utf8').catch(() => '');
        const parsedHash = parseSha256SumsText(sumsText, fileName);
        if (parsedHash) {
          expectedSha256 = parsedHash;
          expectedSource = 'checksum-file';
        }
      }
    }

    if (!expectedSha256) {
      return {
        canceled: false,
        fileName,
        size: fileInfo.size,
        actualSha256,
        expectedSource: 'none',
        matched: false,
        readyForInstall: false,
        message:
          '已计算该安装包的 SHA-256，但未找到可比对的官方哈希。请将同版本 SHA256SUMS.txt 置于同目录或粘贴官方 SHA-256 后重新校验。',
      };
    }

    const matched = actualSha256 === expectedSha256;
    if (!matched) {
      return {
        canceled: false,
        fileName,
        size: fileInfo.size,
        actualSha256,
        expectedSha256,
        expectedSource,
        matched: false,
        readyForInstall: false,
        message: 'SHA-256 校验不一致！该本地安装包可能已损坏或与官方发布不符，已阻止安装。',
      };
    }

    const packageKind = inferPackageKindFromFileName(fileName, deps.platform);
    readyPackage = {
      filePath: pickedPath,
      fileName,
      sha256: actualSha256,
      version: latestManifest?.version ?? '',
      packageKind,
      isManual: true,
    };

    commitState({
      status: 'ready',
      progress: null,
      downloadedFileName: fileName,
      downloadedSha256: actualSha256,
      isLocalManualPackage: true,
      errorCode: null,
      message: `本地安装包 ${fileName} 已通过 SHA-256 校验，可安全引导安装。`,
    });

    const verifiedMessage =
      expectedSource === 'checksum-file'
        ? '校验通过（与同目录 SHA256SUMS.txt 一致，请确认校验文件来源可信），可点击「安装更新」开始本地引导安装。'
        : '校验通过（SHA-256 核验一致），可点击「安装更新」开始本地引导安装。';

    return {
      canceled: false,
      fileName,
      size: fileInfo.size,
      actualSha256,
      expectedSha256,
      expectedSource,
      matched: true,
      readyForInstall: true,
      message: verifiedMessage,
    };
  };

  /**
   * 窗口显示后延迟执行一次空闲维护：回收过期缓存并按冷却策略静默检查更新
   */
  const scheduleStartupMaintenance = (delayMs = UPDATE_STARTUP_DELAY_MS): void => {
    if (startupTimer) {
      return;
    }
    startupTimer = setTimeout(() => {
      startupTimer = null;
      void cleanupStaleUpdateCache(deps.updatesRootDir, deps.currentVersion, now()).catch(() => undefined);
      void checkForUpdates({ manual: false }).catch(() => undefined);
    }, delayMs);
    startupTimer.unref?.();
  };

  /**
   * 应用退出前取消延迟定时器与活跃网络下载，确保零残留句柄
   */
  const dispose = (): void => {
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
    if (activeDownloadAbort) {
      activeDownloadAbort.abort();
      activeDownloadAbort = null;
    }
  };

  return {
    getState: cloneSnapshot,
    getPreferences,
    setPreferences,
    checkForUpdates,
    downloadUpdate,
    cancelDownload,
    installUpdate,
    skipCurrentVersion,
    clearCache,
    openReleasePage,
    revealDownloaded,
    verifyLocalFile,
    scheduleStartupMaintenance,
    dispose,
  };
};
