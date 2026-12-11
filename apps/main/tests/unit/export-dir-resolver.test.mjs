import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const {
  EXPORT_DOWNLOAD_FOLDER_NAME,
  ensureDirectoryWritable,
  resolvePlatformDefaultExportDir,
} = require('../../dist/core/export-dir-resolver.js');

describe('跨平台默认导出目录解析器（export-dir-resolver）', () => {
  it('Windows 存在且可写 D 盘时优先落地至 D:\\prismreel-download', () => {
    const dir = resolvePlatformDefaultExportDir({
      platform: 'win32',
      pathExists: (target) => target === 'D:\\',
      ensureWritable: (target) => target === `D:\\${EXPORT_DOWNLOAD_FOLDER_NAME}`,
      downloadsDir: 'C:\\Users\\Demo\\Downloads',
      videosDir: 'C:\\Users\\Demo\\Videos',
      desktopDir: 'C:\\Users\\Demo\\Desktop',
    });

    assert.equal(dir, 'D:\\prismreel-download');
  });

  it('Windows 缺少 D 盘或 D 盘只读时平滑降级至系统 Videos / Downloads 目录', () => {
    const noDDrive = resolvePlatformDefaultExportDir({
      platform: 'win32',
      pathExists: () => false,
      ensureWritable: () => true,
      downloadsDir: 'C:\\Users\\Demo\\Downloads',
      videosDir: 'C:\\Users\\Demo\\Videos',
      desktopDir: 'C:\\Users\\Demo\\Desktop',
    });
    assert.equal(noDDrive, 'C:\\Users\\Demo\\Videos\\prismreel-download');

    const readOnlyDDrive = resolvePlatformDefaultExportDir({
      platform: 'win32',
      pathExists: (target) => target === 'D:\\',
      ensureWritable: (target) => !target.startsWith('D:\\'),
      downloadsDir: 'C:\\Users\\Demo\\Downloads',
      videosDir: 'C:\\Users\\Demo\\Videos',
      desktopDir: 'C:\\Users\\Demo\\Desktop',
    });
    assert.equal(readOnlyDDrive, 'C:\\Users\\Demo\\Videos\\prismreel-download');
  });

  it('macOS (darwin) 与 Linux 优先使用 Downloads/prismreel-download 并支持逐级回退', () => {
    const macDir = resolvePlatformDefaultExportDir({
      platform: 'darwin',
      pathExists: () => false,
      ensureWritable: () => true,
      downloadsDir: '/Users/demo/Downloads',
      videosDir: '/Users/demo/Movies',
      desktopDir: '/Users/demo/Desktop',
    });
    assert.ok(macDir.endsWith(join('Users', 'demo', 'Downloads', EXPORT_DOWNLOAD_FOLDER_NAME)));

    const macFallback = resolvePlatformDefaultExportDir({
      platform: 'darwin',
      pathExists: () => false,
      ensureWritable: (target) => !target.includes('Downloads'),
      downloadsDir: '/Users/demo/Downloads',
      videosDir: '/Users/demo/Movies',
      desktopDir: '/Users/demo/Desktop',
    });
    assert.ok(macFallback.endsWith(join('Users', 'demo', 'Movies', EXPORT_DOWNLOAD_FOLDER_NAME)));

    const linuxDir = resolvePlatformDefaultExportDir({
      platform: 'linux',
      pathExists: () => false,
      ensureWritable: () => true,
      downloadsDir: '/home/demo/Downloads',
      videosDir: '/home/demo/Videos',
      desktopDir: '/home/demo/Desktop',
    });
    assert.ok(linuxDir.endsWith(join('home', 'demo', 'Downloads', EXPORT_DOWNLOAD_FOLDER_NAME)));
  });

  it('ensureDirectoryWritable 真实创建并验证临时目录写权限，同时拒绝空路径或相对路径', () => {
    assert.equal(ensureDirectoryWritable(''), false);
    assert.equal(ensureDirectoryWritable('relative/path'), false);

    const tempRoot = mkdtempSync(join(tmpdir(), 'prismreel-export-dir-'));
    try {
      const nestedTarget = join(tempRoot, EXPORT_DOWNLOAD_FOLDER_NAME);
      assert.equal(ensureDirectoryWritable(nestedTarget), true);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
