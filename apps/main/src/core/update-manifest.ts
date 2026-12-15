import { isIP } from 'node:net';
import { dirname, join } from 'node:path';
import {
  UPDATE_GITHUB_LATEST_MANIFEST_URL,
  UPDATE_GITHUB_RELEASES_BASE_URL,
  UPDATE_MANIFEST_SCHEMA_VERSION,
  UPDATE_TRUSTED_HOSTS,
} from '@prismreel/shared';
import type {
  UpdateAssetArch,
  UpdateAssetInfo,
  UpdateAssetPlatform,
  UpdateInstallFlavor,
  UpdateManifest,
  UpdatePackageKind,
} from '@prismreel/shared';

import { parseSemVer } from './update-semver';

const SAFE_ASSET_FILENAME_PATTERN = /^[A-Za-z0-9._-]+\.(exe|dmg|zip)$/i;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const VALID_PLATFORMS = new Set<UpdateAssetPlatform>(['win32', 'darwin', 'linux']);
const VALID_ARCHS = new Set<UpdateAssetArch>(['x64', 'arm64']);
const VALID_PACKAGE_KINDS = new Set<UpdatePackageKind>(['nsis', 'portable-zip', 'dmg', 'mac-zip', 'appimage', 'deb']);

/**
 * Windows NSIS 打包器在安装目录生成的标准卸载程序文件名，用于区分安装版与免安装便携版
 */
export const WINDOWS_NSIS_UNINSTALLER_NAME = 'Uninstall PrismReel.exe';

/**
 * 校验更新产物文件名是否符合严格白名单规则，防止路径穿越或伪造非法扩展名
 *
 * @param fileName 待校验的文件名。
 */
export const isSafeAssetFileName = (fileName: string): boolean => {
  if (!fileName || fileName.length > 160) {
    return false;
  }
  if (fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
    return false;
  }
  return SAFE_ASSET_FILENAME_PATTERN.test(fileName);
};

/**
 * 校验并规范化 64 位 SHA-256 十六进制字符串为小写格式
 *
 * @param raw 原始输入哈希值。
 * @returns 合法时返回 64 位小写十六进制串，否则返回 null。
 */
export const normalizeSha256 = (raw: unknown): string | null => {
  if (typeof raw !== 'string') {
    return null;
  }
  const cleaned = raw.trim().toLowerCase();
  return SHA256_PATTERN.test(cleaned) ? cleaned : null;
};

/**
 * 判断 IPv4 四段地址是否属于回环、未指定或私网/链路本地网段
 */
const isPrivateOrLoopbackIpv4Octets = (a: number, b: number): boolean => {
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
};

/**
 * 判断主机名是否属于本地回环或私有内网网段，避免用户误填或诱导 SSRF 访问内网服务
 */
const isPrivateOrLoopbackHost = (hostname: string): boolean => {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  const ipVersion = isIP(lower);
  if (ipVersion === 0) {
    return false;
  }

  if (ipVersion === 4) {
    const octets = lower.split('.').map(Number);
    return isPrivateOrLoopbackIpv4Octets(octets[0]!, octets[1]!);
  }

  // IPv6：拦截回环、未指定地址、ULA（fc00::/7）、链路本地（fe80::/10）及 IPv4-mapped 私网地址。
  const normalizedV6 = lower.split('%')[0] ?? lower;
  if (normalizedV6 === '::' || normalizedV6 === '::1' || /^0(?::0)+$/.test(normalizedV6)) {
    return true;
  }
  const mappedDotted = /^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalizedV6);
  if (mappedDotted) {
    return isPrivateOrLoopbackIpv4Octets(Number(mappedDotted[1]), Number(mappedDotted[2]));
  }
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(normalizedV6);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1]!, 16);
    return isPrivateOrLoopbackIpv4Octets((hi >> 8) & 0xff, hi & 0xff);
  }
  return /^f[cd][0-9a-f]{2}:/.test(normalizedV6) || /^fe[89ab][0-9a-f]:/.test(normalizedV6);
};

/**
 * 校验并规范化用户可选配置的 HTTPS 镜像加速前缀
 *
 * 留空表示直连 GitHub；非空时强制要求 https:// 协议且禁止内网地址、凭据段与查询参数。
 *
 * @param raw 用户输入的镜像前缀。
 */
export const normalizeMirrorBaseUrl = (raw: unknown): { ok: true; value: string } | { ok: false; message: string } => {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: '' };
  }
  if (typeof raw !== 'string') {
    return { ok: false, message: '镜像地址必须是合法的文本链接。' };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: '镜像地址格式不正确，请输入完整的 https:// 网址。' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, message: '出于安全要求，自定义镜像地址必须使用 https:// 协议。' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, message: '镜像地址不允许包含账号或密码凭据。' };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, message: '镜像前缀不需要包含查询参数或锚点。' };
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return { ok: false, message: '不允许将本地回环或内网地址配置为镜像源。' };
  }

  const normalized = parsed.toString().replace(/\/+$/, '');
  return { ok: true, value: normalized };
};

/**
 * 判断待请求的更新地址或 302 重定向目标是否处于受信任安全白名单内
 *
 * @param rawUrl 待校验的完整 URL。
 * @param options 镜像前缀与开发态本地联调开关。
 */
export const isTrustedUpdateUrl = (
  rawUrl: string,
  options?: {
    mirrorBaseUrl?: string;
    allowDevLocalhost?: boolean;
  }
): boolean => {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.username || parsed.password) {
    return false;
  }

  if (options?.allowDevLocalhost && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  }

  if (parsed.protocol !== 'https:') {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  if ((UPDATE_TRUSTED_HOSTS as readonly string[]).includes(host) || host.endsWith('.githubusercontent.com')) {
    return true;
  }

  const mirror = options?.mirrorBaseUrl?.trim();
  if (mirror) {
    try {
      const mirrorUrl = new URL(mirror);
      if (mirrorUrl.protocol === 'https:' && mirrorUrl.hostname.toLowerCase() === host) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
};

/**
 * 校验外部浏览器打开的 Release 页面地址是否严格属于官方仓库 Releases 白名单前缀
 *
 * @param rawUrl 待打开的页面地址。
 */
export const isTrustedReleasePageUrl = (rawUrl: string): boolean => {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return false;
  }
  try {
    const parsed = new URL(rawUrl);
    const base = new URL(UPDATE_GITHUB_RELEASES_BASE_URL);
    if (parsed.protocol !== 'https:' || parsed.hostname !== base.hostname) {
      return false;
    }
    return parsed.pathname === base.pathname || parsed.pathname.startsWith(`${base.pathname}/`);
  } catch {
    return false;
  }
};

/**
 * 严格解析并校验远端 latest.json 清单载荷，过滤非法字段与异常产物条目
 *
 * @param raw JSON.parse 后的未知结构。
 * @returns 校验通过时返回强类型清单，否则返回 null。
 */
export const parseUpdateManifest = (raw: unknown): UpdateManifest | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const candidate = raw as Record<string, unknown>;
  if (candidate.schemaVersion !== UPDATE_MANIFEST_SCHEMA_VERSION) {
    return null;
  }

  const version = typeof candidate.version === 'string' ? candidate.version.trim() : '';
  if (!parseSemVer(version)) {
    return null;
  }

  const tag = typeof candidate.tag === 'string' ? candidate.tag.trim() : '';
  if (!tag || !/^v[0-9A-Za-z._-]+$/.test(tag)) {
    return null;
  }

  const publishedAt = typeof candidate.publishedAt === 'string' ? candidate.publishedAt.trim() : '';
  const prerelease = Boolean(candidate.prerelease);
  const rawReleaseUrl = typeof candidate.releaseUrl === 'string' ? candidate.releaseUrl.trim() : '';
  const releaseUrl = isTrustedReleasePageUrl(rawReleaseUrl)
    ? rawReleaseUrl
    : `${UPDATE_GITHUB_RELEASES_BASE_URL}/tag/${encodeURIComponent(tag)}`;

  const highlights = Array.isArray(candidate.highlights)
    ? candidate.highlights
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 16)
    : [];

  if (!Array.isArray(candidate.assets)) {
    return null;
  }

  const assets: UpdateAssetInfo[] = [];
  for (const rawAsset of candidate.assets) {
    if (!rawAsset || typeof rawAsset !== 'object') {
      continue;
    }
    const item = rawAsset as Record<string, unknown>;
    const platform = item.platform as UpdateAssetPlatform;
    const arch = item.arch as UpdateAssetArch;
    const packageKind = item.packageKind as UpdatePackageKind;
    const fileName = typeof item.fileName === 'string' ? item.fileName.trim() : '';
    const size = typeof item.size === 'number' ? item.size : Number.NaN;
    const sha256 = normalizeSha256(item.sha256);

    if (
      !VALID_PLATFORMS.has(platform) ||
      !VALID_ARCHS.has(arch) ||
      !VALID_PACKAGE_KINDS.has(packageKind) ||
      !isSafeAssetFileName(fileName) ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      !sha256
    ) {
      continue;
    }

    assets.push({
      platform,
      arch,
      packageKind,
      fileName,
      size,
      sha256,
    });
  }

  return {
    schemaVersion: UPDATE_MANIFEST_SCHEMA_VERSION,
    version,
    tag,
    publishedAt,
    prerelease,
    releaseUrl,
    highlights,
    assets,
  };
};

/**
 * 依据运行环境变量与可执行文件目录特征识别当前安装形态（用于精准匹配安装包与安装方式）
 */
export const detectInstallFlavorFromEnv = (input: {
  isPackaged: boolean;
  platform: NodeJS.Platform;
  arch: string;
  execPath: string;
  isRosettaTranslated?: boolean;
  fileExists: (targetPath: string) => boolean;
}): UpdateInstallFlavor => {
  if (!input.isPackaged) {
    return 'dev';
  }

  if (input.platform === 'win32') {
    const uninstallerPath = join(dirname(input.execPath), WINDOWS_NSIS_UNINSTALLER_NAME);
    return input.fileExists(uninstallerPath) ? 'win-nsis' : 'win-portable';
  }

  if (input.platform === 'darwin') {
    if (input.arch === 'arm64' || input.isRosettaTranslated) {
      return 'mac-arm64';
    }
    return 'mac-x64';
  }

  return 'linux';
};

/**
 * 根据当前安装形态与底层平台架构从清单资产列表中选出最佳匹配产物
 *
 * @param assets 清单中所有可用产物。
 * @param flavor 当前识别出的安装形态。
 * @param platform 实际操作系统（主要在开发态用于推断目标平台）。
 * @param arch 实际 CPU 架构。
 */
export const selectAssetForFlavor = (
  assets: readonly UpdateAssetInfo[],
  flavor: UpdateInstallFlavor,
  platform: NodeJS.Platform,
  arch: string
): UpdateAssetInfo | null => {
  const findFirst = (
    targetPlatform: UpdateAssetPlatform,
    targetArch: UpdateAssetArch,
    preferredKinds: readonly UpdatePackageKind[]
  ): UpdateAssetInfo | null => {
    for (const kind of preferredKinds) {
      const hit = assets.find(
        (asset) => asset.platform === targetPlatform && asset.arch === targetArch && asset.packageKind === kind
      );
      if (hit) {
        return hit;
      }
    }
    return null;
  };

  if (flavor === 'win-nsis') {
    return findFirst('win32', 'x64', ['nsis', 'portable-zip']);
  }

  if (flavor === 'win-portable') {
    return findFirst('win32', 'x64', ['portable-zip', 'nsis']);
  }

  if (flavor === 'mac-arm64') {
    return findFirst('darwin', 'arm64', ['dmg', 'mac-zip']);
  }

  if (flavor === 'mac-x64') {
    return findFirst('darwin', 'x64', ['dmg', 'mac-zip']);
  }

  if (flavor === 'linux') {
    const targetArch: UpdateAssetArch = arch === 'arm64' ? 'arm64' : 'x64';
    return findFirst('linux', targetArch, ['appimage', 'deb']);
  }

  // 开发态按当前真实系统环境匹配首选产物，便于本地联调检查与下载流程。
  if (platform === 'win32') {
    return findFirst('win32', 'x64', ['nsis', 'portable-zip']);
  }
  if (platform === 'darwin') {
    const targetArch: UpdateAssetArch = arch === 'arm64' ? 'arm64' : 'x64';
    return findFirst('darwin', targetArch, ['dmg', 'mac-zip']);
  }
  return findFirst('linux', arch === 'arm64' ? 'arm64' : 'x64', ['appimage', 'deb']);
};

/**
 * 拼接可选自定义镜像加速前缀后的请求 URL
 *
 * @param targetUrl 官方原始 GitHub HTTPS 地址。
 * @param mirrorBaseUrl 校验后的 HTTPS 镜像前缀（为空时返回原地址）。
 */
export const applyMirrorPrefix = (targetUrl: string, mirrorBaseUrl: string): string => {
  const cleanMirror = mirrorBaseUrl.trim().replace(/\/+$/, '');
  if (!cleanMirror) {
    return targetUrl;
  }
  return `${cleanMirror}/${targetUrl}`;
};

/**
 * 构造静态更新清单 latest.json 的请求地址（开发态支持环境变量覆盖指向本地 Mock 服务）
 *
 * @param mirrorBaseUrl 用户配置的镜像前缀。
 * @param devManifestOverrideUrl 开发态显式指定的覆盖清单地址。
 */
export const buildManifestRequestUrl = (mirrorBaseUrl: string, devManifestOverrideUrl?: string): string => {
  const override = devManifestOverrideUrl?.trim();
  if (override) {
    return override;
  }
  return applyMirrorPrefix(UPDATE_GITHUB_LATEST_MANIFEST_URL, mirrorBaseUrl);
};

/**
 * 构造单个更新产物的下载地址（始终基于受信任公式拼接，不信任外部任意 URL）
 *
 * @param tag 清单中的 Release 标签名。
 * @param fileName 白名单校验后的纯文件名。
 * @param mirrorBaseUrl 用户配置的镜像前缀。
 * @param devManifestOverrideUrl 开发态覆盖清单地址（存在时按同目录相对路径推导本地 Mock 资产 URL）。
 */
export const buildAssetDownloadUrl = (
  tag: string,
  fileName: string,
  mirrorBaseUrl: string,
  devManifestOverrideUrl?: string
): string => {
  const override = devManifestOverrideUrl?.trim();
  if (override) {
    return new URL(encodeURIComponent(fileName), override).toString();
  }
  const officialUrl = `${UPDATE_GITHUB_RELEASES_BASE_URL}/download/${encodeURIComponent(tag)}/${encodeURIComponent(fileName)}`;
  return applyMirrorPrefix(officialUrl, mirrorBaseUrl);
};

/**
 * 从标准 SHA256SUMS.txt 文本中按文件名精确提取对应的 64 位小写 SHA-256 摘要
 *
 * @param content SHA256SUMS.txt 文本内容。
 * @param targetFileName 需要匹配的安装包纯文件名。
 */
export const parseSha256SumsText = (content: string, targetFileName: string): string | null => {
  const normalizedTarget = targetFileName.trim().toLowerCase();
  if (!normalizedTarget) {
    return null;
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line);
    if (!match) {
      continue;
    }
    const filePart = match[2].trim().replace(/^\.\//, '');
    const baseName = filePart.split(/[\\/]/).pop()?.toLowerCase() ?? '';
    if (baseName === normalizedTarget) {
      return match[1].toLowerCase();
    }
  }

  return null;
};
