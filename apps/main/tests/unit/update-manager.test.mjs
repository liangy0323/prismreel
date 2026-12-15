import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const { compareSemVer, isNewerSemVer, parseSemVer } = require('../../dist/core/update-semver.js');
const {
  buildAssetDownloadUrl,
  buildManifestRequestUrl,
  detectInstallFlavorFromEnv,
  isSafeAssetFileName,
  isTrustedReleasePageUrl,
  isTrustedUpdateUrl,
  normalizeMirrorBaseUrl,
  parseSha256SumsText,
  parseUpdateManifest,
  selectAssetForFlavor,
  WINDOWS_NSIS_UNINSTALLER_NAME,
} = require('../../dist/core/update-manifest.js');
const {
  cleanupStaleUpdateCache,
  computeFileSha256,
  createUpdateManager,
} = require('../../dist/core/update-runner.js');

const sha256Of = (buf) => createHash('sha256').update(buf).digest('hex');

const createByteStream = (buffer, chunkSize = 1024) =>
  new ReadableStream({
    start(controller) {
      for (let offset = 0; offset < buffer.byteLength; offset += chunkSize) {
        controller.enqueue(buffer.subarray(offset, offset + chunkSize));
      }
      controller.close();
    },
  });

const createMockResponse = ({ status = 200, headers = {}, text = '', body = null }) => {
  const normalizedHeaders = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    ok: status >= 200 && status < 300,
    getHeader: (name) => normalizedHeaders.get(name.toLowerCase()) ?? null,
    text: async () => text,
    body,
  };
};

describe('SemVer 版本比较（update-semver）', () => {
  it('正确解析并按 SemVer 2.0.0 规则比较正式版与预发布版', () => {
    assert.deepEqual(parseSemVer('v0.1.10'), { major: 0, minor: 1, patch: 10, prerelease: [] });
    assert.equal(isNewerSemVer('0.1.10', '0.1.2'), true);
    assert.equal(isNewerSemVer('0.1.2', '0.1.10'), false);
    assert.equal(isNewerSemVer('0.2.0', '0.2.0-rc.1'), true);
    assert.equal(isNewerSemVer('0.2.0-rc.1', '0.2.0-beta.2'), true);
    assert.equal(isNewerSemVer('0.2.0-beta.10', '0.2.0-beta.2'), true);
    assert.equal(compareSemVer('1.0.0', '1.0.0+build.123'), 0);
    assert.equal(parseSemVer('01.2.3'), null);
    assert.equal(isNewerSemVer('invalid', '0.1.1'), false);
  });
});

describe('更新清单校验、安装形态识别与安全白名单（update-manifest）', () => {
  it('拦截路径穿越与非法后缀，并严格校验自定义 HTTPS 镜像地址', () => {
    assert.equal(isSafeAssetFileName('PrismReel-0.1.2-win-x64-setup.exe'), true);
    assert.equal(isSafeAssetFileName('../evil.exe'), false);
    assert.equal(isSafeAssetFileName('dir/file.exe'), false);
    assert.equal(isSafeAssetFileName('script.bat'), false);

    assert.deepEqual(normalizeMirrorBaseUrl(''), { ok: true, value: '' });
    assert.deepEqual(normalizeMirrorBaseUrl('https://mirror.example.com/proxy/'), {
      ok: true,
      value: 'https://mirror.example.com/proxy',
    });
    assert.equal(normalizeMirrorBaseUrl('http://mirror.example.com').ok, false);
    assert.equal(normalizeMirrorBaseUrl('https://127.0.0.1:8080').ok, false);
    assert.equal(normalizeMirrorBaseUrl('https://192.168.1.5').ok, false);
    assert.equal(normalizeMirrorBaseUrl('https://user:pass@mirror.example.com').ok, false);

    assert.equal(isTrustedUpdateUrl('https://github.com/liangy0323/prismreel/releases/latest/download/latest.json'), true);
    assert.equal(isTrustedUpdateUrl('https://objects.githubusercontent.com/some/asset'), true);
    assert.equal(isTrustedUpdateUrl('https://evil.example.com/payload.exe'), false);
    assert.equal(
      isTrustedUpdateUrl('https://mirror.example.com/https://github.com/x', {
        mirrorBaseUrl: 'https://mirror.example.com',
      }),
      true
    );
    assert.equal(isTrustedReleasePageUrl('https://github.com/liangy0323/prismreel/releases/tag/v0.1.2'), true);
    assert.equal(isTrustedReleasePageUrl('https://github.com/other/repo/releases'), false);
  });

  it('精准识别 Windows 安装版/便携版、macOS ARM64/Rosetta/Intel 与开发态并匹配对应资产', () => {
    assert.equal(
      detectInstallFlavorFromEnv({
        isPackaged: false,
        platform: 'win32',
        arch: 'x64',
        execPath: 'C:\\app\\electron.exe',
        fileExists: () => true,
      }),
      'dev'
    );

    assert.equal(
      detectInstallFlavorFromEnv({
        isPackaged: true,
        platform: 'win32',
        arch: 'x64',
        execPath: 'D:\\Apps\\PrismReel\\PrismReel.exe',
        fileExists: (p) => p.endsWith(WINDOWS_NSIS_UNINSTALLER_NAME),
      }),
      'win-nsis'
    );

    assert.equal(
      detectInstallFlavorFromEnv({
        isPackaged: true,
        platform: 'win32',
        arch: 'x64',
        execPath: 'D:\\Portable\\PrismReel.exe',
        fileExists: () => false,
      }),
      'win-portable'
    );

    assert.equal(
      detectInstallFlavorFromEnv({
        isPackaged: true,
        platform: 'darwin',
        arch: 'x64',
        execPath: '/Applications/PrismReel.app/Contents/MacOS/PrismReel',
        isRosettaTranslated: true,
        fileExists: () => false,
      }),
      'mac-arm64'
    );

    const hash = 'a'.repeat(64);
    const assets = [
      { platform: 'win32', arch: 'x64', packageKind: 'nsis', fileName: 'PrismReel-0.1.2-win-x64-setup.exe', size: 100, sha256: hash },
      { platform: 'win32', arch: 'x64', packageKind: 'portable-zip', fileName: 'PrismReel-0.1.2-win-x64.zip', size: 95, sha256: hash },
      { platform: 'darwin', arch: 'arm64', packageKind: 'dmg', fileName: 'PrismReel-0.1.2-mac-arm64.dmg', size: 110, sha256: hash },
    ];

    assert.equal(selectAssetForFlavor(assets, 'win-nsis', 'win32', 'x64')?.packageKind, 'nsis');
    assert.equal(selectAssetForFlavor(assets, 'win-portable', 'win32', 'x64')?.packageKind, 'portable-zip');
    assert.equal(selectAssetForFlavor(assets, 'mac-arm64', 'darwin', 'arm64')?.packageKind, 'dmg');
  });

  it('正确构造镜像地址与解析 SHA256SUMS.txt 文本', () => {
    const hash = '0123456789abcdef'.repeat(4);
    assert.equal(
      buildManifestRequestUrl('https://mirror.example.com'),
      'https://mirror.example.com/https://github.com/liangy0323/prismreel/releases/latest/download/latest.json'
    );
    assert.equal(
      buildAssetDownloadUrl('v0.1.2', 'PrismReel-0.1.2-win-x64-setup.exe', ''),
      'https://github.com/liangy0323/prismreel/releases/download/v0.1.2/PrismReel-0.1.2-win-x64-setup.exe'
    );
    assert.equal(
      parseSha256SumsText(`${hash}  PrismReel-0.1.2-win-x64-setup.exe\n`, 'PrismReel-0.1.2-win-x64-setup.exe'),
      hash
    );

    // 合法域名不因 fc/fd 前缀被误杀，私网/回环与 IPv4-mapped IPv6 必须拦截
    assert.equal(normalizeMirrorBaseUrl('https://fc-mirror.example.com').ok, true);
    assert.equal(normalizeMirrorBaseUrl('https://fd-cdn.example.com').ok, true);
    assert.equal(normalizeMirrorBaseUrl('https://[::ffff:127.0.0.1]').ok, false);
    assert.equal(normalizeMirrorBaseUrl('https://[::ffff:7f00:1]').ok, false);
    assert.equal(normalizeMirrorBaseUrl('https://[::]').ok, false);
    assert.equal(normalizeMirrorBaseUrl('https://[fc00::1]').ok, false);
  });

  it('release-helper.mjs verify 强校验全部 5 个工作区 package.json 版本一致', () => {
    const tempWorkDir = mkdtempSync(join(tmpdir(), 'prismreel-release-verify-'));
    try {
      const writePkg = (relPath, version) => {
        const full = join(tempWorkDir, relPath);
        mkdirSync(join(full, '..'), { recursive: true });
        writeFileSync(full, JSON.stringify({ name: relPath, version }, null, 2));
      };
      writePkg('package.json', '0.1.3');
      writePkg('apps/main/package.json', '0.1.3');
      writePkg('apps/renderer/package.json', '0.1.3');
      writePkg('packages/preload/package.json', '0.1.3');
      writePkg('packages/shared/package.json', '0.1.2');

      const scriptPath = resolve(import.meta.dirname, '../../../../scripts/release-helper.mjs');
      const mismatched = spawnSync(process.execPath, [scriptPath, 'verify'], {
        cwd: tempWorkDir,
        env: { ...process.env, EVENT_NAME: 'push', REF_NAME: 'v0.1.3' },
        encoding: 'utf8',
      });
      assert.notEqual(mismatched.status, 0, '任一子包版本漂移必须导致 verify 失败');
      assert.match(mismatched.stderr + mismatched.stdout, /packages\/shared\/package\.json/);

      writePkg('packages/shared/package.json', '0.1.3');
      const aligned = spawnSync(process.execPath, [scriptPath, 'verify'], {
        cwd: tempWorkDir,
        env: { ...process.env, EVENT_NAME: 'push', REF_NAME: 'v0.1.3' },
        encoding: 'utf8',
      });
      assert.equal(aligned.status, 0, `5 包版本一致时 verify 应通过: ${aligned.stderr}`);
    } finally {
      rmSync(tempWorkDir, { recursive: true, force: true });
    }
  });

  it('release-helper.mjs prepare-notes 生成的 latest.json 能被主进程 parseUpdateManifest 无损解析', () => {
    const tempWorkDir = mkdtempSync(join(tmpdir(), 'prismreel-release-helper-'));
    try {
      const stageDir = join(tempWorkDir, 'release-assets');
      mkdirSync(stageDir, { recursive: true });
      writeFileSync(join(stageDir, 'PrismReel-0.1.2-win-x64-setup.exe'), Buffer.from('win-nsis-demo'));
      writeFileSync(join(stageDir, 'PrismReel-0.1.2-win-x64.zip'), Buffer.from('win-zip-demo'));
      writeFileSync(join(stageDir, 'PrismReel-0.1.2-mac-arm64.dmg'), Buffer.from('mac-dmg-demo'));

      const scriptPath = resolve(import.meta.dirname, '../../../../scripts/release-helper.mjs');
      const run = spawnSync(process.execPath, [scriptPath, 'prepare-notes'], {
        cwd: tempWorkDir,
        env: {
          ...process.env,
          RELEASE_VERSION: '0.1.2',
          RELEASE_TAG: 'v0.1.2',
          RELEASE_PRERELEASE: 'false',
          RELEASE_HIGHLIGHTS: '- 新增本地受控更新机制\n- 支持 SHA-256 离线包核验',
        },
        encoding: 'utf8',
      });
      assert.equal(run.status, 0, run.stderr);

      const rawManifest = JSON.parse(readFileSync(join(stageDir, 'latest.json'), 'utf8'));
      const parsed = parseUpdateManifest(rawManifest);
      assert.ok(parsed);
      assert.equal(parsed.version, '0.1.2');
      assert.equal(parsed.tag, 'v0.1.2');
      assert.equal(parsed.assets.length, 3);
      assert.deepEqual(parsed.highlights, ['新增本地受控更新机制', '支持 SHA-256 离线包核验']);
    } finally {
      rmSync(tempWorkDir, { recursive: true, force: true });
    }
  });
});

describe('本地受控更新状态机（update-runner）', () => {
  it('完成检查 → 下载 → SHA-256 校验 → 缓存复用 → 活跃导出拦截 → 安全安装全链路', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'prismreel-update-flow-'));
    try {
      const payload = Buffer.from('PrismReel Installer Binary Payload 0.1.2 '.repeat(256));
      const payloadHash = sha256Of(payload);
      const manifest = {
        schemaVersion: 1,
        version: '0.1.2',
        tag: 'v0.1.2',
        publishedAt: '2026-12-10T00:00:00.000Z',
        prerelease: false,
        releaseUrl: 'https://github.com/liangy0323/prismreel/releases/tag/v0.1.2',
        highlights: ['支持本地受控更新与断点续传'],
        assets: [
          {
            platform: 'win32',
            arch: 'x64',
            packageKind: 'nsis',
            fileName: 'PrismReel-0.1.2-win-x64-setup.exe',
            size: payload.byteLength,
            sha256: payloadHash,
          },
        ],
      };

      let storedPrefs = {
        autoCheck: true,
        includePrerelease: false,
        skippedVersion: '',
        mirrorBaseUrl: '',
        lastCheckedAt: 0,
      };
      let exporting = true;
      let launchedRecord = null;
      let assetFetchCount = 0;
      const stateHistory = [];

      const manager = createUpdateManager({
        currentVersion: '0.1.1',
        platform: 'win32',
        arch: 'x64',
        installFlavor: 'win-nsis',
        isRosettaTranslated: false,
        updatesRootDir: join(tempRoot, 'updates'),
        readPreferences: () => storedPrefs,
        persistPreferences: (next) => {
          storedPrefs = next;
        },
        emitStateChanged: (next) => {
          stateHistory.push(next.status);
        },
        hasActiveExport: () => exporting,
        fetchUrl: async (url) => {
          if (url.endsWith('latest.json')) {
            return createMockResponse({ status: 200, text: JSON.stringify(manifest) });
          }
          assetFetchCount += 1;
          return createMockResponse({ status: 200, body: createByteStream(payload, 512) });
        },
        getAvailableDiskBytes: async () => 500 * 1024 * 1024,
        launchLocalPackage: async (record) => {
          launchedRecord = record;
          return { ok: true, mode: 'launched-installer', message: '已启动安装程序。' };
        },
        openExternalReleaseUrl: async () => true,
        revealLocalFile: async () => true,
        pickLocalPackageFile: async () => null,
      });

      const checked = await manager.checkForUpdates({ manual: true });
      assert.equal(checked.status, 'available');
      assert.equal(checked.release?.version, '0.1.2');

      const downloaded = await manager.downloadUpdate();
      assert.equal(downloaded.status, 'ready');
      assert.equal(downloaded.downloadedSha256, payloadHash);
      assert.equal(assetFetchCount, 1);

      // 再次检查更新应直接复用本地已通过校验的缓存文件，无需重复下载。
      const rechecked = await manager.checkForUpdates({ manual: true });
      assert.equal(rechecked.status, 'ready');

      // 活跃视频导出进行中必须拦截安装退出。
      const blockedInstall = await manager.installUpdate();
      assert.equal(blockedInstall.ok, false);
      assert.equal(blockedInstall.code, 'EXPORT_IN_PROGRESS');
      assert.equal(launchedRecord, null);

      // 导出结束后放行安装。
      exporting = false;
      const okInstall = await manager.installUpdate();
      assert.equal(okInstall.ok, true);
      assert.equal(okInstall.mode, 'launched-installer');
      assert.equal(launchedRecord?.sha256, payloadHash);
      assert.ok(stateHistory.includes('downloading'));
      assert.ok(stateHistory.includes('verifying'));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('支持 Range 断点续传，并在 SHA-256 篡改时立刻删除损坏分片拒绝安装', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'prismreel-update-resume-'));
    try {
      const updatesDir = join(tempRoot, 'updates');
      const payload = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(64));
      const payloadHash = sha256Of(payload);
      const half = Math.floor(payload.byteLength / 2);

      // 预置前半截 .part 分片，验证断点续传 Range 请求与全量 SHA-256 核验。
      const tmpDir = join(updatesDir, '.tmp');
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(join(tmpDir, '0.2.0-PrismReel-0.2.0-win-x64-setup.exe.part'), payload.subarray(0, half));

      const manifest = {
        schemaVersion: 1,
        version: '0.2.0',
        tag: 'v0.2.0',
        publishedAt: '2026-12-10T00:00:00.000Z',
        prerelease: false,
        releaseUrl: 'https://github.com/liangy0323/prismreel/releases/tag/v0.2.0',
        highlights: [],
        assets: [
          {
            platform: 'win32',
            arch: 'x64',
            packageKind: 'nsis',
            fileName: 'PrismReel-0.2.0-win-x64-setup.exe',
            size: payload.byteLength,
            sha256: payloadHash,
          },
        ],
      };

      let observedRangeHeader = '';
      let corruptMode = false;

      const manager = createUpdateManager({
        currentVersion: '0.1.1',
        platform: 'win32',
        arch: 'x64',
        installFlavor: 'win-nsis',
        isRosettaTranslated: false,
        updatesRootDir: updatesDir,
        readPreferences: () => ({
          autoCheck: true,
          includePrerelease: false,
          skippedVersion: '',
          mirrorBaseUrl: '',
          lastCheckedAt: 0,
        }),
        persistPreferences: () => undefined,
        emitStateChanged: () => undefined,
        hasActiveExport: () => false,
        fetchUrl: async (url, options) => {
          if (url.endsWith('latest.json')) {
            return createMockResponse({ status: 200, text: JSON.stringify(manifest) });
          }
          observedRangeHeader = options.headers?.Range ?? '';
          if (corruptMode) {
            return createMockResponse({ status: 200, body: createByteStream(Buffer.from('corrupted-data')) });
          }
          return createMockResponse({
            status: 206,
            body: createByteStream(payload.subarray(half), 256),
          });
        },
        getAvailableDiskBytes: async () => 500 * 1024 * 1024,
        launchLocalPackage: async () => ({ ok: true, mode: 'launched-installer', message: 'ok' }),
        openExternalReleaseUrl: async () => true,
        revealLocalFile: async () => true,
        pickLocalPackageFile: async () => null,
      });

      await manager.checkForUpdates({ manual: true });
      const resumed = await manager.downloadUpdate();
      assert.equal(observedRangeHeader, `bytes=${half}-`);
      assert.equal(resumed.status, 'ready');
      assert.equal(await computeFileSha256(join(updatesDir, '0.2.0', 'PrismReel-0.2.0-win-x64-setup.exe')), payloadHash);

      // 清理缓存后切换为损坏数据，确认触发 CHECKSUM_MISMATCH 且自动清理损坏分片。
      await manager.clearCache();
      corruptMode = true;
      const failed = await manager.downloadUpdate();
      assert.equal(failed.status, 'error');
      assert.equal(failed.errorCode, 'CHECKSUM_MISMATCH');
      assert.equal(existsSync(join(tmpDir, '0.2.0-PrismReel-0.2.0-win-x64-setup.exe.part')), false);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('磁盘空间不足提前拦截，且离线安装包经同目录 SHA256SUMS.txt 核验通过后允许安装', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'prismreel-update-local-'));
    try {
      const localDir = join(tempRoot, 'downloads');
      mkdirSync(localDir, { recursive: true });
      const localBin = Buffer.from('Offline Verified Installer Bytes');
      const localHash = sha256Of(localBin);
      const localFilePath = join(localDir, 'PrismReel-0.1.3-win-x64-setup.exe');
      writeFileSync(localFilePath, localBin);
      writeFileSync(join(localDir, 'SHA256SUMS.txt'), `${localHash}  PrismReel-0.1.3-win-x64-setup.exe\n`);

      const manifest = {
        schemaVersion: 1,
        version: '0.1.3',
        tag: 'v0.1.3',
        publishedAt: '2026-12-10T00:00:00.000Z',
        prerelease: false,
        releaseUrl: 'https://github.com/liangy0323/prismreel/releases/tag/v0.1.3',
        highlights: [],
        assets: [
          {
            platform: 'win32',
            arch: 'x64',
            packageKind: 'nsis',
            fileName: 'PrismReel-0.1.3-win-x64-setup.exe',
            size: 50 * 1024 * 1024,
            sha256: localHash,
          },
        ],
      };

      const manager = createUpdateManager({
        currentVersion: '0.1.1',
        platform: 'win32',
        arch: 'x64',
        installFlavor: 'dev',
        isRosettaTranslated: false,
        updatesRootDir: join(tempRoot, 'updates'),
        readPreferences: () => ({
          autoCheck: true,
          includePrerelease: false,
          skippedVersion: '',
          mirrorBaseUrl: '',
          lastCheckedAt: 0,
        }),
        persistPreferences: () => undefined,
        emitStateChanged: () => undefined,
        hasActiveExport: () => false,
        fetchUrl: async () => createMockResponse({ status: 200, text: JSON.stringify(manifest) }),
        getAvailableDiskBytes: async () => 10 * 1024 * 1024,
        launchLocalPackage: async () => ({ ok: true, mode: 'launched-installer', message: 'ok' }),
        openExternalReleaseUrl: async () => true,
        revealLocalFile: async () => true,
        pickLocalPackageFile: async () => localFilePath,
      });

      await manager.checkForUpdates({ manual: true });
      const lowDisk = await manager.downloadUpdate();
      assert.equal(lowDisk.status, 'error');
      assert.equal(lowDisk.errorCode, 'DISK_SPACE_LOW');

      // 离线本地包校验：自动比对通过后进入 ready，但开发态禁止真正执行安装替换。
      const mismatch = await manager.verifyLocalFile({ expectedSha256: 'f'.repeat(64) });
      assert.equal(mismatch.matched, false);
      assert.equal(mismatch.readyForInstall, false);

      const verified = await manager.verifyLocalFile();
      assert.equal(verified.matched, true);
      assert.equal(verified.readyForInstall, true);
      assert.equal(manager.getState().status, 'ready');
      assert.equal(manager.getState().isLocalManualPackage, true);

      const devBlocked = await manager.installUpdate();
      assert.equal(devBlocked.ok, false);
      assert.equal(devBlocked.code, 'DEV_MODE_UNSUPPORTED');
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('过期缓存自动回收仅删除 <= 当前版本目录与超时 .part，保留更新版本缓存', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'prismreel-update-gc-'));
    try {
      const updatesDir = join(tempRoot, 'updates');
      const oldDir = join(updatesDir, '0.1.0');
      const currentDir = join(updatesDir, '0.1.1');
      const futureDir = join(updatesDir, '0.1.2');
      const tmpDir = join(updatesDir, '.tmp');
      mkdirSync(oldDir, { recursive: true });
      mkdirSync(currentDir, { recursive: true });
      mkdirSync(futureDir, { recursive: true });
      mkdirSync(tmpDir, { recursive: true });

      writeFileSync(join(oldDir, 'old.exe'), Buffer.alloc(1024));
      writeFileSync(join(currentDir, 'cur.exe'), Buffer.alloc(1024));
      writeFileSync(join(futureDir, 'next.exe'), Buffer.alloc(2048));

      const stalePart = join(tmpDir, 'stale.part');
      const freshPart = join(tmpDir, 'fresh.part');
      writeFileSync(stalePart, Buffer.alloc(512));
      writeFileSync(freshPart, Buffer.alloc(512));

      const nowMs = Date.now();
      const tenDaysAgo = new Date(nowMs - 10 * 24 * 60 * 60 * 1000);
      utimesSync(stalePart, tenDaysAgo, tenDaysAgo);

      const result = await cleanupStaleUpdateCache(updatesDir, '0.1.1', nowMs);
      assert.equal(existsSync(oldDir), false);
      assert.equal(existsSync(currentDir), false);
      assert.equal(existsSync(stalePart), false);
      assert.equal(existsSync(futureDir), true);
      assert.equal(existsSync(freshPart), true);
      assert.equal(result.freedBytes, 2560);
      assert.equal(result.cacheBytes, 2560);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('线上最新 Release 尚未携带 latest.json 返回 404 时平滑降级并正确识别已是最新版本', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'prismreel-update-legacy-'));
    try {
      const manager = createUpdateManager({
        currentVersion: '0.1.1',
        platform: 'win32',
        arch: 'x64',
        installFlavor: 'dev',
        isRosettaTranslated: false,
        updatesRootDir: join(tempRoot, 'updates'),
        readPreferences: () => ({
          autoCheck: true,
          includePrerelease: false,
          skippedVersion: '',
          mirrorBaseUrl: '',
          lastCheckedAt: 0,
        }),
        persistPreferences: () => undefined,
        emitStateChanged: () => undefined,
        hasActiveExport: () => false,
        fetchUrl: async (url) => {
          if (url.endsWith('latest.json')) {
            return createMockResponse({ status: 404, text: 'Not Found' });
          }
          return createMockResponse({
            status: 200,
            text: JSON.stringify({
              tag_name: 'v0.1.1',
              published_at: '2026-12-09T00:00:00Z',
              prerelease: false,
              html_url: 'https://github.com/liangy0323/prismreel/releases/tag/v0.1.1',
            }),
          });
        },
        getAvailableDiskBytes: async () => 500 * 1024 * 1024,
        launchLocalPackage: async () => ({ ok: true, mode: 'launched-installer', message: 'ok' }),
        openExternalReleaseUrl: async () => true,
        revealLocalFile: async () => true,
        pickLocalPackageFile: async () => null,
      });

      const checked = await manager.checkForUpdates({ manual: true });
      assert.equal(checked.status, 'up-to-date');
      assert.equal(checked.errorCode, null);
      assert.ok(checked.message.includes('v0.1.1'));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('下载流超出清单声明大小时立即中止写入；并发 downloadUpdate 与 installUpdate 均受单飞锁保护', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'prismreel-update-guards-'));
    try {
      const payload = Buffer.from('VALID-INSTALLER-PAYLOAD-1234567890');
      const payloadHash = sha256Of(payload);
      const manifest = {
        schemaVersion: 1,
        version: '0.1.3',
        tag: 'v0.1.3',
        publishedAt: '2026-12-10T00:00:00.000Z',
        prerelease: false,
        releaseUrl: 'https://github.com/liangy0323/prismreel/releases/tag/v0.1.3',
        highlights: [],
        assets: [
          {
            platform: 'win32',
            arch: 'x64',
            packageKind: 'nsis',
            fileName: 'PrismReel-0.1.3-win-x64-setup.exe',
            size: payload.byteLength,
            sha256: payloadHash,
          },
        ],
      };

      let oversizeMode = true;
      let downloadFetchCount = 0;
      let releaseLaunch = () => undefined;
      const launchGate = new Promise((resolve) => {
        releaseLaunch = resolve;
      });
      let launchCount = 0;

      const manager = createUpdateManager({
        currentVersion: '0.1.2',
        platform: 'win32',
        arch: 'x64',
        installFlavor: 'nsis',
        isRosettaTranslated: false,
        updatesRootDir: join(tempRoot, 'updates'),
        readPreferences: () => ({
          autoCheck: true,
          includePrerelease: false,
          skippedVersion: '',
          mirrorBaseUrl: '',
          lastCheckedAt: 0,
        }),
        persistPreferences: () => undefined,
        emitStateChanged: () => undefined,
        hasActiveExport: () => false,
        fetchUrl: async (url) => {
          if (url.endsWith('latest.json')) {
            return createMockResponse({ status: 200, text: JSON.stringify(manifest) });
          }
          downloadFetchCount += 1;
          if (oversizeMode) {
            return createMockResponse({
              status: 200,
              body: createByteStream(Buffer.concat([payload, Buffer.from('EXTRA-BYTES')])),
            });
          }
          return createMockResponse({ status: 200, body: createByteStream(payload) });
        },
        getAvailableDiskBytes: async () => 500 * 1024 * 1024,
        launchLocalPackage: async () => {
          launchCount += 1;
          await launchGate;
          return { ok: true, mode: 'launched-installer', message: '已启动安装器' };
        },
        openExternalReleaseUrl: async () => true,
        revealLocalFile: async () => true,
        pickLocalPackageFile: async () => null,
      });

      await manager.checkForUpdates({ manual: true });

      // 1. 超出清单声明体积的响应流必须中止报错
      const oversized = await manager.downloadUpdate();
      assert.equal(oversized.status, 'error');
      assert.match(oversized.message, /超出/);

      // 2. 并发两次 downloadUpdate 仅触发一次下载请求
      oversizeMode = false;
      downloadFetchCount = 0;
      const [d1, d2] = await Promise.all([manager.downloadUpdate(), manager.downloadUpdate()]);
      assert.equal(downloadFetchCount, 1);
      assert.equal(d1.status, 'ready');
      assert.equal(d2.status, 'ready');

      // 3. 并发两次 installUpdate，第二次被单飞锁拦截，不会重复唤起安装器
      const firstInstall = manager.installUpdate();
      const secondInstall = await manager.installUpdate();
      assert.equal(secondInstall.ok, false);
      assert.match(secondInstall.message, /重复/);
      releaseLaunch();
      const firstResult = await firstInstall;
      assert.equal(firstResult.ok, true);
      assert.equal(launchCount, 1);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('同目录 SHA256SUMS.txt 离线核验文案明确标注本地校验文件而非官方一致', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'prismreel-update-local-msg-'));
    try {
      const localDir = join(tempRoot, 'downloads');
      mkdirSync(localDir, { recursive: true });
      const localBin = Buffer.from('Local Installer Bytes');
      const localHash = sha256Of(localBin);
      const localFilePath = join(localDir, 'PrismReel-0.1.3-win-x64-setup.exe');
      writeFileSync(localFilePath, localBin);
      writeFileSync(join(localDir, 'SHA256SUMS.txt'), `${localHash}  PrismReel-0.1.3-win-x64-setup.exe\n`);

      const manager = createUpdateManager({
        currentVersion: '0.1.2',
        platform: 'win32',
        arch: 'x64',
        installFlavor: 'dev',
        isRosettaTranslated: false,
        updatesRootDir: join(tempRoot, 'updates'),
        readPreferences: () => ({
          autoCheck: true,
          includePrerelease: false,
          skippedVersion: '',
          mirrorBaseUrl: '',
          lastCheckedAt: 0,
        }),
        persistPreferences: () => undefined,
        emitStateChanged: () => undefined,
        hasActiveExport: () => false,
        fetchUrl: async () => createMockResponse({ status: 404, text: 'Not Found' }),
        getAvailableDiskBytes: async () => 500 * 1024 * 1024,
        launchLocalPackage: async () => ({ ok: true, mode: 'launched-installer', message: 'ok' }),
        openExternalReleaseUrl: async () => true,
        revealLocalFile: async () => true,
        pickLocalPackageFile: async () => localFilePath,
      });

      const verified = await manager.verifyLocalFile();
      assert.equal(verified.matched, true);
      assert.equal(verified.expectedSource, 'checksum-file');
      assert.ok(verified.message.includes('同目录 SHA256SUMS.txt'));
      assert.equal(verified.message.includes('与官方一致'), false);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
