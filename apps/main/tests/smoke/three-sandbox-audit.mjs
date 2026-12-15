/**
 * 程序化开放 3D 沙箱全链路冒烟审计（严格遵循主/渲染边界，不直接导入渲染端源码）：
 * 1. 验证主工作台保持 `script-src 'self'` 且 0 CSP 违规；
 * 2. 验证真实编译后的 `dist/studios/music-visual/three-sandbox-worker.js` QuickJS-NG UtilityProcess；
 * 3. 验证水母级自定义 GLSL、受控纹理槽水晶唱片、版本化局部修改、死循环/恶意 GLSL/状态漂移拦截、刻意黑场不误杀；
 * 4. 验证离线合成器 YUV420p / WebCodecs GPU 合成 / RGBA 三出口及旧版声明式 JSON 3D 兼容切换。
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../../..');
const require = createRequire(import.meta.url);

if (!process.versions.electron) {
  const cache = join(root, '.cache');
  mkdirSync(cache, { recursive: true });
  const work = mkdtempSync(join(cache, 'three-sandbox-audit-'));
  try {
    const preloadRequire = createRequire(join(root, 'packages/preload/package.json'));
    await preloadRequire('esbuild').build({
      entryPoints: [join(root, 'apps/renderer/tests/smoke/three-sandbox-audit.ts')],
      outfile: join(work, 'audit.js'),
      bundle: true,
      format: 'iife',
      globalName: 'threeSandboxAudit',
      platform: 'browser',
      nodePaths: [join(root, 'apps/renderer/node_modules')],
      tsconfig: join(root, 'apps/renderer/tsconfig.json'),
      loader: { '.glsl': 'text', '.png': 'empty', '.webp': 'empty', '.svg': 'empty' },
    });
    writeFileSync(
      join(work, 'preload.cjs'),
      `const { ipcRenderer } = require('electron');
ipcRenderer.on('audit:port', (event) => {
  const [port] = event.ports;
  if (port) window.postMessage({ tag: '__three_audit_port__' }, '*', [port]);
});`
    );
    writeFileSync(
      join(work, 'index.html'),
      `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' data: blob:; object-src 'none'; base-uri 'self'"><script src="./audit.js"></script></head><body></body></html>`
    );

    const electronBin = createRequire(join(root, 'apps/main/package.json'))('electron');
    const result = spawnSync(electronBin, [import.meta.filename, work], {
      windowsHide: true,
      env: { ...process.env, TMP: work, TEMP: work, TMPDIR: work },
      timeout: 120_000,
      stdio: 'inherit',
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  }
} else {
  const { app, BrowserWindow, MessageChannelMain, utilityProcess } = require('electron');
  const [, , work] = process.argv;
  app.setPath('userData', join(work, 'profile'));

  app.whenReady().then(async () => {
    let win;
    let child;
    try {
      const workerPath = join(root, 'apps/main/dist/studios/music-visual/three-sandbox-worker.js');
      child = utilityProcess.fork(workerPath, [], { serviceName: 'prismreel-3d-sandbox-audit' });
      win = new BrowserWindow({
        show: false,
        width: 640,
        height: 360,
        webPreferences: {
          preload: join(work, 'preload.cjs'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
        },
      });
      await win.loadFile(join(work, 'index.html'));
      const { port1, port2 } = new MessageChannelMain();
      child.postMessage({ type: 'init-port' }, [port1]);
      win.webContents.postMessage('audit:port', null, [port2]);

      const report = await win.webContents.executeJavaScript('window.threeSandboxAudit.runThreeSandboxAudit()');
      assert.deepEqual(report.cspViolations, [], '不应触发任何 CSP 违规');
      assert.match(report.cspMeta, /script-src 'self'/);
      assert.equal(report.jellyDiag.backJumpMaxDiff, 0, '水母回跳确定性差应为 0');
      assert.ok(report.jellyDiag.motionDelta > 20, '水母动态变化量应显著大于 0');
      assert.ok(report.jellyDiag.nonDarkRatio > 0.05, '水母画面应具有明显可见发光区域');
      assert.equal(report.patchedDiag.backJumpMaxDiff, 0);
      assert.equal(report.crystalDiag.backJumpMaxDiff, 0);
      assert.equal(report.attacks.infiniteLoopBlocked, true, '死循环必须被中断拦截');
      assert.equal(report.attacks.maliciousGlslBlocked, true, '恶意 GLSL 必须在进 GPU 前拦截');
      assert.equal(report.attacks.statefulDriftBlocked, true, '状态累积漂移必须被回跳探针拦截');
      assert.equal(report.attacks.darkOpeningAllowedWithNotice, true, '刻意暗场开篇不应误杀且应输出客观提示');
      assert.equal(report.exportCheck.yuvBytes, Math.floor((320 * 180 * 3) / 2));
      assert.equal(report.exportCheck.rgbaBytes, 320 * 180 * 4);
      assert.ok(report.exportCheck.rgbaBrightPixels > 500, '水晶唱片导出帧应包含显著非黑像素');
      assert.equal(report.exportCheck.compositeWidth, 320);
      assert.equal(report.exportCheck.compositeHeight, 180);
      assert.equal(report.exportCheck.legacyYuvBytes, Math.floor((320 * 180 * 3) / 2));

      console.log(
        '[three-sandbox-audit] PASSED',
        JSON.stringify({
          jelly: {
            tris: report.jellyDiag.uniqueTriangles,
            submitted: report.jellyDiag.submittedTriangles,
            calls: report.jellyDiag.drawCalls,
            backJumpDiff: report.jellyDiag.backJumpMaxDiff,
            motionDelta: report.jellyDiag.motionDelta,
            buildMs: report.jellyDiag.buildMs,
            avgFrameMs: report.jellyDiag.avgFrameMs,
          },
          attacks: report.attacks,
          exportCheck: report.exportCheck,
        })
      );
      child.kill();
      win.destroy();
      app.exit(0);
    } catch (error) {
      console.error('[three-sandbox-audit] FAILED:', error);
      child?.kill();
      win?.destroy();
      app.exit(1);
    }
  });
}
