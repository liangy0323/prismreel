import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { on, once } from 'node:events';
import { createServer } from 'node:http';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/**
 * 在隔离的桌面进程中等候真实渲染页。只连接本次启动获得的本机调试端口。
 */
async function waitForPage(child, getLogs, matchesUrl, getStartupError) {
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    const startupError = getStartupError();
    if (startupError) throw startupError;
    assert.equal(child.exitCode, null, '应用在渲染页加载前退出。');
    const [, port] = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(getLogs()) ?? [];
    if (port) {
      const response = await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(1_000) });
      assert.ok(response.ok, '读取本机渲染页列表失败。');
      const pages = await response.json();
      const workspace = pages.find(({ type, url }) => type === 'page' && matchesUrl(url));
      if (workspace) return workspace.webSocketDebuggerUrl;
    }
    await delay(100);
  }
  throw new Error('桌面应用未加载渲染页。');
}

/**
 * 在正式渲染页内完成工作台导航、设置操作、本地音轨播放与真实 Preload IPC 往返。
 */
async function inspectWorkspace(modelBaseUrl) {
  const waitFor = async (probe, label) => {
    const deadline = Date.now() + 9_000;
    while (Date.now() < deadline) {
      const result = await probe();
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const director = document.querySelector('.director-sidebar__row--director:last-child')?.textContent.trim();
    throw new Error('等待工作台状态超时：' + label + (director ? '。导演：' + director.slice(0, 300) : ''));
  };
  const visible = (element) => {
    const rect = element?.getBoundingClientRect();
    return Boolean(rect?.width && rect.height && getComputedStyle(element).visibility !== 'hidden');
  };
  const getVisible = (selector) => waitFor(() => [...document.querySelectorAll(selector)].find(visible), selector);
  const click = async (selector) => (await getVisible(selector)).click();
  const clickText = async (selector, label) => {
    const element = await waitFor(
      () =>
        [...document.querySelectorAll(selector)].find(
          (item) => visible(item) && item.textContent.trim().includes(label)
        ),
      label
    );
    element.click();
  };
  const cspViolations = [];
  document.addEventListener('securitypolicyviolation', (event) => cspViolations.push(event.violatedDirective));

  const workspaceSelectors = ['.app-shell', '.app-sidebar', '.app-titlebar', '.create-hub'];
  for (const selector of workspaceSelectors) await getVisible(selector);
  const title = (await getVisible('.app-titlebar__label')).textContent.trim();
  const studioCards = await waitFor(() => {
    const images = [...document.querySelectorAll('.studio-card img')];
    if (images.length === 4 && images.every((image) => image.complete && image.naturalWidth > 0)) {
      return images.map((image) => image.alt);
    }
  }, '4 张工坊图片');

  const api = window.electronAPI;
  const [info, state, models, directory, update] = await Promise.all([
    api.app.getInfo(),
    api.window.getState(),
    api.models.list(),
    api.export.getDirectory(),
    api.update.getState(),
  ]);

  const agentPong = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Agent MessagePort 握手超时')), 8_000);
    const onPort = (event) => {
      if (event.source !== window || event.data?.tag !== '__prismreel_port__' || event.data.channel !== 'agent:port') {
        return;
      }
      window.removeEventListener('message', onPort);
      const [port] = event.ports;
      if (!port) {
        clearTimeout(timer);
        reject(new Error('未收到 Agent MessagePort'));
        return;
      }
      port.onmessage = ({ data }) => {
        if (data?.type !== 'pong') return;
        clearTimeout(timer);
        port.close();
        resolve(data);
      };
      port.start();
      port.postMessage({ type: 'ping', timestamp: Date.now() });
    };
    window.addEventListener('message', onPort);
    void api.agent.connect().catch((err) => {
      clearTimeout(timer);
      window.removeEventListener('message', onPort);
      reject(err);
    });
  });

  const windowButtons = document.querySelectorAll('.app-titlebar__controls button').length;
  await click('.app-titlebar__btn[title="固定窗口（置顶）"]');
  await waitFor(async () => (await api.window.getState()).isAlwaysOnTop, '主进程窗口置顶');
  await click('.app-titlebar__btn[title="取消置顶"]');
  await waitFor(async () => !(await api.window.getState()).isAlwaysOnTop, '主进程取消置顶');

  await click('.app-sidebar__foot-item');
  const root = document.documentElement;
  const chromeTheme = matchMedia('(prefers-color-scheme: light)');
  const initialAccent = await api.theme.getAccent();
  await clickText('.appearance-panel .base-segmented__option', '浅色美术纸');
  await waitFor(
    () =>
      root.dataset.theme === 'light' && localStorage.getItem('prismreel:theme-mode') === 'light' && chromeTheme.matches,
    '浅色主题'
  );
  await click('.appearance-panel [aria-label="镀膜蓝"]');
  await waitFor(
    async () => root.dataset.accent === 'cobalt' && (await api.theme.getAccent()) === 'cobalt',
    '镀膜蓝 IPC'
  );
  await click('.appearance-panel [aria-label="棱镜青"]');
  await waitFor(async () => root.dataset.accent === 'cyan' && (await api.theme.getAccent()) === 'cyan', '棱镜青 IPC');
  await clickText('.appearance-panel .base-segmented__option', '深色暗房');
  await waitFor(
    () =>
      root.dataset.theme === 'dark' && localStorage.getItem('prismreel:theme-mode') === 'dark' && !chromeTheme.matches,
    '深色主题'
  );

  await clickText('.settings-dialog__nav-item', '关于与更新');
  const aboutRuntime = await waitFor(() => {
    const value = document.querySelector('.about-panel__brand-desc')?.textContent;
    return value?.includes(info.electronVersion) && value;
  }, '关于页运行时版本');
  await clickText('.settings-dialog__nav-item', '导出与存储');
  await getVisible('.export-panel');
  await click('.base-dialog__close');

  await click('.studio-card--ready');
  const sendPrompt = async (prompt, composer = '.music-studio') => {
    const textarea = await getVisible(composer + ' .prompt-composer__textarea');
    textarea.value = prompt;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await click(composer + ' .prompt-composer__send-btn:not(:disabled)');
  };
  const editorPrompt = '午夜慢板音乐视觉舞台，适配 9:16 竖屏';
  const rate = 8000;
  const samples = rate * 6;
  const tone = new ArrayBuffer(44 + samples * 2);
  const wav = new DataView(tone);
  wav.setUint32(0, 0x52494646);
  wav.setUint32(4, tone.byteLength - 8, true);
  wav.setUint32(8, 0x57415645);
  wav.setUint32(12, 0x666d7420);
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  wav.setUint32(36, 0x64617461);
  wav.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    const amplitude = 100 + (1900 * i) / samples;
    wav.setInt16(44 + i * 2, Math.round(amplitude * Math.sin((2 * Math.PI * 440 * i) / rate)), true);
  }
  const selection = new DataTransfer();
  selection.items.add(new File([tone], 'smoke-song.wav', { type: 'audio/wav' }));
  selection.items.add(new File(['[00:00.35]第一句歌词\n[00:01.25]第二句歌词'], 'smoke-song.lrc'));
  const fileInput = await waitFor(() => document.querySelector('.music-studio input[type="file"]'), '起手页文件选择');
  fileInput.files = selection.files;
  fileInput.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor(
    () => document.querySelectorAll('.music-studio .prompt-composer__attachment-chip').length === 2,
    '音频与歌词附件'
  );
  await sendPrompt(editorPrompt);
  await getVisible('.prompt-composer__model-guard');
  await clickText('[role="dialog"] button', '立即去配置');
  await clickText('.models-panel button', '添加模型');
  await click('.models-panel__form .base-select__trigger');
  await clickText('[role="option"]', 'Ollama');
  const baseUrlInput = await getVisible('#model-form-base-url');
  baseUrlInput.value = modelBaseUrl;
  baseUrlInput.dispatchEvent(new Event('input', { bubbles: true }));
  await click('.models-panel__form button[type="submit"]');
  const profile = await waitFor(
    async () => (await api.models.list()).find(({ provider }) => provider === 'ollama'),
    'Ollama 配置落盘'
  );
  await waitFor(() => !document.querySelector('.models-panel__form'), '模型表单关闭');
  await click('.settings-dialog .base-dialog__close, .base-dialog__close--floating');

  await getVisible('.project-editor__stage-frame--portrait');
  await waitFor(
    () => document.querySelector('.director-sidebar__user-bubble')?.textContent.trim() === editorPrompt,
    '制作台保留起手提示词'
  );
  await getVisible('.director-reasoning');
  await waitFor(
    () => document.querySelector('.director-sidebar__version-card--active')?.textContent.includes('悬浮剧场'),
    '反思修复后提交场景'
  );
  let drawn = await getVisible('.project-editor__engine-background[data-rendered="true"]');
  await waitFor(() => {
    const gl = drawn.getContext('webgl2');
    if (!gl) return false;
    const width = 40;
    const height = 40;
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(
      Math.floor((drawn.width - width) / 2),
      Math.floor((drawn.height - height) / 2),
      width,
      height,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pixels
    );
    let varied = false;
    let lit = false;
    for (let i = 0; i < pixels.length; i += 4) {
      lit ||= pixels[i] + pixels[i + 1] + pixels[i + 2] > 40;
      varied ||= pixels[i] !== pixels[0] || pixels[i + 1] !== pixels[1] || pixels[i + 2] !== pixels[2];
    }
    return lit && varied;
  }, 'WebGL2 舞台产生实际像素');
  const waveCanvas = await getVisible('.stage-timeline__canvas');
  await waitFor(() => {
    const { width, height } = waveCanvas;
    if (!width || !height) return false;
    const pixels = waveCanvas.getContext('2d').getImageData(0, 0, width, height).data;
    let left = 0;
    let right = 0;
    for (let offset = 3; offset < pixels.length; offset += 4) {
      if (!pixels[offset]) continue;
      if (((offset - 3) / 4) % width < width / 2) left += 1;
      else right += 1;
    }
    return left > 0 && right > left * 1.3;
  }, '时间轴绘制出实际音频的渐强波形');
  const lyric = () => document.querySelector('.project-editor__engine-foreground')?.getAttribute('aria-label');
  if (lyric() === '第一句歌词') throw new Error('第一句歌词早于时间戳显示。');
  await click('[aria-label="播放预览"]');
  await waitFor(() => lyric() === '第一句歌词', '第一句歌词');
  await click('[aria-label="静音"]');
  await click('[aria-label="取消静音"]');
  await waitFor(() => lyric() === '第二句歌词', '第二句歌词');
  await click('[aria-label="暂停预览"]');
  await getVisible('[aria-label="播放预览"]');
  const timelineTime = (await getVisible('.stage-timeline__time-now')).textContent.trim();

  const expectAspect = async (ratio, frame) => {
    await getVisible('.project-editor__stage-frame--' + frame);
    await waitFor(
      () =>
        document.querySelector('.app-titlebar__meta')?.textContent.includes(ratio) &&
        document.querySelector('.app-sidebar__recent-item--active .app-sidebar__recent-meta')?.textContent.trim() ===
          ratio,
      '工作台画幅同步 ' + ratio
    );
  };
  await expectAspect('9:16', 'portrait');
  await sendPrompt('切换为 16:9 横屏', '.director-sidebar');
  await expectAspect('16:9', 'landscape');
  await click('.director-sidebar__version-card button:not(:disabled)');
  await expectAspect('9:16', 'portrait');
  await sendPrompt('把场景换成横向珊瑚色光带', '.director-sidebar');
  await waitFor(
    () => document.querySelector('.director-sidebar__version-card--active')?.textContent.includes('珊瑚色光带'),
    '自定义 GLSL 编译并建版'
  );
  const coralPixels = () => {
    const gl = drawn.getContext('webgl2');
    if (!gl || !drawn.width || !drawn.height) return false;
    const pixel = new Uint8Array(4);
    gl.readPixels(drawn.width >> 1, drawn.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return pixel[0] > 160 && pixel[1] < 120 && pixel[2] < 95;
  };
  await waitFor(coralPixels, '自定义 GLSL 的珊瑚色像素');
  await click('.app-sidebar__primary-item');
  await waitFor(() => !document.querySelector('.project-editor'), '离开当前制作台');
  await click('.app-sidebar__recent-item');
  drawn = await getVisible('.project-editor__engine-background[data-rendered="true"]');
  await waitFor(coralPixels, '重新打开作品后恢复 GLSL');
  await waitFor(() => document.querySelectorAll('.director-sidebar__version-card').length === 3, '运行期保留三版');
  await clickText('.director-sidebar [role="radio"]', '精调');
  await clickText('.controls-panel [role="tab"]', '画面');
  for (const shader of [
    '棱镜极光',
    '霓虹舞台',
    '天鹅绒散景',
    '熔融黑曜石',
    '金色暮光',
    '深空星云',
    '水墨山水',
    '霓虹雨街',
  ]) {
    await click('.controls-visual .base-select__trigger');
    await clickText('[role="option"]', shader);
    await waitFor(
      () => document.querySelector('.controls-visual .base-select__trigger')?.textContent.includes(shader),
      shader
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const context = drawn.getContext('webgl2');
    if (!context || context.getError() !== context.NO_ERROR) throw new Error('流派切换产生 WebGL 错误：' + shader);
  }
  await clickText('.controls-panel [role="tab"]', '声场');
  for (const preset of [
    '原声高保真',
    '8D 环绕声场',
    'Live 万人场馆',
    '深夜黑胶 Lo-Fi',
    'Slowed + Reverb',
    '隔壁房间 / 车内',
    '超重低音',
  ]) {
    await clickText('.controls-audio [role="radio"]', preset);
    await waitFor(
      () => document.querySelector('.controls-audio [aria-checked="true"]')?.textContent.includes(preset),
      preset
    );
  }

  await clickText('.project-editor__stage-bar button', '导出 MP4');
  const savePath = (await getVisible('#export-output-path')).placeholder;
  const encoder = await waitFor(() => {
    const label = document.querySelector('.export-dialog__accel-text')?.textContent.trim();
    return label && !label.includes('探测') && label;
  }, '本机编码器探测');

  await click('.base-dialog__close');
  await api.models.delete(profile.id);

  return {
    title,
    studioCards,
    agentPong,
    windowButtons,
    initialAccent,
    aboutRuntime,
    timelineTime,
    savePath,
    encoder,
    cspViolations,
    csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content,
    bridgeKeys: Object.keys(api).sort(),
    info,
    state,
    models,
    directory,
    update,
  };
}

/**
 * 捕获启动期已缓冲和执行检查期间的页面异常、控制台诊断与 CSP 违规。
 */
async function inspectPage(url, modelBaseUrl) {
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const socket = new WebSocket(url);
  const signal = AbortSignal.timeout(45_000);
  const diagnostics = [];
  let sequence = 0;

  socket.addEventListener('message', ({ data }) => {
    const { method, params } = JSON.parse(data);
    if (method === 'Runtime.exceptionThrown') {
      diagnostics.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    } else if (method === 'Runtime.consoleAPICalled') {
      const message = params.args.map(({ value, description }) => value ?? description).join(' ');
      if (params.type === 'error' || (params.type === 'warning' && /Vue warn|Content Security Policy/i.test(message))) {
        diagnostics.push(message);
      }
    } else if (method === 'Log.entryAdded') {
      const { source, level, text } = params.entry;
      if (level === 'error' || (source === 'security' && /Content Security Policy/i.test(text))) diagnostics.push(text);
    }
  });

  const send = async (method, params) => {
    const id = ++sequence;
    const replies = on(socket, 'message', { signal });
    socket.send(JSON.stringify({ id, method, params }));
    for await (const [event] of replies) {
      const message = JSON.parse(event.data);
      if (message.id !== id) continue;
      if (message.error) throw new Error(message.error.message);
      return message.result;
    }
  };

  try {
    await once(socket, 'open', { signal });
    await send('Runtime.enable');
    await send('Log.enable');
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression: '(' + inspectWorkspace + ')(' + JSON.stringify(modelBaseUrl) + ')',
      awaitPromise: true,
      userGesture: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(result.description ?? exceptionDetails.text);
    const outcome = result.value;
    assert.equal(outcome.title, '创作');
    assert.equal(outcome.studioCards.length, 4);
    assert.ok(outcome.studioCards.includes('音乐视效'));
    assert.equal(outcome.agentPong.type, 'pong');
    assert.deepEqual(outcome.agentPong.registeredStudios, ['music-visual']);
    assert.equal(outcome.windowButtons, 4);
    assert.equal(outcome.initialAccent, 'cyan');
    assert.ok(outcome.aboutRuntime.includes(outcome.info.chromeVersion));
    assert.ok(outcome.aboutRuntime.includes(outcome.info.nodeVersion));
    assert.match(outcome.timelineTime, /^00:01\./);
    assert.ok(outcome.savePath.startsWith(outcome.directory.directory));
    assert.notEqual(outcome.encoder, '编码能力暂不可用');
    assert.deepEqual(outcome.cspViolations, []);
    assert.match(outcome.csp, /(?:^|;\s*)script-src 'self'(?:;|$)/);
    assert.deepEqual(outcome.bridgeKeys, ['agent', 'app', 'export', 'file', 'models', 'theme', 'update', 'window']);
    assert.equal(outcome.info.platform, process.platform);
    assert.ok(outcome.info.electronVersion);
    assert.equal(outcome.state.isAlwaysOnTop, false);
    assert.deepEqual(outcome.models, []);
    assert.equal(basename(outcome.directory.defaultDirectory), 'prismreel-download');
    assert.equal(outcome.update.currentVersion, outcome.info.version);
    assert.equal(typeof outcome.update.status, 'string');
    assert.deepEqual(diagnostics, [], '渲染端存在启动错误、Vue 警告或 CSP 违规。');
    return outcome.info;
  } finally {
    socket.close();
  }
}

/**
 * 本地 SSE 验证导演调用、拒绝后反思与多轮快照，不使用用户凭据。
 */
async function startProvider() {
  const requests = [];
  const errors = [];
  const scene = {
    environment: { bgColor: '#11243a', envPreset: 'cool-neon' },
    camera: { position: [4, 3, 6], lookAt: [0, 0, 0], fov: 38 },
    nodes: [
      {
        id: 'stage',
        kind: 'box',
        geometry: { size: [2.8, 0.7, 2.5] },
        material: { color: '#4fa2d6', roughness: 0.45 },
      },
      {
        id: 'signal',
        kind: 'sphere',
        position: [0, 0.8, 0],
        geometry: { radius: 0.44 },
        material: { color: '#f2bd56' },
      },
    ],
  };
  const fenced = (kind, value, key) => {
    const ticks = String.fromCharCode(96).repeat(3);
    return ticks + kind + (key ? ' key=' + key : '') + '\n' + JSON.stringify(value) + '\n' + ticks + '\n';
  };
  const server = createServer(async (req, res) => {
    try {
      const body = [];
      for await (const part of req) body.push(part);
      assert.equal(req.url, '/v1/chat/completions');
      const { messages, stream } = JSON.parse(Buffer.concat(body).toString('utf8'));
      assert.equal(stream, true);
      assert.match(messages[0].content, /set_custom_3d_scene/);
      const user = messages.at(-1).content;
      let action;
      let artifact = '';
      let versionSummary;
      if (user.includes('宿主拒绝清单')) {
        requests.push('reflect');
        assert.match(user, /nodes/);
        action = { tool: 'set_custom_3d_scene', args: { artifactKey: 'scene' }, repairIndex: 1 };
        artifact = fenced('scene-3d', scene, 'scene');
        versionSummary = '悬浮剧场';
      } else if (user.startsWith('切换为 16:9 横屏')) {
        requests.push('followup');
        assert.match(user, /custom3dScene/);
        assert.match(user, /signal/);
        assert.ok(messages.some(({ role, content }) => role === 'user' && content.includes('午夜慢板')));
        action = { tool: 'set_aspect_ratio', args: { aspectRatio: '16:9' } };
        versionSummary = '横屏构图';
      } else if (user.startsWith('把场景换成横向珊瑚色光带')) {
        requests.push('glsl');
        action = { tool: 'set_custom_shader', args: { artifactKey: 'shader' } };
        const ticks = String.fromCharCode(96).repeat(3);
        artifact =
          ticks +
          'glsl key=shader\n' +
          '#version 300 es\nprecision highp float;\nout vec4 outColor;\n' +
          'void main() { outColor = vec4(0.86, 0.22 + 0.1 * sin(gl_FragCoord.y * 0.02), 0.23, 1.0); }\n' +
          ticks +
          '\n';
        versionSummary = '珊瑚色光带';
      } else {
        requests.push('turn');
        action = { tool: 'set_custom_3d_scene', args: { artifactKey: 'scene' } };
        artifact = fenced('scene-3d', { nodes: [{ kind: '外部模型', url: 'invalid' }] }, 'scene');
        versionSummary = '悬浮剧场';
      }
      const send = (delta, finish_reason = null) =>
        'data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\n';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(send({ reasoning_content: '规划连续段落，并保持可辨认的灯光层次。' }));
      await delay(300);
      res.write(send({ content: '我会调整舞台构图。\n' }));
      await delay(240);
      res.end(
        send({ content: artifact + fenced('director-actions', { actions: [action], versionSummary }) }) +
          send({}, 'stop') +
          'data: [DONE]\n\n'
      );
    } catch (error) {
      errors.push(error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, requests, errors, url: 'http://127.0.0.1:' + server.address().port + '/v1' };
}

const executable =
  process.env.PRISMREEL_SMOKE_APP ??
  fileURLToPath(new URL('../../../../release/win-unpacked/PrismReel.exe', import.meta.url));
await access(executable);
const profile = await mkdtemp(fileURLToPath(new URL('../../../../release/prismreel-smoke-', import.meta.url)));
const env = { ...process.env, PRISMREEL_EXPORT_DIR: profile };
delete env.ELECTRON_RUN_AS_NODE;

const args = ['--remote-debugging-port=0', '--enable-logging=stderr', '--user-data-dir=' + profile];
if (process.env.PRISMREEL_SMOKE_FORCE_CPU === '1') {
  args.push('--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');
}
const provider = await startProvider();
const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
let logs = '';
let startupError;
child.on('error', (error) => {
  startupError = error;
});
for (const pipe of [child.stdout, child.stderr]) {
  pipe.on('data', (chunk) => {
    logs = (logs + chunk).slice(-16_384);
  });
}

try {
  const matchesUrl = (url) => url.startsWith('file:') && url.endsWith('/resources/renderer/index.html');
  const url = await waitForPage(
    child,
    () => logs,
    matchesUrl,
    () => startupError
  );
  const info = await inspectPage(url, provider.url);
  assert.deepEqual(provider.errors, []);
  assert.deepEqual(provider.requests, ['turn', 'reflect', 'followup', 'glsl']);
  const { version } = JSON.parse(await readFile(new URL('../../../../package.json', import.meta.url), 'utf8'));
  assert.equal(info.version, version);
  console.log(
    'PrismReel ' +
      info.version +
      ' 免安装冒烟通过。Task 04 回归、流式导演、3D 反思试绘、GLSL 像素、运行期版本及 8 套着色器和 7 态声场均通过。'
  );
} catch (error) {
  if (logs) console.error(logs);
  if (provider.errors.length) console.error(provider.errors);
  throw error;
} finally {
  if (child.pid && child.exitCode === null) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
    } else {
      child.kill('SIGTERM');
    }
  }
  provider.server.closeAllConnections();
  await new Promise((resolve) => provider.server.close(resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
