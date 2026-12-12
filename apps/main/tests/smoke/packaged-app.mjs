import assert from 'node:assert/strict';
import { auditMedia, prepareMediaFixtures } from './media-audit.mjs';
import { auditDirectorRaces, serveRace, verifyRaceServer } from './director-race-audit.mjs';
import { auditWorkspace } from './workspace-audit.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { on, once } from 'node:events';
import { createServer } from 'node:http';
import { access, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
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
async function inspectWorkspace(modelBaseUrl, workspaceAudit, mediaAudit, fixtures, directorAudit) {
  const waitFor = async (probe, label, timeoutMs = 9000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const result = await probe();
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const dialog = document.querySelector('[role="dialog"]')?.textContent.trim().slice(0, 110);
    const director = document.querySelector('.director-sidebar__row--director:last-child')?.textContent.trim();
    throw new Error(
      '等待工作台状态超时：' +
        label +
        (dialog ? '。弹窗：' + dialog : '') +
        (director ? '。导演：' + director.slice(0, 300) : '')
    );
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
  await getVisible('.app-sidebar__item:enabled');
  if (document.querySelector('.app-sidebar__group--recent')) {
    throw new Error('没有作品时应隐藏最近作品分组。');
  }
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
  if (root.dataset.theme !== 'light' || !chromeTheme.matches) throw new Error('首次启动应使用浅色主题');
  await clickText('.appearance-panel .base-segmented__option', '深色暗房');
  await waitFor(() => root.dataset.theme === 'dark' && !chromeTheme.matches, '首次切换深色');
  await clickText('.appearance-panel .base-segmented__option', '浅色美术纸');
  await waitFor(
    () =>
      root.dataset.theme === 'light' && localStorage.getItem('prismreel:theme-mode') === 'light' && chromeTheme.matches,
    '浅色主题'
  );
  const accentButton = await getVisible('.appearance-panel [aria-label="棱镜青"]');
  accentButton.focus();
  accentButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  if (document.activeElement?.getAttribute('aria-label') !== '镀膜蓝') throw new Error('强调色方向键导航失败');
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
  await waitFor(
    () => document.querySelector('.export-panel [role="status"]')?.textContent.includes('正在检测') === false,
    '本机编码器摘要',
    30000
  );
  await click('.base-dialog__close');

  await waitFor(() => {
    const cards = [...document.querySelectorAll('.demo-card__img')];
    return cards.length === 6 && cards.every((image) => image.naturalWidth === 1280 && image.naturalHeight === 720);
  }, '六张真机封面');
  const projectsBefore = await api.musicVisual.listProjects();
  await clickText('.demo-card', '3D DJ 舞台');
  await getVisible('.inspiration-preview canvas');
  await click('[aria-label="下一个灵感"]');
  await clickText('[aria-label="预览画幅"] [role="radio"]', '9:16');
  await click('.inspiration-preview .base-dialog__close');
  await waitFor(() => !document.querySelector('.inspiration-preview'), '关闭灵感预览');
  if ((await api.musicVisual.listProjects()).length !== projectsBefore.length)
    throw new Error('浏览灵感或切换画幅不应创建历史记录');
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
  const importShortAudio = async () => {
    const shortTone = tone.slice(0, 44 + rate * 2 * 2);
    const shortView = new DataView(shortTone);
    shortView.setUint32(4, shortTone.byteLength - 8, true);
    shortView.setUint32(40, shortTone.byteLength - 44, true);
    const audioFiles = new DataTransfer();
    audioFiles.items.add(new File([shortTone], 'two-second.wav', { type: 'audio/wav' }));
    const audioInput = document.querySelector('.project-editor > input[type="file"]');
    audioInput.files = audioFiles.files;
    audioInput.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => document.querySelector('.stage-timeline')?.textContent.includes('00:02'), '2 秒导出音轨');
  };
  const exportClip = async (resolution = '720p', cancelFirst = false, silent = false) => {
    const startExport = async () => {
      await clickText('.project-editor__stage-bar button', '导出 MP4');
      const savePath = (await getVisible('#export-output-path')).placeholder;
      const encoder = await waitFor(() => {
        const label = document.querySelector('.export-dialog__accel-text')?.textContent.trim();
        return label && !label.includes('探测') && label;
      }, '本机编码器探测');

      await clickText('.export-dialog [role="radio"]', resolution);
      await clickText('.export-dialog [role="radio"]', '30 fps');
      if (silent) await clickText('.export-dialog [role="radio"]', '5 秒');
      await clickText('[role="dialog"] button', '开始导出 MP4');
      await waitFor(
        () => !document.querySelector('.export-dialog')?.getClientRects().length,
        '提交导出后自动关闭设置弹窗'
      );
      return { savePath, encoder };
    };

    const ensureDockPanelOpen = async () => {
      await getVisible('.export-task-dock__fab');
      if (!document.querySelector('.export-task-dock__panel')?.getClientRects().length) {
        await click('.export-task-dock__fab');
      }
      await getVisible('.export-task-dock__panel');
    };

    const { savePath, encoder } = await startExport();
    await ensureDockPanelOpen();
    if (cancelFirst) {
      await waitFor(
        () =>
          Number(
            document.querySelector('.export-task-dock__panel [role="progressbar"]')?.getAttribute('aria-valuenow')
          ) > 3,
        '实际编码进度'
      );
      await clickText('.export-task-dock__panel button', '取消');
      await waitFor(
        () => !document.querySelector('.export-task-dock__fab')?.getClientRects().length,
        '取消唯一任务后隐藏悬浮按钮并可重试'
      );
      await startExport();
      await ensureDockPanelOpen();
    }
    const moviePath = await waitFor(
      () => {
        const error = document.querySelector('.export-task-dock__error');
        if (error) throw new Error('真实导出失败：' + error.textContent);
        return document.querySelector('.export-task-dock__path')?.getAttribute('data-output-path')?.trim();
      },
      '生成 H.264/AAC 文件',
      120000
    );
    await clickText('.export-task-dock__panel button', '清空已完成');
    await waitFor(
      () => !document.querySelector('.export-task-dock__fab')?.getClientRects().length,
      '清空已完成记录后隐藏悬浮按钮'
    );
    return { moviePath, savePath, encoder };
  };
  const flagshipMovies = [];
  let silentMovie;
  const colors = new Set();
  for (const [title, shaderId] of [
    ['3D 复古黑胶唱片机', 'vinyl-turntable-3d'],
    ['流体丝绸极光', 'prism-aurora'],
    ['3D 星夜钢琴', 'starry-piano-3d'],
    ['烟雨江南', 'jiangnan-rain'],
    ['3D DJ 舞台', 'dj-stage-3d'],
    ['夏日列车', 'summer-train'],
  ]) {
    const before = (await api.musicVisual.listProjects()).length;
    await clickText('.demo-card', title);
    const create = await getVisible('.inspiration-preview__create');
    create.click();
    create.click();
    await waitFor(
      () => {
        const stage = document.querySelector('.project-editor__stage-frame');
        if (!stage) return false;
        const canvas = stage.querySelector('.project-editor__engine-background');
        const placeholder = stage.querySelector('.project-editor__stage-preparing');
        if (visible(canvas) && canvas.dataset.rendered === 'true') return true;
        if (!visible(placeholder)) throw new Error('首帧就绪前舞台缺少加载占位 ' + title);
        return false;
      },
      '从灵感预览进入制作台 ' + title,
      45000
    );
    const project = await waitFor(
      async () => (await api.musicVisual.listProjects()).find((row) => row.title === title),
      'SQLite 灵感工程 ' + title
    );
    if ((await api.musicVisual.listProjects()).length !== before + 1) throw new Error('一次确认只能创建一个工程');
    if ((await api.musicVisual.getProject(project.id)).stage.shaderId !== shaderId)
      throw new Error('旗舰场景映射不符 ' + shaderId);
    if (shaderId === 'vinyl-turntable-3d') {
      const rename = async (name, key) => {
        await click('.project-title__trigger');
        const field = await getVisible('.project-title__field');
        field.value = name;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        await getVisible('.project-title__trigger');
      };
      await rename('取消本次修改', 'Escape');
      if (document.querySelector('.project-title__name').textContent !== title)
        throw new Error('取消改名后标题发生变化');
      for (const name of ['黑胶试播 01', title]) {
        await rename('  ' + name + '  ', 'Enter');
        await waitFor(
          async () =>
            document.querySelector('.project-title__status')?.textContent.includes('已保存') &&
            document.querySelector('.app-sidebar__recent-item--active .app-sidebar__recent-title')?.textContent ===
              name &&
            (await api.musicVisual.getProject(project.id)).title === name,
          '改名同步至最近作品和 SQLite'
        );
      }
      const largeImage = document.createElement('canvas');
      largeImage.width = 3000;
      largeImage.height = 100;
      const imageBlob = await new Promise((resolve) => largeImage.toBlob(resolve));
      const imageAsset = await api.musicVisual.importImageAsset({
        projectId: project.id,
        fileName: 'wide.png',
        bytes: new Uint8Array(await imageBlob.arrayBuffer()),
      });
      if (imageAsset.width !== 2560 || imageAsset.height !== 85) throw new Error('本地图片未按像素上限等比缩放');
    }
    const notes = await api.musicVisual.listMessages(project.id);
    if (notes.length !== 1 || notes[0].snapshot || !notes[0].content) throw new Error('灵感开场白未独立保存 ' + title);
    await waitFor(
      () => document.querySelector('.director-sidebar')?.textContent.includes(notes[0].content),
      '灵感开场白'
    );
    const canvas = await getVisible('.project-editor__engine-background[data-rendered="true"]');
    if (document.querySelector('.project-editor__stage-preparing')) throw new Error('首帧完成后仍有占位图 ' + title);
    const track = await getVisible('.stage-timeline__canvas');
    await waitFor(() => {
      const row = track.getContext('2d').getImageData(0, Math.floor(track.height / 2), track.width, 1).data;
      return row.some((value, index) => index % 4 === 3 && value > 0);
    }, '未选择音频时显示平轨');
    const sampleCanvas = () => {
      const gl = canvas.getContext('webgl2');
      if (!gl || gl.isContextLost()) return false;
      const pixel = new Uint8Array(4);
      const values = [];
      for (let y = 1; y <= 5; y++)
        for (let x = 1; x <= 8; x++) {
          gl.readPixels(
            Math.floor((x * canvas.width) / 9),
            Math.floor((y * canvas.height) / 6),
            1,
            1,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            pixel
          );
          values.push(...pixel.subarray(0, 3));
        }
      if (gl.getError() !== gl.NO_ERROR) throw new Error('旗舰实际帧产生 WebGL 错误 ' + title);
      const contrast = Math.max(
        ...[0, 1, 2].map((channel) => {
          const samples = values.filter((_, index) => index % 3 === channel);
          return Math.max(...samples) - Math.min(...samples);
        })
      );
      return Math.max(...values) > 45 && contrast > 20 && values.join(',');
    };
    const fingerprint = await waitFor(sampleCanvas, '旗舰有效色域 ' + title, 45000);

    if (colors.has(fingerprint)) throw new Error('不同旗舰输出完全相同的像素 ' + title);
    colors.add(fingerprint);
    if (shaderId === 'vinyl-turntable-3d') {
      await click('[aria-label="播放预览"]');
      await waitFor(() => {
        const pixels = sampleCanvas();
        return (
          pixels &&
          pixels !== fingerprint &&
          !document.querySelector('.stage-timeline__time-now')?.textContent.startsWith('00:00.00')
        );
      }, '无音轨的黑胶动态预览');
      await click('[aria-label="暂停预览"]');
    }
    for (const ratio of ['9:16', '1:1', '16:9']) {
      await clickText('.project-editor__stage-bar [role="radio"]', ratio);
      const [width, height] = ratio.split(':').map(Number);
      await waitFor(
        () => Math.abs(canvas.width / canvas.height - width / height) < 0.02 && sampleCanvas(),
        title + ' ' + ratio,
        45000
      );
    }
    if (shaderId === 'prism-aurora') {
      await clickText('.director-sidebar [role="radio"]', '手动调整');
      await clickText('.controls-panel [role="tab"]', '声场');
      await clickText('.controls-audio [role="radio"]', 'Slowed');
      await waitFor(
        () => document.querySelector('.stage-timeline__timecode')?.textContent.includes('00:05.00'),
        '无音轨预览保持原速'
      );
      silentMovie = (await exportClip('720p', false, true)).moviePath;
    }
    if (shaderId === 'vinyl-turntable-3d' || shaderId === 'jiangnan-rain') {
      await importShortAudio();
      if (shaderId === 'jiangnan-rain') {
        await clickText('.director-sidebar [role="radio"]', '手动调整');
        await clickText('.controls-panel [role="tab"]', '封面');
        const tile = document.createElement('canvas');
        tile.width = 128;
        tile.height = 128;
        const pen = tile.getContext('2d');
        pen.fillStyle = '#386853';
        pen.fillRect(0, 0, 128, 128);
        const files = new DataTransfer();
        files.items.add(new File([await new Promise((r) => tile.toBlob(r))], '场景封面.png', { type: 'image/png' }));
        const coverInput = await waitFor(
          () => document.querySelector('.controls-cover input[type=file]'),
          '封面文件入口'
        );
        coverInput.files = files.files;
        coverInput.dispatchEvent(new Event('change', { bubbles: true }));
        await waitFor(() => document.querySelector('.controls-cover__thumb')?.naturalWidth > 0, '江南智能封面');
        await clickText('.controls-panel [role="tab"]', '歌词');
        const lines = new DataTransfer();
        lines.items.add(new File(['[00:00.000]烟雨江南\n[00:01.000]水岸'], 'two-second.lrc'));
        const lrcInput = await waitFor(
          () => document.querySelector('.controls-lyrics input[type=file]'),
          '歌词文件入口'
        );
        lrcInput.files = lines.files;
        lrcInput.dispatchEvent(new Event('change', { bubbles: true }));
        await waitFor(
          () => document.querySelector('.project-editor__engine-foreground')?.getAttribute('aria-label') === '烟雨江南',
          '江南歌词叠层'
        );
      }
      flagshipMovies.push((await exportClip(shaderId === 'vinyl-turntable-3d' ? '1080p' : '720p')).moviePath);
    }
    await click('.app-sidebar__primary-item');
  }
  const sceneSwitches = await workspaceAudit({ waitFor, getVisible, click, clickText });
  if (sceneSwitches < 20) throw new Error('高频场景切换次数不足');
  await click('.studio-card--ready');
  const sendPrompt = async (prompt, composer = '.music-studio') => {
    const textarea = await getVisible(composer + ' .prompt-composer__textarea');
    textarea.value = prompt;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await click(composer + ' .prompt-composer__send-btn:not(:disabled)');
  };
  const editorPrompt = '午夜慢板音乐视觉舞台，适配 9:16 竖屏';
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
  const expectEmptyStage = async (loading = true) => {
    await getVisible('.project-editor__stage-preparing .stage-placeholder__art');
    await getVisible(loading ? '.stage-placeholder__loading' : '.stage-placeholder__choose');
    if (
      [...document.querySelectorAll('.project-editor__engine-background,.project-editor__engine-foreground')].some(
        visible
      ) ||
      document.querySelector('.project-editor__engine-background')?.dataset.rendered !== 'false' ||
      !document.querySelector('.project-editor__export-btn:disabled')
    ) {
      throw new Error('原创画面提交前不得渲染或导出默认场景');
    }
  };
  await getVisible('.director-reasoning');
  await expectEmptyStage();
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
  const coverFiles = new DataTransfer();
  const coverCanvas = document.createElement('canvas');
  coverCanvas.getContext('2d').fillRect(0, 0, coverCanvas.width, coverCanvas.height);
  coverFiles.items.add(
    new File([await new Promise((done) => coverCanvas.toBlob(done))], 'second-turn.png', { type: 'image/png' })
  );
  const coverInput = await waitFor(
    () => document.querySelector('.director-sidebar .prompt-composer input[type=file]'),
    '追问附件输入'
  );
  coverInput.files = coverFiles.files;
  coverInput.dispatchEvent(new Event('change', { bubbles: true }));
  await getVisible('.director-sidebar .prompt-composer__attachment-chip');
  await click('.director-sidebar .prompt-composer__image-role .base-select__trigger');
  await clickText('[role="option"]', '参考');
  await sendPrompt('切换为 16:9 横屏', '.director-sidebar');
  await expectAspect('16:9', 'landscape');
  const referenceRow = (await api.musicVisual.listProjects()).find((item) => item.prompt === editorPrompt);
  const referenceStage = (await api.musicVisual.getProject(referenceRow.id)).stage;
  if (referenceStage.shaderId !== 'custom-3d' || referenceStage.backgroundImage)
    throw new Error('参考图片覆盖了原舞台');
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
  await clickText('.director-sidebar [role="radio"]', '手动调整');
  await clickText('.controls-panel [role="tab"]', '画面');
  for (const shader of [
    '流体丝绸极光',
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

  const records = await api.musicVisual.listProjects();
  const edited = records.find((project) => project.prompt === editorPrompt);
  const stored = await api.musicVisual.listMessages(edited.id);
  if (stored.filter((m) => m.snapshot).length !== 3) throw new Error('SQLite 版本快照数量异常');
  await waitFor(
    async () => (await api.musicVisual.getProject(edited.id)).stage.audioFxPreset === 'bass-boost',
    '手调声场已保存'
  );
  await clickText('.controls-panel [role="tab"]', '画面');
  const beforeReset = (await api.musicVisual.getProject(edited.id)).stage;
  await click('.controls-visual [aria-label="实时频谱波形"]');
  await waitFor(
    async () => (await api.musicVisual.getProject(edited.id)).stage.enableSoundRail !== beforeReset.enableSoundRail,
    '切换实时频谱波形'
  );
  await clickText('.controls-visual button', '恢复默认');
  await waitFor(async () => {
    const { stage } = await api.musicVisual.getProject(edited.id);
    if (stage.enableSoundRail) return false;
    for (const key of ['shaderId', 'customFragmentShader', 'trackTitle', 'audioFxPreset', 'cover']) {
      if (JSON.stringify(stage[key]) !== JSON.stringify(beforeReset[key])) throw new Error('恢复画面参数误改了 ' + key);
    }
    return true;
  }, '恢复画面参数并保留当前作品');
  await directorAudit({ waitFor, getVisible, click, clickText, sendPrompt, projectId: edited.id });
  const audit = await mediaAudit({ waitFor, getVisible, click, clickText, projectId: edited.id }, fixtures);
  const slowedMovie = (await exportClip('720p', true)).moviePath;
  await click('.app-sidebar__primary-item');
  await getVisible('.create-hub');
  await clickText('.app-sidebar__recent-item', '午夜慢板');
  await waitFor(
    () =>
      document.querySelector('.stage-timeline__timecode')?.textContent.includes('00:06.25') &&
      document.querySelector('.stage-timeline__wave-track')?.getAttribute('aria-valuenow') === '1',
    '重开工程后恢复慢放裁剪时长与 1 秒播放起点'
  );
  await clickText('.director-sidebar [role="radio"]', '手动调整');
  await clickText('.controls-panel [role="tab"]', '声场');
  await clickText('.controls-audio [role="radio"]', '原声高保真');
  await importShortAudio();
  const { moviePath, savePath, encoder } = await exportClip();

  await click('.app-sidebar__primary-item');
  await getVisible('.create-hub');
  await click('.studio-card--ready');
  const selectPrompt = '为这首慵懒的 R&B 选一个合适的场景';
  const musicFile = await waitFor(() => document.querySelector('.music-studio input[type="file"]'), '选景音轨');
  const song = new DataTransfer();
  song.items.add(new File([tone], 'smoke-song.wav', { type: 'audio/wav' }));
  musicFile.files = song.files;
  musicFile.dispatchEvent(new Event('change', { bubbles: true }));
  await getVisible('.music-studio .prompt-composer__attachment-chip');
  await sendPrompt(selectPrompt);
  await getVisible('.director-sidebar__version-card--active');
  await getVisible('.project-editor__engine-background[data-rendered="true"]');
  const selectionRow = (await api.musicVisual.listProjects()).find((item) => item.prompt === selectPrompt);
  const selectionProject = await api.musicVisual.getProject(selectionRow.id);
  if (
    !selectionProject.activeVersionId ||
    selectionProject.stage?.shaderId !== 'velvet-bokeh' ||
    !selectionProject.audioId
  )
    throw new Error('从起始页选景未保留音轨或未应用选中的舞台');
  await click('.app-sidebar__primary-item');
  await getVisible('.create-hub');
  await click('.studio-card--ready');
  const quickInput = await waitFor(
    () => document.querySelector('.music-studio input[type="file"]'),
    '快捷创作选择音轨'
  );
  const quickAudio = new DataTransfer();
  quickAudio.items.add(new File([tone], 'quick-song.wav', { type: 'audio/wav' }));
  quickAudio.items.add(new File(['[00:00.35]小桥流水'], 'quick-song.lrc'));
  quickInput.files = quickAudio.files;
  quickInput.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor(
    () => document.querySelectorAll('.music-studio .prompt-composer__attachment-chip').length === 2,
    '快捷创作附件'
  );
  await clickText('.music-studio__chip', '烟雨江南');
  const quickPrompt = (await getVisible('.music-studio .prompt-composer__textarea')).value;
  if (!quickPrompt.startsWith('用烟雨江南')) throw new Error('快捷提示未填入输入框');
  await click('.music-studio .prompt-composer__send-btn:not(:disabled)');
  await getVisible('.director-reasoning');
  await expectEmptyStage();
  await waitFor(
    () => document.querySelector('.project-editor__stage-preparing')?.textContent.includes('尚未生成画面'),
    '首轮失败保留空舞台'
  );
  await expectEmptyStage(false);
  const failedRow = (await api.musicVisual.listProjects()).find((item) => item.prompt === quickPrompt);
  const failedProject = await api.musicVisual.getProject(failedRow.id);
  if (
    failedProject.stage?.shaderId !== null ||
    failedProject.activeVersionId ||
    document.querySelector('.director-sidebar__version-card')
  )
    throw new Error('失败工程不能保存默认画面或创建版本');
  await clickText('.director-sidebar__session-btn', '重新生成');
  const quickStage = async (label) => {
    await waitFor(
      () => document.querySelector('.director-sidebar__version-card--active')?.textContent.includes(label),
      label
    );
    await getVisible('.project-editor__engine-background[data-rendered="true"]');
    const row = (await api.musicVisual.listProjects()).find((item) => item.prompt === quickPrompt);
    const { stage } = await api.musicVisual.getProject(row.id);
    if (stage.shaderId !== 'custom-3d') throw new Error('快捷创作未使用自定义场景');
    return JSON.stringify(stage.custom3dScene);
  };
  const firstStage = await quickStage('v1');
  await clickText('.director-sidebar__session-btn', '重新生成');
  const secondStage = await quickStage('v2');
  if (firstStage === secondStage) throw new Error('重复生成未应用新的模型产物');
  await click('.app-sidebar__primary-item');
  await getVisible('.create-hub');
  // 模型故意只提交不透明蓝色特效，检查实际画布与离线导出仍保留方图的上下红边和绿色主体。
  await click('.studio-card--ready');
  const square = document.createElement('canvas');
  square.width = square.height = 796;
  const paint = square.getContext('2d');
  paint.fillStyle = '#ff0000';
  paint.fillRect(0, 0, 796, 796);
  paint.fillStyle = '#00ff00';
  paint.fillRect(0, 150, 796, 496);
  const photoBytes = await new Promise((resolve) => square.toBlob(resolve));
  const attachPhotoAndMusic = async () => {
    // 输入框消费后会清空 FileList，每次打开工坊都模拟独立的一次文件选择。
    const selected = new DataTransfer();
    selected.items.add(new File([tone], 'photo-song.wav', { type: 'audio/wav' }));
    selected.items.add(new File([photoBytes], 'square.png', { type: 'image/png' }));
    const photoInput = await waitFor(() => document.querySelector('.music-studio input[type="file"]'), '图片背景入口');
    photoInput.files = selected.files;
    photoInput.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(
      () => document.querySelectorAll('.music-studio .prompt-composer__attachment-chip').length === 2,
      '图片与音频'
    );
  };
  const readPhoto = async () => {
    const canvas = await getVisible('.project-editor__engine-background[data-rendered="true"]');
    const gl = canvas.getContext('webgl2');
    return (y) => {
      const pixel = new Uint8Array(4);
      gl.readPixels(canvas.width >> 1, Math.floor(canvas.height * y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return pixel;
    };
  };
  const verifyPhoto = async (label) => {
    const sample = await readPhoto();
    await waitFor(() => sample(0.1)[0] > 100 && sample(0.5)[1] > 100 && sample(0.5)[2] > 35, label);
    return sample;
  };
  // 先保留原来的手动指定用例，错误计划不能覆盖用户明确选择。
  await attachPhotoAndMusic();
  await click('.music-studio .prompt-composer__image-role .base-select__trigger');
  await clickText('[role="option"]', '背景');
  await sendPrompt('用这张图做背景，加一点符合当前歌曲意境的元素');
  await getVisible('.director-sidebar__version-card--active');
  await verifyPhoto('手动用途优先于模型误判');
  await click('.app-sidebar__primary-item');
  await getVisible('.create-hub');
  await click('.studio-card--ready');
  await attachPhotoAndMusic();
  // 保持默认自动用途。模型第一轮故意给出不可解析的计划，无需用户改选用途或上传第二次。
  const photoPrompt = '用这张图片作为场景的背景，然后叠加一些符合当前歌曲的元素';
  await sendPrompt(photoPrompt);
  await getVisible('.director-sidebar__version-card--active');
  await verifyPhoto('自动用途在规划失败时首轮已显示完整底图与光效');
  const row = (await api.musicVisual.listProjects()).find((item) => item.prompt === photoPrompt);
  const firstPhoto = (await api.musicVisual.getProject(row.id)).stage;
  const assetId = firstPhoto.backgroundImage?.assetId;
  const firstUser = (await api.musicVisual.listMessages(row.id)).find((message) => message.role === 'user');
  if (
    !assetId ||
    firstUser.imageInputs?.[0]?.assetId !== assetId ||
    firstUser.imageInputs[0].role !== 'auto' ||
    !firstPhoto.customFragmentShader
  )
    throw new Error('自动用途未保留原图绑定或光效');
  await click('.app-sidebar__primary-item');
  await getVisible('.create-hub');
  await clickText('.app-sidebar__recent-item', '用这张图片作为');
  await getVisible('.director-sidebar__version-card--active');
  await clickText('.director-sidebar__session-btn', '重新生成');
  await waitFor(async () => {
    const { stage } = await api.musicVisual.getProject(row.id);
    return (
      stage.backgroundImage?.assetId === assetId &&
      stage.customFragmentShader &&
      stage.customFragmentShader !== firstPhoto.customFragmentShader
    );
  }, '重开后直接在原图上重新生成光效');
  if ((await api.musicVisual.listImageAssets(row.id)).length !== 1) throw new Error('重新生成重复导入了图片');
  const sample = await verifyPhoto('重新生成后原图完整、光效可见');
  await sendPrompt('太大了吧', '.director-sidebar');
  await waitFor(
    async () => (await api.musicVisual.getProject(row.id)).stage.backgroundImage?.zoom === 0.85,
    '本地缩小图片'
  );
  await waitFor(() => sample(0.04)[0] < 85 && sample(0.5)[1] > 100 && sample(0.5)[2] > 35, '预览缩小保留双层');
  await sendPrompt('图片完整显示', '.director-sidebar');
  await waitFor(() => sample(0.04)[0] > 100, '恢复完整构图');
  await clickText('.director-sidebar [role="radio"]', '手动调整');
  await clickText('.controls-panel [role="tab"]', '画面');
  await clickText('[aria-label="背景构图"] [role="radio"]', '铺满裁切');
  await waitFor(() => sample(0.1)[1] > 100, '手动裁切');
  await clickText('[aria-label="背景构图"] [role="radio"]', '完整显示');
  await waitFor(() => sample(0.1)[0] > 100, '手动回到完整显示');
  const photoMovie = (await exportClip()).moviePath;
  await click('.app-sidebar__primary-item');
  await getVisible('.create-hub');
  await clickText('.app-sidebar__recent-item', '用这张图片作为');
  await getVisible('.project-editor__engine-background[data-rendered="true"]');
  const photoStage = (await api.musicVisual.getProject(row.id)).stage;
  if (
    photoStage.shaderId !== 'image-backdrop' ||
    photoStage.backgroundImage?.fitMode !== 'contain' ||
    !photoStage.customFragmentShader
  )
    throw new Error('重开后图片构图或叠加层丢失');
  await sendPrompt('换成一个3D舞台，改为9:16竖屏', '.director-sidebar');
  await waitFor(
    async () => {
      const { stage } = await api.musicVisual.getProject(row.id);
      return (
        stage.shaderId === 'custom-3d' && stage.aspectRatio === '9:16' && stage.custom3dScene.nodes[0].id === 'stage'
      );
    },
    '三维舞台脱离镜头后自动修复',
    30000
  );
  await click('.app-sidebar__primary-item');
  await getVisible('.create-hub');
  await clickText('.app-sidebar__recent-item', '午夜慢板');
  await getVisible('.director-sidebar__version-card--active');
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
    moviePath,
    photoMovie,
    flagshipMovies,
    silentMovie,
    slowedMovie,
    slowedDuration: audit.durationSec,
    deletedAssetOwner: audit.deletedOwner,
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
async function inspectPage(url, modelBaseUrl, fixtures) {
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const socket = new WebSocket(url);
  const signal = AbortSignal.timeout(480_000);
  const diagnostics = [];
  let sequence = 0;

  socket.addEventListener('message', ({ data }) => {
    const { method, params } = JSON.parse(data);
    if (method === 'Runtime.exceptionThrown') {
      diagnostics.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    } else if (method === 'Runtime.consoleAPICalled') {
      const message = params.args.map(({ value, description }) => value ?? description).join(' ');
      if (params.type === 'error' || params.type === 'warning') {
        diagnostics.push(message);
      }
    } else if (method === 'Log.entryAdded') {
      const { source, level, text } = params.entry;
      if (
        level === 'error' ||
        (source === 'security' && /Content Security Policy/i.test(text)) ||
        /too many active WebGL contexts|WebGL.*INVALID_(?:OPERATION|VALUE|ENUM)|THREE\.(?:WebGL|WARN)/i.test(text)
      )
        diagnostics.push(text);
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 760, deviceScaleFactor: 1, mobile: false });
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression:
        '(' +
        inspectWorkspace +
        ')(' +
        JSON.stringify(modelBaseUrl) +
        ',' +
        auditWorkspace +
        ',' +
        auditMedia +
        ',' +
        JSON.stringify(fixtures) +
        ',' +
        auditDirectorRaces +
        ')',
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
    assert.deepEqual(outcome.bridgeKeys, [
      'agent',
      'app',
      'export',
      'file',
      'models',
      'musicVisual',
      'theme',
      'update',
      'window',
    ]);
    assert.equal(outcome.info.platform, process.platform);
    assert.ok(outcome.info.electronVersion);
    assert.equal(outcome.state.isAlwaysOnTop, false);
    assert.deepEqual(outcome.models, []);
    assert.equal(basename(outcome.directory.defaultDirectory), 'prismreel-download');
    assert.equal(outcome.update.currentVersion, outcome.info.version);
    assert.equal(typeof outcome.update.status, 'string');
    await send('Page.enable');
    await send('Page.reload', { ignoreCache: true });
    const checkRestored = async () => {
      if (document.querySelector('.create-hub')) {
        const project = [...document.querySelectorAll('.app-sidebar__recent-item')].find((item) =>
          item.textContent.includes('午夜慢板')
        );
        project?.click();
        return false;
      }
      if (document.querySelectorAll('.director-sidebar__version-card').length !== 3) return false;
      const rows = await window.electronAPI.musicVisual.listProjects();
      const id = rows.find((row) => row.prompt.includes('午夜慢板'))?.id;
      if (!id) return false;
      const project = await window.electronAPI.musicVisual.getProject(id);
      return Boolean(
        project.audioId && project.stage && document.querySelector('.stage-timeline')?.textContent.includes('00:02')
      );
    };
    let restored = false;
    for (let tries = 0; tries < 100 && !restored; tries++) {
      await delay(120);
      const snapshot = await send('Runtime.evaluate', {
        expression: '(' + checkRestored + ')()',
        awaitPromise: true,
        returnByValue: true,
      });
      restored = snapshot.result?.value === true;
    }
    if (!restored) {
      const diagnostics = await send('Runtime.evaluate', {
        expression: `JSON.stringify({hash:location.hash,versions:document.querySelectorAll('.director-sidebar__version-card').length,time:document.querySelector('.stage-timeline')?.textContent.slice(-150),sidebar:document.querySelector('.app-sidebar__recent-title')?.textContent,toast:document.querySelector('.base-toast')?.textContent})`,
        returnByValue: true,
      });
      throw new Error('重载后 SQLite 场景、历史与音轨恢复失败 ' + diagnostics.result.value);
    }
    assert.deepEqual(diagnostics, [], '渲染端存在启动错误、Vue 警告或 CSP 违规。');
    return {
      ...outcome.info,
      moviePath: outcome.moviePath,
      photoMovie: outcome.photoMovie,
      silentMovie: outcome.silentMovie,
      flagshipMovies: outcome.flagshipMovies,
      slowedMovie: outcome.slowedMovie,
      slowedDuration: outcome.slowedDuration,
      deletedAssetOwner: outcome.deletedAssetOwner,
    };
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
    environment: { bgColor: '#11243a', preset: 'cool-neon', fog: { density: 0.01, color: '#11243a' } },
    camera: { position: [4, 3, 6], lookAt: [0, 0, 0], fov: 38, motion: { type: 'orbit', speed: 0.1 } },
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

      const user = messages.at(-1).content;
      if (user.startsWith('{')) {
        const task = JSON.parse(user);
        const { prompt, images } = task;
        let plan;
        if (prompt.startsWith('桌面并发验收')) plan = { visual: 'keep', tools: ['set_stage_params'] };
        else if (prompt.startsWith('为这首慵懒')) plan = { visual: 'preset' };
        else if (prompt.startsWith('午夜慢板')) plan = { visual: 'scene-3d', aspectRatio: '9:16' };
        else if (prompt.startsWith('用烟雨江南')) plan = { visual: 'original' };
        else if (prompt.startsWith('切换为 16:9')) {
          requests.push('followup');
          assert.deepEqual(images, [{ name: 'second-turn.png', role: 'reference' }]);
          assert.equal(task.scene.mode, 'custom-3d');
          assert.ok(task.history.some((item) => item.includes('午夜慢板')));
          // 错误地把参考图识别为背景，宿主必须以用户手动选择为准。
          plan = { visual: 'keep', photos: ['background'], aspectRatio: '16:9' };
        } else if (prompt.startsWith('把场景换成横向珊瑚色光带')) plan = { visual: 'shader' };
        else if (prompt.startsWith('用这张图做背景')) {
          assert.deepEqual(images, [{ name: 'square.png', role: 'background' }]);
          plan = { visual: 'shader', photos: ['reference'] };
        } else if (prompt.startsWith('用这张图片作为')) {
          assert.deepEqual(images, [{ name: 'square.png', role: 'auto' }]);
          plan = requests.includes('photo') ? { visual: 'overlay' } : {};
        } else if (prompt === '太大了吧') {
          assert.equal(task.scene.mode, 'image-backdrop');
          assert.equal(task.scene.hasOverlay, true);
          assert.ok(task.lastEdits.includes('set_custom_shader'));
          plan = { visual: 'image', frame: { scaleBy: 0.85 } };
        } else if (prompt === '图片完整显示') plan = { visual: 'image', frame: { fitMode: 'contain' } };
        else if (prompt.startsWith('换成一个3D舞台')) plan = { visual: 'scene-3d', replace: true, aspectRatio: '9:16' };
        assert.ok(plan, '缺少本地编辑计划样例');
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(
          'data: ' +
            JSON.stringify({ choices: [{ delta: { content: JSON.stringify(plan) }, finish_reason: 'stop' }] }) +
            '\n\ndata: [DONE]\n\n'
        );
        return;
      }
      if (serveRace(req, res, user)) return;
      let action;
      let artifact = '';
      let versionSummary;
      const selecting = user.startsWith('为这首慵懒');
      if (!selecting)
        assert.doesNotMatch(messages[0].content, /jiangnan-rain|prism-aurora|set_shader|set_visual_preset/);
      const isRepair = user.includes('宿主拒绝清单');
      const pinned = user.startsWith('用这张图做背景');
      const photo = pinned || user.startsWith('用这张图片作为');
      if (!selecting && !isRepair && !photo && !user.startsWith('把场景换成横向珊瑚色光带'))
        assert.match(messages[0].content, /set_custom_3d_scene/);
      if (selecting) {
        requests.push('select-scene');
        const context = JSON.parse(user.split('宿主上下文：\n').at(-1));
        assert.equal(context.audio.durationSec, 6);
        assert.equal(context.editPlan.visual, 'preset');
        assert.match(messages[0].content, /set_shader/);
        assert.doesNotMatch(messages[0].content, /禁止检索|set_custom_shader/);
        action = { tool: 'set_shader', args: { shaderId: 'velvet-bokeh' } };
        versionSummary = '柔光散景';
      } else if (user.includes('换成一个3D舞台')) {
        assert.doesNotMatch(messages[0].content, /set_custom_shader|set_background_image/);
        if (isRepair) {
          requests.push('repair-camera');
          assert.match(user, /9:16 静音首帧接近纯色/);
          action = { tool: 'set_custom_3d_scene', args: { artifactKey: 'scene' }, repairIndex: 1 };
          artifact = fenced('scene-3d', scene, 'scene');
        } else {
          requests.push('empty-camera');
          // 3D 产物可以通过结构校验，但唯一物件在相机背后。
          action = { tool: 'set_aspect_ratio', args: { aspectRatio: '9:16' } };
          artifact = fenced(
            'scene-3d',
            {
              camera: { position: [0, 0, 6], lookAt: [0, 0, 0], fov: 40 },
              nodes: [{ kind: 'box', position: [0, 0, 10] }],
            },
            'scene'
          );
        }
      } else if (photo) {
        const retry = requests.includes('photo');
        requests.push(pinned ? 'photo-pinned' : retry ? 'photo-retry' : 'photo');
        const context = JSON.parse(user.split('宿主上下文：\n').at(-1));
        assert.equal(context.audio.durationSec, 6);
        assert.equal(context.imageAssets[0].width, 796);
        assert.deepEqual(context.selectedImageIds, [context.backgroundRequest.assetId]);
        assert.doesNotMatch(messages[0].content, /set_custom_3d_scene|set_background_image|set_stage_params/);
        action = { tool: 'set_background_image', args: { assetId: 'wrong', zoom: 2.5, fitMode: 'cover', dim: 1 } };
        const ticks = String.fromCharCode(96).repeat(3);
        artifact =
          ticks +
          'glsl key=shader\n#version 300 es\nprecision highp float;\nout vec4 outColor;\nvoid main(){outColor=vec4(0.,0.,' +
          (retry ? '1.' : '0.8') +
          ',1.);}\n' +
          ticks +
          '\n';
      } else if (user.includes('用烟雨江南的园林水榭')) {
        const context = JSON.parse(user.split('宿主上下文：\n').at(-1));
        assert.equal(context.visualIntent, 'create');
        assert.equal(context.audio.durationSec, 6);
        if (!requests.includes('no-visual')) {
          requests.push('no-visual');
          action = { tool: 'set_stage_params', args: { speed: 1.2 } };
        } else if (isRepair && !requests.includes('quick')) {
          requests.push('no-repair');
          assert.match(user, /key=visual/);
        } else if (isRepair) {
          requests.push('quick-repair');
          assert.match(user, /key=visual/);
          assert.doesNotMatch(messages[0].content, /工具目录/);
          artifact = fenced('scene-3d', scene, 'visual');
        } else if (!requests.includes('quick')) {
          requests.push('quick');
          assert.equal(context.scene.shaderId, undefined);
          action = { tool: 'set_shader', args: { shaderId: 'jiangnan-rain' } };
        } else {
          requests.push('regenerate');
          action = { tool: 'set_custom_3d_scene', args: { artifactKey: 'scene' } };
          artifact = fenced(
            'scene-3d',
            {
              ...scene,
              nodes: [...scene.nodes, { kind: 'plane', position: [0, -1, 0], geometry: { size: [8, 8, 0] } }],
            },
            'scene'
          );
        }
      } else if (isRepair) {
        requests.push('reflect');
        assert.match(user, /nodes/);
        action = { tool: 'set_custom_3d_scene', args: { artifactKey: 'scene' }, repairIndex: 1 };
        artifact = fenced('scene-3d', scene, 'scene');
        versionSummary = '悬浮剧场';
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
        const context = JSON.parse(user.split('宿主上下文：\n').at(-1));
        assert.equal(context.visualIntent, 'create');
        assert.equal(context.scene.shaderId, undefined);
        assert.equal(context.audio?.durationSec, 6, '首轮请求应包含六秒音轨时长');
        assert.ok(context.audio.sections.length > 0, '首轮请求应包含音频分析分段');
        assert.equal(context.lyrics.lineCount, 2, '首轮请求应包含已选择的 LRC');
        assert.equal(context.scene.trackTitle, 'song', '首轮请求应包含从文件名解析的歌名');
        assert.equal(context.scene.artist, 'smoke', '首轮请求应包含从文件名解析的歌手');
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
        send({
          content: artifact + (action ? fenced('director-actions', { actions: [action], versionSummary }) : ''),
        }) +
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
let child;
let logs = '';
async function startDesktop() {
  let startupError;
  logs = '';
  child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  child.on('error', (error) => {
    startupError = error;
  });
  for (const pipe of [child.stdout, child.stderr])
    pipe.on('data', (chunk) => {
      logs = (logs + chunk).slice(-16384);
    });
  return waitForPage(
    child,
    () => logs,
    (url) => url.startsWith('file:') && url.endsWith('/resources/renderer/index.html'),
    () => startupError
  );
}

async function auditColdStart(url, restart) {
  const socket = new WebSocket(url);
  const signal = AbortSignal.timeout(20000);
  await once(socket, 'open', { signal });
  try {
    const action = async function (checkRestored) {
      const deadline = Date.now() + 12000;
      while (!document.querySelector('.app-sidebar__recent-item') && Date.now() < deadline)
        await new Promise((r) => setTimeout(r, 50));
      const api = window.electronAPI;
      if (!checkRestored) {
        document.querySelector('.app-sidebar__foot-item').click();
        const pick = async (selector, label) => {
          let element;
          while (
            !(element = [...document.querySelectorAll(selector)].find(
              (el) => el.getClientRects().length && el.textContent.includes(label)
            )) &&
            Date.now() < deadline
          )
            await new Promise((r) => setTimeout(r, 50));
          if (!element) throw new Error('未找到设置项 ' + label);
          element.click();
        };
        await pick('.settings-dialog__nav-item', '外观与主题');
        await pick('.appearance-panel .base-segmented__option', '浅色美术纸');
        document.querySelector('.settings-dialog .base-dialog__close, .base-dialog__close--floating').click();
        await pick('.app-sidebar__recent-item', '午夜慢板');
        await pick('.director-sidebar [role="radio"]', '手动调整');
        await pick('.controls-panel [role="tab"]', '歌词');
        if (!(await api.window.getState()).isMaximized) await api.window.maximize();
      }
      const project = (await api.musicVisual.listProjects()).find((item) => item.prompt?.includes('午夜慢板'));
      while (
        (!matchMedia('(prefers-color-scheme: light)').matches || !(await api.window.getState()).isMaximized) &&
        Date.now() < deadline
      )
        await new Promise((r) => setTimeout(r, 50));
      if (!project) throw new Error('找不到关窗测试工程');
      if (!checkRestored) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        if ((await api.musicVisual.getProject(project.id)).updatedAt !== project.updatedAt)
          throw new Error('仅打开工程触发了自动保存');
      } else if ((await api.musicVisual.getProject(project.id)).stage.channelWatermark !== '关窗保存验证') {
        throw new Error('关窗丢失最后一次编辑');
      }
      return {
        maximized: (await api.window.getState()).isMaximized,
        theme: document.documentElement.dataset.theme,
        versions: project ? (await api.musicVisual.listMessages(project.id)).filter((m) => m.snapshot).length : 0,
      };
    };
    const replies = on(socket, 'message', { signal });
    // CDP 列出文件地址时，旧的空白文档可能还在卸载。仅轮询无副作用的就绪探针。
    let ready = false;
    while (!ready) {
      socket.send(
        JSON.stringify({
          id: 0,
          method: 'Runtime.evaluate',
          params: {
            expression:
              "location.protocol === 'file:' && document.readyState === 'complete' && !!document.querySelector('.app-shell')",
            returnByValue: true,
          },
        })
      );
      const {
        value: [event],
      } = await replies.next();
      const probe = JSON.parse(event.data);
      if (probe.error && !/Execution context was destroyed|Cannot find context/.test(probe.error.message))
        throw new Error(probe.error.message);
      ready = probe.result?.result?.value === true;
      if (!ready) await delay(50);
    }
    socket.send(
      JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression: '(' + action + ')(' + restart + ')', awaitPromise: true, returnByValue: true },
      })
    );
    for await (const [event] of replies) {
      const out = JSON.parse(event.data);
      if (out.id !== 1) continue;
      assert.deepEqual(
        out.result?.result?.value,
        { maximized: true, theme: 'light', versions: 3 },
        JSON.stringify(out)
      );
      break;
    }
    if (process.platform !== 'darwin') {
      const closed = once(child, 'exit', { signal });
      socket.send(
        JSON.stringify({
          id: 2,
          method: 'Runtime.evaluate',
          params: {
            expression: restart
              ? 'window.electronAPI.window.close()'
              : `
            (()=>{
              const field=document.querySelector('input#lyrics-channel-mark');
              if(!field)throw new Error('未找到频道印记输入框');
              field.value='关窗保存验证';
              field.dispatchEvent(new Event('input',{bubbles:true}));
              queueMicrotask(()=>window.electronAPI.window.close());
            })()
          `,
          },
        })
      );
      const [code] = await closed;
      assert.equal(code, 0, '通过原生窗口关闭后进程应正常退出');
    } else {
      const closed = once(child, 'exit', { signal });
      child.kill('SIGTERM');
      await closed;
    }
  } finally {
    socket.close();
  }
}

try {
  const url = await startDesktop();
  const encoder = join(dirname(executable), 'resources/app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg.exe');
  const fixtures = await prepareMediaFixtures(encoder, profile);
  const info = await inspectPage(url, provider.url, fixtures);
  await assert.rejects(access(join(profile, 'assets', info.deletedAssetOwner)), { code: 'ENOENT' });
  assert.ok((await stat(info.moviePath)).size > 0, '成片非空');
  assert.ok(!relative(profile, info.moviePath).startsWith('..'), '成品应在本次冒烟临时目录');
  const probe = spawnSync(encoder, ['-hide_banner', '-i', info.moviePath, '-f', 'null', '-'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  assert.equal(probe.status, 0, probe.stderr);
  assert.match(probe.stderr, /Video: h264/);
  assert.match(probe.stderr, /Audio: aac/);
  assert.match(probe.stderr, /Duration: 00:00:02/);
  const frame = spawnSync(
    encoder,
    [
      '-v',
      'error',
      '-i',
      info.photoMovie,
      '-frames:v',
      '1',
      '-vf',
      'scale=160:90',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { windowsHide: true, timeout: 30000 }
  );
  assert.equal(frame.status, 0, frame.stderr.toString());
  const edge = (9 * 160 + 80) * 3;
  const middle = (36 * 160 + 70) * 3;
  assert.ok(
    frame.stdout[edge] > 100 && frame.stdout[middle + 1] > 100 && frame.stdout[middle + 2] > 35,
    '离线成片应同时保留红边、绿色主体和蓝色叠加层'
  );
  const silent = spawnSync(encoder, ['-hide_banner', '-i', info.silentMovie, '-f', 'null', '-'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  assert.equal(silent.status, 0, silent.stderr);
  assert.match(silent.stderr, /Video: h264/);
  assert.doesNotMatch(silent.stderr, /Audio:/);
  assert.match(silent.stderr, /Duration: 00:00:05\.00/, '纯视觉导出不受慢放声场影响');
  const slowed = spawnSync(encoder, ['-hide_banner', '-i', info.slowedMovie, '-f', 'null', '-'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  assert.equal(slowed.status, 0, slowed.stderr);
  const tail = spawnSync(
    encoder,
    [
      '-loglevel',
      'error',
      '-ss',
      String(info.slowedDuration - 0.75),
      '-i',
      info.slowedMovie,
      '-t',
      '0.4',
      '-ac',
      '1',
      '-ar',
      '8000',
      '-f',
      'f32le',
      'pipe:1',
    ],
    { windowsHide: true, timeout: 20000 }
  );
  assert.equal(tail.status, 0);
  const samples = new Float32Array(Uint8Array.from(tail.stdout).buffer);
  const rms = Math.sqrt(samples.reduce((sum, n) => sum + n * n, 0) / samples.length);
  assert.ok(samples.length > 2400 && rms > 0.0001, '慢放尾音异常 RMS ' + rms);
  console.log('慢放成片尾段 RMS', rms);
  assert.match(slowed.stderr, /Video: h264/);
  assert.match(slowed.stderr, /Audio: aac/);
  const duration = Number(/Duration: 00:00:([\d.]+)/.exec(slowed.stderr)?.[1]);
  assert.ok(
    Math.abs(duration - info.slowedDuration) <= 1 / 30 + 0.01,
    '裁剪、慢放成片时长 ' + duration + ' 预期 ' + info.slowedDuration
  );
  assert.equal(info.flagshipMovies.length, 2);
  for (const path of info.flagshipMovies) {
    const frame = spawnSync(
      encoder,
      [
        '-v',
        'error',
        '-i',
        path,
        '-frames:v',
        '1',
        '-vf',
        'scale=48:27',
        '-pix_fmt',
        'rgb24',
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      { windowsHide: true, timeout: 60000 }
    );
    assert.equal(frame.status, 0, frame.stderr.toString());
    assert.equal(frame.stdout.length, 48 * 27 * 3);
    assert.ok(
      Math.max(...frame.stdout) > 50 && Math.max(...frame.stdout) - Math.min(...frame.stdout) > 30,
      '旗舰成品首帧有有效色域'
    );
  }
  await auditColdStart(url, false);
  await auditColdStart(await startDesktop(), true);
  console.log('工程只读打开未改时间戳，关窗前最后一次编辑已在冷启动恢复');
  verifyRaceServer(provider.server);
  assert.deepEqual(provider.errors, []);
  assert.deepEqual(provider.requests, [
    'turn',
    'reflect',
    'followup',
    'glsl',
    'select-scene',
    'no-visual',
    'no-repair',
    'no-repair',
    'quick',
    'quick-repair',
    'regenerate',
    'photo-pinned',
    'photo',
    'photo-retry',
    'empty-camera',
    'repair-camera',
  ]);
  const { version } = JSON.parse(await readFile(new URL('../../../../package.json', import.meta.url), 'utf8'));
  assert.equal(info.version, version);
  console.log(
    'PrismReel ' +
      info.version +
      ' 免安装冒烟通过。六席 × 三画幅、28 次切换、双主题 1200×760、4 格式与 7 声场、首轮音轨与追问封面、4 次流式并发、取消重试、图片双层合成、三维空镜头修复、6 部 MP4 与冷启动恢复通过。'
  );
} catch (error) {
  if (logs) console.error(logs);
  if (provider.errors.length) console.error(provider.errors);
  throw error;
} finally {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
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
