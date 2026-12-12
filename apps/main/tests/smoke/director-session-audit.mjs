/**
 * 在隐藏 Electron 窗口验证两组共五轮对话。默认用本机模拟端点。
 * 运行前构建 shared、preload 和 main。Windows 关闭开发版后才能用 --live 消耗已配置模型的用量。
 * node apps/main/tests/smoke/director-session-audit.mjs [--live] [--legacy] [--foreground | --inspiration | --piano]
 * --controls 检查首次构图与预设联动。--foreground 检查图片前景和连续编辑，--inspiration 检查极光，--piano 检查三维钢琴。--legacy 可强制对照兼容路径。
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { verifyForeground } from './director-session-foreground.mjs';
import { runSession } from './director-session-page.mjs';
import { serveSession } from './director-session-server.mjs';

const root = resolve(import.meta.dirname, '../../../..');
const require = createRequire(import.meta.url);
const legacy = process.argv.includes('--legacy');
const controls = process.argv.includes('--controls');
const live = process.argv.includes('--live');
const piano = process.argv.includes('--piano');
const inspiration = piano || process.argv.includes('--inspiration');
const preset = piano ? 'starry-piano-3d' : inspiration ? 'prism-aurora' : null;
const foreground = inspiration || process.argv.includes('--foreground');

/**
 * Electron 第二实例会唤醒已打开的窗口。启动前只检查开发版是否占用配置目录，
 * 不输出进程信息，不向已运行的应用发送消息。
 */
function checkDevelopmentProfile() {
  assert.equal(process.platform, 'win32', '真实模型验收仅支持 Windows 开发版。');
  const probe = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      String.raw`
        $ErrorActionPreference = 'Stop'
        $active = Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" |
          Where-Object { $_.CommandLine -match '@prismreel[/\\]main|[/\\]prismreel[/\\]node_modules[/\\]' }
        if ($active) { exit 2 }
      `,
    ],
    { windowsHide: true, stdio: 'ignore', timeout: 10000 }
  );
  if (probe.status !== 0)
    throw new Error(probe.status === 2 ? '开发版仍在运行，已停止验收。' : '无法确认开发版是否关闭，已停止验收。');
}

/**
 * 用渲染端自己的依赖打包真实 composable 和 WebGL 管线，不装载用户工作台。
 */
async function buildFixtures(work) {
  const { build } = createRequire(join(root, 'packages/preload/package.json'))('esbuild');
  const auto = join(work, 'auto.js');
  writeFileSync(
    auto,
    "export { ref, computed, shallowRef, watch, reactive, readonly, toRaw, onBeforeUnmount, onMounted, watchEffect, nextTick, markRaw } from 'vue';export { defineStore, storeToRefs } from 'pinia';"
  );
  await build({
    stdin: {
      contents: `
        export { ref, createApp } from 'vue';
        export { createPinia } from 'pinia';
        export { useModelStore } from './stores/modules/models';
        export { useMusicDirector } from './views/music-visual/composables/use-music-director';
        export { createDefaultStageParams } from './data/music-inspirations';
        export { toVisualScene } from './views/music-visual/domain/scene-reducer';
        export { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prismreel/shared';
        export { MusicVisualEngine } from './engine/music-visual-engine';
        export { WebGLShaderRenderer, DEFAULT_PREVIEW_AUDIO_SAMPLE } from './engine/webgl/shader-renderer';
      `,
      resolveDir: join(root, 'apps/renderer/src'),
    },
    outfile: join(work, 'renderer.js'),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'audit',
    inject: [auto],
    nodePaths: [join(root, 'apps/renderer/node_modules')],
    loader: { '.png': 'empty', '.webp': 'empty', '.glsl': 'text', '.vue': 'empty', '.svg': 'empty' },
    tsconfig: join(root, 'apps/renderer/tsconfig.json'),
  });
  await build({
    entryPoints: [join(root, 'apps/main/src/agent/worker.ts')],
    outfile: join(work, 'worker.cjs'),
    bundle: true,
    platform: 'node',
    external: ['electron'],
  });
}

/**
 * 只读取官方 DeepSeek 的单条配置。凭据由主进程解密并经私有端口提供给导演。
 */
async function resolveDeepSeek(path) {
  const source = new DatabaseSync(path, { readOnly: true });
  try {
    const row = source
      .prepare(
        `
      SELECT model_id, api_key_encrypted FROM ai_models
      WHERE provider = 'deepseek' AND lower(rtrim(base_url, '/')) IN ('https://api.deepseek.com', 'https://api.deepseek.com/v1')
        AND model_id LIKE 'deepseek-%' AND length(api_key_encrypted) > 0
      ORDER BY is_default DESC, updated_at DESC LIMIT 1
    `
      )
      .get();
    if (!row) throw new Error('没有可用的官方 DeepSeek 配置。', { cause: 'missing-model' });
    const { decryptSecret } = require('../../dist/core/secret-service.js');
    const value = await decryptSecret(row.api_key_encrypted).catch(() => {
      throw new Error('当前隔离环境无法解密已配置的模型。', { cause: 'safe-storage' });
    });
    if (!value.plaintext) throw new Error('无法使用系统安全存储。');
    return {
      id: 'audit',
      name: 'DeepSeek',
      modelId: row.model_id,
      provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
      apiKey: value.plaintext,
    };
  } finally {
    source.close();
  }
}

if (!process.versions.electron) {
  if (live) checkDevelopmentProfile();
  const cache = join(root, '.cache');
  mkdirSync(cache, { recursive: true });
  const work = mkdtempSync(join(cache, 'director-session-'));
  try {
    await buildFixtures(work);
    const flags = [
      ...(legacy ? ['--legacy'] : []),
      ...(controls ? ['--controls'] : []),
      ...(live ? ['--live'] : []),
      ...(foreground ? ['--foreground'] : []),
      ...(inspiration ? [piano ? '--piano' : '--inspiration'] : []),
    ];
    const child = spawnSync(require('electron'), [import.meta.filename, work, ...flags], {
      windowsHide: true,
      stdio: 'inherit',
      timeout: 600_000,
    });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  }
} else {
  const { app, BrowserWindow, ipcMain, MessageChannelMain, utilityProcess } = await import('electron');
  const work = process.argv[2];
  const settings = join(app.getPath('appData'), '@prismreel', 'main');
  const source = join(settings, 'prismreel.db');
  // Windows safeStorage 依赖开发版的配置上下文。浏览器使用非持久化分区，工程只写内存或临时目录。
  if (live && !existsSync(source)) throw new Error('没有找到开发版模型配置。');
  app.setPath('userData', live ? settings : work);
  app.setPath('sessionData', live ? settings : work);
  if (live && !app.requestSingleInstanceLock()) {
    console.error('开发版已启动，已取消真实模型验收。');
    app.exit(1);
  }
  app.commandLine.appendSwitch('use-gl', 'angle');
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  app
    .whenReady()
    .then(async () => {
      const dbPath = foreground ? join(work, 'foreground.db') : ':memory:';
      let db = new DatabaseSync(dbPath);
      const { IPC_CHANNELS } = require('@prismreel/shared');
      const { MusicProjectService } = require('../../dist/studios/music-visual/project-service.js');
      const { migrateMusicVisualSchema } = require('../../dist/studios/music-visual/schema.js');
      migrateMusicVisualSchema(db);
      const studio = new MusicProjectService(() => db);
      const worker = utilityProcess.fork(join(work, 'worker.cjs'));
      const server = createServer(serveSession(legacy, foreground, controls));
      let ok = false;
      let step = '加载隔离渲染窗口';
      try {
        const win = new BrowserWindow({
          show: false,
          webPreferences: {
            preload: join(root, 'packages/preload/dist/index.js'),
            partition: 'director-audit',
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: false,
          },
        });
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        win.webContents.on('will-navigate', (event) => event.preventDefault());
        const page = join(work, 'index.html');
        const register = (channel, handle) =>
          ipcMain.handle(channel, (event, ...args) => {
            if (
              event.sender !== win.webContents ||
              event.senderFrame !== win.webContents.mainFrame ||
              event.senderFrame?.url !== pathToFileURL(page).href
            )
              throw new Error('请求来源无效。');
            return handle(...args);
          });
        writeFileSync(
          page,
          `<!doctype html><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; img-src data:">
      <script src="./renderer.js"></script>`
        );
        await win.loadFile(page);
        assert.ok(await win.webContents.executeJavaScript('Boolean(globalThis.audit?.useMusicDirector)'));
        if (!live) {
          server.listen(0, '127.0.0.1');
          await once(server, 'listening');
        }
        step = '解析模型配置';
        const credentials = live
          ? await resolveDeepSeek(source)
          : {
              id: 'audit',
              provider: 'deepseek',
              apiKey: '',
              modelId: 'audit',
              name: '本地协议模拟',
              baseUrl: 'http://127.0.0.1:' + server.address().port,
            };
        worker.on('message', ({ type, lookupId }) => {
          if (type === 'resolve-credentials')
            worker.postMessage({ type: 'credentials-resolved', lookupId, credentials });
        });
        register(IPC_CHANNELS.AGENT_CONNECT, () => {
          const { port1, port2 } = new MessageChannelMain();
          worker.postMessage({ type: 'init-port' }, [port1]);
          win.webContents.postMessage(IPC_CHANNELS.AGENT_PORT, null, [port2]);
          return { connected: true };
        });
        register(IPC_CHANNELS.MUSIC_DIRECTOR_COMMIT, (input) => studio.commitMusicDirectorTurn(input));
        register(IPC_CHANNELS.MUSIC_MESSAGE_APPEND, (id, messages) => studio.appendMessages(id, messages));
        if (foreground) {
          register(IPC_CHANNELS.MUSIC_PROJECT_SAVE, (id, patch) => studio.saveProject(id, patch));
          register(IPC_CHANNELS.MUSIC_PROJECT_GET, (id) => {
            // 每轮都关闭并重开隔离文件，避免只比对 Vue 状态而漏掉保存或反序列化失败。
            db.close();
            db = new DatabaseSync(dbPath);
            return studio.getProject(id);
          });
        }
        const ids = (foreground || controls ? [1] : [1, 5]).map(
          () => studio.createProject({ title: '海边的夜', aspectRatio: foreground ? '9:16' : '16:9' }).id
        );
        step = live ? '真实模型对话' : '本地协议模拟';
        console.log(step, legacy ? '兼容流程' : '默认路由', preset ?? '原创');
        ok = true;
        for (const [i, id] of ids.entries()) {
          step = controls
            ? '首轮构图与预设联动'
            : foreground
              ? '竖屏进度条隐藏与恢复'
              : i
                ? '参考配色与重绑'
                : '绑定底图与局部调整';
          const result = await win.webContents.executeJavaScript(
            `(${runSession.toString()})(audit, ${JSON.stringify(id)}, ${!legacy}, ${i === 1}, ${foreground ? verifyForeground.toString() : 'null'}, ${JSON.stringify(preset)},${controls})`
          );
          console.log(step, JSON.stringify(result));
          if (!legacy && studio.listMessages(id).some((message) => message.reasoning))
            throw new Error('协议推理数据不应写入工程。');
          if (!result.every(({ pass }) => pass)) ok = false;
        }
      } catch (error) {
        ok = false;
        if (!live) console.error(error.message);
        console.error(
          '验收失败',
          step,
          error.name,
          ['missing-model', 'safe-storage'].includes(error.cause) ? error.cause : error.code
        );
      } finally {
        if (server.listening) server.close();
        worker.kill();
        db.close();
        app.exit(ok ? 0 : 1);
      }
    })
    .catch((error) => {
      console.error('验收环境初始化失败', error.name);
      app.exit(1);
    });
}
