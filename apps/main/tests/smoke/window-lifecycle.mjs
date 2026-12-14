import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const wait = async (read, label) => {
  for (let i = 0; i < 100; i++) {
    const ready = read();
    if (ready) return ready;
    await delay(70);
  }
  throw new Error(label);
};
if (!process.versions.electron) {
  const cache = resolve(import.meta.dirname, '../../../../.cache');
  await mkdir(cache, { recursive: true });
  const profile = await mkdtemp(join(cache, 'window-lifecycle-'));
  try {
    await writeFile(
      join(profile, 'config.json'),
      JSON.stringify({
        themeMode: 'light',
        windowPlacement: { x: -40000, y: 40000, width: 1170, height: 730, maximized: false },
      })
    );
    for (const phase of ['first', 'restart']) {
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const result = spawnSync(require('electron'), [import.meta.filename, profile, phase], {
        env,
        windowsHide: true,
        timeout: 40_000,
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, [result.error?.message, result.stderr, result.stdout].join(' '));
    }
    console.log('Electron 双进程冷启动、主题底色、离屏回正、最大化恢复、导演 reload/关闭回收与 SQLite 重开均通过。');
  } finally {
    await rm(profile, { force: true, recursive: true, maxRetries: 6, retryDelay: 150 });
  }
} else {
  const { app, screen } = require('electron');
  const profile = process.argv[2];
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.on('window-all-closed', () => {});
  void app
    .whenReady()
    .then(async () => {
      const server = createServer((_req, res) => {
        res.writeHead(200, {
          'content-type': 'text/html',
          'content-security-policy': "default-src 'self'; script-src 'self'",
        });
        res.end('<!doctype html><title>Window lifecycle</title>');
      });
      server.listen(0, 'localhost');
      await once(server, 'listening');
      process.env.RENDERER_DEV_PORT = String(server.address().port);

      const { THEME_BACKGROUND_COLORS } = require('@prismreel/shared');
      const { createMainWindow } = require('../../dist/core/window-manager.js');
      const { getDatabase } = require('../../dist/core/database-service.js');
      const { setThemeMode } = require('../../dist/core/theme-service.js');
      const { connectAgentToRenderer } = require('../../dist/agent/index.js');
      const first = process.argv[3] === 'first';
      try {
        const win = createMainWindow();
        assert.equal(win.isVisible(), false);
        assert.equal(
          win.getBackgroundColor().toLowerCase(),
          (first ? THEME_BACKGROUND_COLORS.light : THEME_BACKGROUND_COLORS.dark).toLowerCase()
        );
        await once(win, 'ready-to-show');
        const work = screen.getDisplayMatching(win.getBounds()).workArea;
        const normal = win.getNormalBounds();
        if (first) {
          assert.ok(
            normal.x >= work.x - 10 &&
              normal.y >= work.y - 10 &&
              normal.x + normal.width <= work.x + work.width + 10 &&
              normal.y + normal.height <= work.y + work.height + 10
          );
          setThemeMode('dark');
          const {
            saveModelProfile,
            getDecryptedModelCredentials,
            listModelProfiles,
          } = require('../../dist/core/model-service.js');
          const { maskApiKey } = require('../../dist/core/secret-service.js');
          const secret = 'synthetic-smoke-' + crypto.randomUUID();
          const input = {
            provider: 'openai-compatible',
            name: 'isolated',
            modelId: 'local',
            baseUrl: 'http://127.0.0.1:1/v1',
            apiKey: secret,
          };
          const profileResult = await saveModelProfile(input);
          const initial = getDatabase();
          const row = initial
            .prepare('SELECT api_key_encrypted, api_key_hint FROM ai_models WHERE id=?')
            .get(profileResult.id);
          assert.ok(row.api_key_encrypted && !JSON.stringify(row).includes(secret), '明文不可进入数据库');
          assert.ok(!JSON.stringify(listModelProfiles()).includes(secret), '公开模型列表已脱敏');
          assert.equal(maskApiKey('xy'), '••••');
          assert.ok((await getDecryptedModelCredentials(profileResult.id)).apiKey === secret, '系统加密凭据可解开');
          await assert.rejects(
            saveModelProfile({ ...input, baseUrl: 'http://127.0.0.1:1/v1?api_key=' + secret }),
            (e) => !e.message.includes(secret) && e.message.includes('API Key')
          );
          initial.exec('CREATE TABLE lifecycle_check (id INTEGER PRIMARY KEY); INSERT INTO lifecycle_check VALUES(41)');
          const legacyMarker = 'legacy-fixture-' + crypto.randomUUID();
          initial
            .prepare('UPDATE ai_models SET base_url=?, api_key_hint=? WHERE id=?')
            .run(
              'https://fixture:' + legacyMarker + '@model.example/v1/responses?api-version=1&API_KEY=' + legacyMarker,
              '••••xy',
              profileResult.id
            );
          const agentPid = () => app.getAppMetrics().find((m) => m.name === 'prismreel-agent')?.pid;
          connectAgentToRenderer(win.webContents);
          const pid = await wait(agentPid, '导演未创建');
          const loaded = once(win.webContents, 'did-finish-load');
          win.reload();
          await loaded;
          await wait(() => !app.getAppMetrics().some((m) => m.pid === pid), '旧导演进程未退出');
          assert.equal(initial.isOpen, false);
          const reopened = listModelProfiles().find((item) => item.id === profileResult.id);
          assert.ok(
            reopened.baseUrl === 'https://model.example/v1/responses?api-version=1',
            '模型列表仅返回清洗后的端点'
          );
          assert.equal(reopened.apiKeyHint, '••••');
          const credentials = await getDecryptedModelCredentials(profileResult.id);
          assert.ok(credentials.baseUrl === reopened.baseUrl, '导演只接收已清洗的端点');
          assert.ok(credentials.apiKey === secret, '旧模型已保存的系统加密凭据仍可读取');
          const onDisk = getDatabase().prepare('SELECT * FROM ai_models WHERE id=?').get(profileResult.id);
          assert.equal(JSON.stringify(onDisk).includes(legacyMarker), false);
          assert.equal((await readFile(join(profile, 'prismreel.db'))).includes(Buffer.from(legacyMarker)), false);
          assert.equal(getDatabase().prepare('SELECT id FROM lifecycle_check').get().id, 41);
          connectAgentToRenderer(win.webContents);
          const secondPid = await wait(agentPid, '重载后导演无法启动');
          assert.notEqual(secondPid, pid);
          win.maximize();
          await wait(() => win.isMaximized(), '未最大化');
          win.close();
          await wait(() => !app.getAppMetrics().some((m) => m.pid === secondPid), '窗口关闭后导演未退出');
          const saved = JSON.parse(await readFile(join(profile, 'config.json'), 'utf8'));
          assert.equal(saved.windowPlacement.maximized, true);
          assert.equal(saved.windowPlacement.width, normal.width);
        } else {
          await wait(() => win.isMaximized(), '重启未恢复最大化');
          assert.equal(getDatabase().prepare('SELECT id FROM lifecycle_check').get().id, 41);
          win.unmaximize();
          await wait(() => !win.isMaximized(), '未恢复普通窗口');
          const saved = JSON.parse(await readFile(join(profile, 'config.json'), 'utf8')).windowPlacement;
          assert.deepEqual(win.getBounds(), { x: saved.x, y: saved.y, width: saved.width, height: saved.height });
          win.close();
        }
        server.close();
        app.exit(0);
      } catch (error) {
        console.error(error);
        server.close();
        app.exit(1);
      }
    })
    .catch((error) => {
      console.error(error);
      app.exit(1);
    });
}
