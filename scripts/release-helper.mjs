import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const ALLOWED_ASSET_EXTENSIONS = new Set(['.exe', '.dmg', '.zip']);
const UPDATE_MANIFEST_SCHEMA_VERSION = 1;
const GITHUB_RELEASES_BASE_URL = 'https://github.com/liangy0323/prismreel/releases';

/**
 * 按安装包命名约定解析目标操作系统、CPU 架构与安装包形态，供生成 latest.json 使用。
 *
 * @param {string} fileName 已汇集到 release-assets 中的产物文件名。
 * @returns {{ platform: string, arch: string, packageKind: string } | null} 匹配成功时返回分类元数据，无法识别时返回 null。
 */
function classifyReleaseAsset(fileName) {
  const lower = fileName.toLowerCase();
  const arch = lower.includes('-arm64') ? 'arm64' : 'x64';

  if (lower.includes('-win-')) {
    if (lower.endsWith('-setup.exe') || lower.endsWith('.exe')) {
      return { platform: 'win32', arch, packageKind: 'nsis' };
    }
    if (lower.endsWith('.zip')) {
      return { platform: 'win32', arch, packageKind: 'portable-zip' };
    }
  }

  if (lower.includes('-mac-')) {
    if (lower.endsWith('.dmg')) {
      return { platform: 'darwin', arch, packageKind: 'dmg' };
    }
    if (lower.endsWith('.zip')) {
      return { platform: 'darwin', arch, packageKind: 'mac-zip' };
    }
  }

  if (lower.includes('-linux-')) {
    if (lower.endsWith('.appimage')) {
      return { platform: 'linux', arch, packageKind: 'appimage' };
    }
    if (lower.endsWith('.deb')) {
      return { platform: 'linux', arch, packageKind: 'deb' };
    }
  }

  return null;
}

/**
 * 解析环境变量传入的更新要点（支持按换行符分隔多条，并自动去除前置列表符号）。
 *
 * @param {string | undefined} rawHighlights 环境变量 RELEASE_HIGHLIGHTS 原始文本。
 * @returns {string[]} 清洗后的纯文本要点数组。
 */
function parseReleaseHighlights(rawHighlights) {
  if (!rawHighlights) return [];
  return rawHighlights
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\s]+/, '').trim())
    .filter(Boolean)
    .slice(0, 12);
}

const WORKSPACE_PACKAGE_FILES = [
  'package.json',
  'apps/main/package.json',
  'apps/renderer/package.json',
  'packages/preload/package.json',
  'packages/shared/package.json',
];

/**
 * 校验发版标签与全仓 5 个工作区 package.json 版本号一致性，并将解析结果输出到 GitHub Actions `GITHUB_OUTPUT`。
 */
function verifyReleaseMetadata() {
  const pkgVersions = WORKSPACE_PACKAGE_FILES.map((filePath) => {
    const parsed = JSON.parse(readFileSync(resolve(filePath), 'utf8'));
    return { filePath, version: String(parsed.version ?? '').trim() };
  });

  const pkgVersion = pkgVersions[0]?.version ?? '';
  if (!pkgVersion) {
    throw new Error('package.json 缺少有效的 version 字段。');
  }

  const mismatched = pkgVersions.filter((entry) => entry.version !== pkgVersion);
  if (mismatched.length > 0) {
    const detail = mismatched.map((entry) => `${entry.filePath} (${entry.version || '空'})`).join('、');
    throw new Error(`版本号不一致：package.json (${pkgVersion}) != ${detail}`);
  }

  const eventName = process.env.EVENT_NAME ?? '';
  const rawTag =
    eventName === 'workflow_dispatch'
      ? (process.env.INPUT_TAG || `v${pkgVersion}`).trim()
      : (process.env.REF_NAME || `v${pkgVersion}`).trim();

  if (!rawTag.startsWith('v')) {
    throw new Error(`发布标签必须以 v 开头，当前为：${rawTag}`);
  }

  const tagVersion = rawTag.slice(1);
  if (tagVersion !== pkgVersion) {
    throw new Error(`标签版本 (${tagVersion}) 与 package.json 版本 (${pkgVersion}) 不一致，请先同步版本号再发版。`);
  }

  const prerelease = tagVersion.includes('-');
  const draft = eventName === 'workflow_dispatch' && process.env.INPUT_DRAFT === 'true';

  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    const lines = [`tag=${rawTag}`, `version=${pkgVersion}`, `prerelease=${prerelease}`, `draft=${draft}`].join('\n');
    appendFileSync(outputPath, `${lines}\n`, 'utf8');
  }

  console.log('Release metadata verified:', { tag: rawTag, version: pkgVersion, prerelease, draft });
}

/**
 * 从 `release/` 中筛选用户可直接下载的安装包（.exe / .dmg / .zip）并拷贝到 `release-assets/`。
 */
function stageReleaseArtifacts() {
  const releaseDir = resolve('release');
  const stageDir = resolve('release-assets');
  mkdirSync(stageDir, { recursive: true });

  const entries = readdirSync(releaseDir, { withFileTypes: true });
  const staged = [];

  for (const entry of entries) {
    if (!entry.isFile() || entry.name.includes('__uninstaller')) {
      continue;
    }
    const ext = extname(entry.name).toLowerCase();
    if (!ALLOWED_ASSET_EXTENSIONS.has(ext)) {
      continue;
    }
    const src = join(releaseDir, entry.name);
    const dest = join(stageDir, entry.name);
    copyFileSync(src, dest);
    const sizeMb = (statSync(dest).size / (1024 * 1024)).toFixed(1);
    staged.push(`${entry.name} (${sizeMb} MB)`);
  }

  if (staged.length === 0) {
    throw new Error('release/ 目录下未找到任何可发布的 .exe / .dmg / .zip 安装包产物。');
  }

  console.log('Staged release assets:\n - ' + staged.join('\n - '));
}

/**
 * 为已汇集的跨平台安装包生成 `SHA256SUMS.txt`、更新清单 `latest.json` 与 Release 下载说明正文 `release-body.md`。
 */
function prepareReleaseNotes() {
  const stageDir = resolve('release-assets');
  const version = (process.env.RELEASE_VERSION || JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version)
    .toString()
    .trim();
  const tag = (process.env.RELEASE_TAG || `v${version}`).toString().trim();
  const prerelease = process.env.RELEASE_PRERELEASE === 'true' || version.includes('-');
  const highlights = parseReleaseHighlights(process.env.RELEASE_HIGHLIGHTS);

  const files = readdirSync(stageDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && ALLOWED_ASSET_EXTENSIONS.has(extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (files.length === 0) {
    throw new Error('release-assets/ 目录下没有任何平台安装包，无法发布 Release。');
  }

  const checksumLines = [];
  const manifestAssets = [];

  for (const fileName of files) {
    const filePath = join(stageDir, fileName);
    const content = readFileSync(filePath);
    const hash = createHash('sha256').update(content).digest('hex');
    checksumLines.push(`${hash}  ${fileName}`);

    const classified = classifyReleaseAsset(fileName);
    if (classified) {
      manifestAssets.push({
        platform: classified.platform,
        arch: classified.arch,
        packageKind: classified.packageKind,
        fileName,
        size: content.byteLength,
        sha256: hash,
      });
    }
  }

  writeFileSync(join(stageDir, 'SHA256SUMS.txt'), `${checksumLines.join('\n')}\n`, 'utf8');

  const manifest = {
    schemaVersion: UPDATE_MANIFEST_SCHEMA_VERSION,
    version,
    tag,
    publishedAt: new Date().toISOString(),
    prerelease,
    releaseUrl: `${GITHUB_RELEASES_BASE_URL}/tag/${tag}`,
    highlights,
    assets: manifestAssets,
  };
  writeFileSync(join(stageDir, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const releaseBody = [
    '### 安装包说明 · Downloads',
    '',
    '| 平台 | 架构 | 推荐文件 |',
    '| --- | --- | --- |',
    `| **Windows** | x64 | \`PrismReel-${version}-win-x64-setup.exe\`（安装版） / \`PrismReel-${version}-win-x64.zip\`（免安装便携版） |`,
    `| **macOS** | Apple Silicon (M1–M4) | \`PrismReel-${version}-mac-arm64.dmg\` / \`.zip\` |`,
    `| **macOS** | Intel (x64) | \`PrismReel-${version}-mac-x64.dmg\` / \`.zip\` |`,
    '',
    `FFmpeg 许可证与源码 / License and source: [分发说明 / Distribution notes](https://github.com/liangy0323/prismreel/blob/${tag}/docs/ffmpeg.md)。本次构建的版本、许可证和源码入口见各平台 \`FFmpeg-*.md\` 发行附件。`,
    '',
    '> **开源未签名客户端首次运行提示**',
    '> - **Windows**：若弹出 SmartScreen 提示，点击「更多信息」→「仍要运行」即可。',
    '> - **macOS**：将 `PrismReel.app` 拖入「应用程序」后，若提示「已损坏」或「无法验证开发者」，在终端执行 `xattr -cr /Applications/PrismReel.app` 后重新打开即可。',
    '',
    '---',
    '',
  ].join('\n');

  writeFileSync(resolve('release-body.md'), releaseBody, 'utf8');
  console.log('Generated SHA256SUMS.txt:\n' + checksumLines.join('\n'));
  console.log(`Generated latest.json with ${manifestAssets.length} platform asset(s) for ${tag}.`);
}

const command = process.argv[2];

try {
  if (command === 'verify') {
    verifyReleaseMetadata();
  } else if (command === 'stage') {
    stageReleaseArtifacts();
  } else if (command === 'prepare-notes') {
    prepareReleaseNotes();
  } else {
    throw new Error('用法：node scripts/release-helper.mjs <verify|stage|prepare-notes>');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
