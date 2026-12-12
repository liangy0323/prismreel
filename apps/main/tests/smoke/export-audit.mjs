import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../../..');
const require = createRequire(import.meta.url);

/** 从随包 FFmpeg 解码首帧，逐象限核对通道与垂直朝向，再确认成品音轨可解码。 */
const verifyDecoded = (binary, movie, size) => {
  const raw = execFileSync(
    binary,
    ['-v', 'error', '-i', movie, '-map', '0:v:0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { windowsHide: true }
  );
  assert.equal(raw.length, size * size * 3);
  const colors = [];
  for (const [fx, fy, expected] of [
    [0.25, 0.25, [255, 0, 0]],
    [0.75, 0.25, [0, 255, 0]],
    [0.25, 0.75, [0, 0, 255]],
    [0.75, 0.75, [255, 255, 255]],
  ]) {
    const p = (Math.floor(fy * size) * size + Math.floor(fx * size)) * 3;
    const actual = Array.from(raw.subarray(p, p + 3));
    assert.ok(
      actual.every((value, k) => Math.abs(value - expected[k]) < 12),
      '四象限颜色或方向不符 ' + JSON.stringify(actual)
    );
    colors.push(actual);
  }
  const audio = execFileSync(binary, ['-v', 'error', '-i', movie, '-map', '0:a:0', '-f', 's16le', '-ac', '1', '-'], {
    windowsHide: true,
  });
  assert.ok(audio.length > 1000 && audio.some((value) => value > 30));
  return colors;
};

if (!process.versions.electron) {
  const cache = join(root, '.cache');
  mkdirSync(cache, { recursive: true });
  const work = mkdtempSync(join(cache, 'export-audit-'));
  try {
    const preloadRequire = createRequire(join(root, 'packages/preload/package.json'));
    await preloadRequire('esbuild').build({
      entryPoints: [join(root, 'apps/renderer/tests/smoke/export-audit.ts')],
      outfile: join(work, 'audit.js'),
      bundle: true,
      loader: { '.webp': 'dataurl' },
      format: 'iife',
      globalName: 'exportAudit',
      platform: 'browser',
    });
    writeFileSync(join(work, 'index.html'), '<!doctype html><meta charset="utf-8"><script src="./audit.js"></script>');
    const output =
      process.platform === 'win32'
        ? 'win*-unpacked/resources/'
        : process.platform === 'darwin'
          ? 'mac*/*.app/Contents/Resources/'
          : 'linux*-unpacked/resources/';
    const matches = globSync(
      output +
        'app.asar.unpacked/node_modules/ffmpeg-static/' +
        (process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
      { cwd: join(root, 'release') }
    );
    assert.equal(matches.length, 1, '请先执行 pnpm package --dir');
    const binary = join(root, 'release', matches[0]);
    const result = spawnSync(require('electron'), [import.meta.filename, work, binary], {
      windowsHide: true,
      env: { ...process.env, TMP: work, TEMP: work, TMPDIR: work },
      timeout: 90000,
      stdio: 'inherit',
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  }
} else {
  const { app, BrowserWindow, ipcMain } = await import('electron');
  const [, , work, binary] = process.argv;
  const outputDir = join(work, 'output');
  app.setPath('userData', join(work, 'profile'));
  app.commandLine.appendSwitch('use-gl', 'angle');
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  process.env.PRISMREEL_EXPORT_DIR = outputDir;
  process.env.PRISMREEL_FFMPEG_PATH = binary;
  app
    .whenReady()
    .then(async () => {
      const service = require('../../dist/core/ffmpeg-export-service.js');
      const { IPC_CHANNELS } = require('@prismreel/shared');
      try {
        const win = new BrowserWindow({
          show: false,
          webPreferences: {
            preload: join(root, 'packages/preload/dist/index.js'),
            sandbox: true,
            contextIsolation: true,
            backgroundThrottling: false,
          },
        });
        ipcMain.handle(IPC_CHANNELS.EXPORT_START, (_event, options) => service.startExportSession(win, options));
        ipcMain.handle(IPC_CHANNELS.EXPORT_CANCEL, () => service.cancelActiveExport());
        await win.loadFile(join(work, 'index.html'));
        assert.equal(await win.webContents.executeJavaScript('exportAudit.run(322,true)'), null);
        assert.equal(service.hasActiveExport(), false);
        assert.deepEqual(readdirSync(outputDir), []);
        for (const size of [322, 320]) {
          const file = await win.webContents.executeJavaScript('exportAudit.run(' + size + ',false)');
          const colors = verifyDecoded(binary, file, size);
          console.log(size + '×' + size, size === 322 ? 'RGBA' : 'YUV420p', JSON.stringify(colors), 'AAC 可解码');
        }
        assert.equal(service.hasActiveExport(), false);
        assert.equal(readdirSync(outputDir).length, 2);
        const startWithoutFrames = () =>
          win.webContents.executeJavaScript(
            'window.electronAPI.export.start({width:320,height:320,fps:30,durationSec:3,preferHardwareEncoder:false})'
          );
        assert.equal((await startWithoutFrames()).ok, true);
        await win.loadFile(join(work, 'index.html'));
        const until = Date.now() + 5000;
        while (service.hasActiveExport() && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20));
        assert.equal(service.hasActiveExport(), false, '页面重载须终止 FFmpeg 并关闭端口');
        assert.equal((await startWithoutFrames()).ok, true);
        await service.disposeActiveExport();
        assert.equal(service.hasActiveExport(), false);
        assert.equal(readdirSync(outputDir).length, 2);
        assert.equal(
          readdirSync(work).some((name) => name.startsWith('prismreel-export-audio-')),
          false
        );
        console.log('取消、立即重试、页面重载、退出清理均完成，零临时 WAV / MP4 残留');
        app.exit(0);
      } catch (error) {
        console.error(error);
        await service.disposeActiveExport();
        app.exit(1);
      }
    })
    .catch((error) => {
      console.error(error);
      app.exit(1);
    });
}
