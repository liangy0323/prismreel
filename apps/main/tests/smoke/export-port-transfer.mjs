import { resolve, join } from 'node:path';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

/** 同一次实测返回对照帧、转移帧和发送方剩余字节。 */
const receiveSample = (port, report) => {
  const received = {};
  port.on('message', ({ data }) => {
    if (data?.kind === 'baseline') received.baseline = Array.from(new Uint8Array(data.buffer));
    else if (data?.kind === 'sender') {
      received.remaining = data.remaining;
      report(received);
      port.close();
    } else received.transferred = data?.buffer ? Array.from(new Uint8Array(data.buffer)) : null;
  });
  port.start();
};

if (process.parentPort) {
  process.parentPort.on('message', (event) =>
    receiveSample(event.ports[0], (result) => process.parentPort.postMessage(result))
  );
} else if (!process.versions.electron) {
  const cache = resolve(import.meta.dirname, '../../../../.cache');
  mkdirSync(cache, { recursive: true });
  const profile = mkdtempSync(join(cache, 'export-port-'));
  try {
    const preloadRequire = createRequire(new URL('../../../../packages/preload/package.json', import.meta.url));
    await preloadRequire('esbuild').build({
      entryPoints: [join(import.meta.dirname, 'export-port-preload.mjs')],
      bundle: true,
      platform: 'browser',
      format: 'cjs',
      external: ['electron'],
      outfile: join(profile, 'preload.cjs'),
    });
    const { default: electron } = await import('electron');
    const child = spawnSync(electron, [import.meta.filename, profile, ...process.argv.slice(2)], {
      windowsHide: true,
      timeout: 20_000,
      stdio: 'inherit',
    });
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
} else {
  const { app, BrowserWindow, ipcMain, MessageChannelMain, utilityProcess } = await import('electron');
  app.setPath('userData', process.argv[2]);
  const run = async () => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: join(process.argv[2], 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    await win.loadURL('data:text/html,<meta charset=utf-8>');
    const results = {};
    const forward = new MessageChannelMain();
    results.forward = await new Promise((resolve) => {
      receiveSample(forward.port1, resolve);
      win.webContents.postMessage('probe:forward', null, [forward.port2]);
    });
    results.reverse = await new Promise((resolve) => {
      ipcMain.once('probe:reverse-port', (event) => receiveSample(event.ports[0], resolve));
      win.webContents.send('probe:reverse');
    });
    const utility = utilityProcess.fork(import.meta.filename);
    try {
      const channel = new MessageChannelMain();
      results.utility = await new Promise((resolve) => {
        utility.once('message', resolve);
        utility.postMessage(null, [channel.port1]);
        win.webContents.postMessage('probe:utility', null, [channel.port2]);
      });
    } finally {
      utility.kill();
    }
    console.log(JSON.stringify({ electron: process.versions.electron, ...results }, null, 2));
    return Object.values(results).every(
      ({ baseline, transferred, remaining }) =>
        remaining === 0 &&
        String(baseline) === '12,34,56' &&
        (String(transferred) === '12,34,56' || (!process.argv.includes('--require-transfer') && transferred === null))
    );
  };
  app
    .whenReady()
    .then(run)
    .then(
      (ok) => app.exit(ok ? 0 : 1),
      (error) => {
        console.error(error);
        app.exit(1);
      }
    );
}
