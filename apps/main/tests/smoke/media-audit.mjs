import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** 用随包 FFmpeg 在本次隔离 profile 中生成真实音轨与内嵌 JPEG 。 */
export async function prepareMediaFixtures(encoderPath, profile) {
  const dir = join(profile, 'media-fixtures');
  await mkdir(dir, { recursive: true });
  const encode = (args) => {
    const task = spawnSync(encoderPath, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', ...args], {
      encoding: 'utf8',
      windowsHide: true,
    });
    if (task.error || task.status !== 0) throw task.error ?? new Error(task.stderr);
  };
  const cover = join(dir, 'cover.jpg');
  encode(['-f', 'lavfi', '-i', 'color=c=teal:s=96x96', '-frames:v', '1', cover]);
  const lyrics =
    '[ar:测试]\n[ti:双语]\n[00:01.001][00:02.250]雨落\n[00:02.250]Rain falls\n\n[00:04.125]灯影\n[00:07.100]';
  const tracks = [];
  for (const [extension, duration, mime, codec] of [
    ['wav', 0.4, 'audio/wav', 'pcm_s16le'],
    ['mp3', 2.4, 'audio/mpeg', 'libmp3lame'],
    ['flac', 181, 'audio/flac', 'flac'],
    ['m4a', 10, 'audio/mp4', 'aac'],
  ]) {
    const name = 'audit-' + extension + '.' + extension;
    const path = join(dir, name);
    const args = ['-f', 'lavfi', '-i', 'sine=frequency=410:sample_rate=16000:duration=' + duration];
    if (extension !== 'wav')
      args.push(
        '-i',
        cover,
        '-map',
        '0:a',
        '-map',
        '1:v',
        '-c:v',
        'copy',
        '-disposition:v',
        'attached_pic',
        '-metadata:s:v',
        'title=Album cover',
        '-metadata:s:v',
        'comment=Cover (front)'
      );
    if (extension === 'flac')
      args.push('-metadata', 'title=山雨', '-metadata', 'artist=远山', '-metadata', 'lyrics=[00:01.00]雨声');
    args.push('-c:a', codec, path);
    encode(args);
    tracks.push({ name, path, mime, duration, data: (await readFile(path)).toString('base64') });
  }
  await writeFile(join(dir, 'audit-wav.lrc'), lyrics);
  return { tracks, lyrics };
}

/** 通过原生文件 input、手动调整、舞台时间轴与真实 IPC 实测；调用方随后导出保留的裁剪工程。 */
export async function auditMedia({ waitFor, getVisible, click, clickText, projectId: existingId }, fixtures) {
  const api = window.electronAPI.musicVisual;
  const input = () => document.querySelector('.project-editor > input[type=file]');
  const attach = (target, ...selection) => {
    const files = new DataTransfer();
    for (const file of selection) files.items.add(file);
    target.files = files.files;
    target.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const replaceAudio = (track) =>
    attach(
      input(),
      new File([Uint8Array.from(atob(track.data), (c) => c.charCodeAt(0))], track.name, { type: track.mime })
    );
  const wave = () => {
    const canvas = document.querySelector('.stage-timeline__canvas');
    if (!canvas || document.querySelector('.stage-timeline__wave-status')) return false;
    return canvas
      .getContext('2d')
      .getImageData(0, 0, canvas.width, canvas.height)
      .data.some((v, i) => i % 4 === 3 && v > 10);
  };
  const projects = await api.listProjects();
  const projectId =
    existingId ??
    projects.find((record) => record.title === document.querySelector('.project-title__name')?.textContent.trim())?.id;
  if (!projectId) throw new Error('找不到当前工程的持久化编号');
  const waitTrack = async (track) => {
    await waitFor(
      async () => {
        if (document.querySelector('.stage-timeline__track-name')?.title !== track.name || !wave()) return false;
        const project = await api.getProject(projectId);
        if (!project.audioId) return false;
        const current = await api.readAudioFile({ projectId, audioId: project.audioId });
        return current.fileName === track.name && Math.abs(project.trim.endSec - track.duration) < 0.15 && project;
      },
      track.name + ' 解码、波形与 SQLite 落盘',
      40000
    );
  };
  const [wav, mp3, flac, m4a] = fixtures.tracks;
  const originalTitle = document.querySelector('.project-title__name').textContent.trim();
  const demoTitle = originalTitle === '海边落日' ? '烟雨江南' : '海边落日';
  await click('.app-sidebar__primary-item');
  await clickText('.demo-card', demoTitle);
  await click('.inspiration-preview__create:not(:disabled)');
  const testProject = await waitFor(async () => {
    if (document.querySelector('.project-title__name')?.textContent.trim() !== demoTitle) return false;
    return (await api.listProjects()).find((project) => !projects.some(({ id }) => project.id === id));
  }, '独立图片导入工程');
  try {
    for (const track of fixtures.tracks) {
      const { audioId } = await api.importAudioAsset({
        projectId: testProject.id,
        fileName: track.name,
        sourcePath: track.path,
      });
      const ref = { projectId: testProject.id, audioId };
      if (track === flac) {
        const info = await api.resolveLyrics(ref);
        if (
          info.source !== 'embedded' ||
          info.trackTitle !== '山雨' ||
          info.artist !== '远山' ||
          !info.text.includes('雨声')
        )
          throw new Error('FLAC 内嵌歌词或歌名、歌手提取失败 ' + JSON.stringify(info));
      }
      const cover = await api.resolveCover({ ...ref, allowOnline: false });
      if (
        cover.source !== (track === wav ? 'sibling' : 'embedded') ||
        !cover.primary?.dataUrl.startsWith('data:image/jpeg;')
      )
        throw new Error(track.name + ' 封面提取失败: ' + cover.source);
      if (track === wav && (await api.resolveLyrics(ref)).text !== fixtures.lyrics)
        throw new Error('同目录 LRC 未能恢复');
    }
    await clickText('.director-sidebar [role="radio"]', '手动调整');
    await clickText('.controls-panel [role="tab"]', '画面');
    await getVisible('.controls-visual');
    const imageInput = document.querySelector('.controls-visual input[type="file"]');
    const canvas = document.createElement('canvas');
    canvas.width = 3000;
    canvas.height = 64;
    const imageContext = canvas.getContext('2d');
    const originalCreateURL = URL.createObjectURL,
      originalRevokeURL = URL.revokeObjectURL;
    const allocated = new Set(),
      revoked = new Set();
    URL.createObjectURL = (blob) => {
      const url = originalCreateURL.call(URL, blob);
      if (blob.type.startsWith('image/')) allocated.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      revoked.add(url);
      originalRevokeURL.call(URL, url);
    };
    try {
      for (let i = 0; i < 13; i++) {
        imageContext.fillStyle = 'rgb(' + i * 16 + ',77,99)';
        imageContext.fillRect(0, 0, canvas.width, canvas.height);
        const image = new File(
          [await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))],
          'art-' + i + '.png',
          { type: 'image/png' }
        );
        attach(imageInput, image);
        await waitFor(async () => {
          const bg = (await api.getProject(testProject.id)).stage?.backgroundImage;
          return bg?.fileName === image.name && bg.width === 2560 && bg.height === 55;
        }, '保存受控背景 ' + i);
      }
      const evicted = [...allocated].filter((url) => revoked.has(url));
      if (evicted.length < 1 || allocated.size - evicted.length > 12)
        throw new Error('背景图片 LRU 没有释放第 13 张之前的位图');
      document.querySelector('.app-sidebar__recent-item--active + .app-sidebar__more').click();
      await clickText('.app-sidebar__menu button', '删除作品');
      await clickText('[role="dialog"] button', '删除');
      await waitFor(async () => !(await api.getProject(testProject.id)), '工程和素材清理');
      await waitFor(() => [...allocated].every((url) => revoked.has(url)), '离开制作台释放全部图片 URL');
    } finally {
      URL.createObjectURL = originalCreateURL;
      URL.revokeObjectURL = originalRevokeURL;
    }
  } finally {
    if (await api.getProject(testProject.id)) await api.deleteProject(testProject.id);
  }
  await clickText('.app-sidebar__recent-item', originalTitle);
  await getVisible('.stage-timeline');
  for (const track of [wav, mp3, flac]) {
    replaceAudio(track);
    await waitTrack(track);
  }
  const before = await waitFor(async () => {
    const project = await api.getProject(projectId);
    return project.lyrics.some((line) => line.text === '雨声') && project;
  }, 'FLAC 标签及内嵌歌词完成保存');
  attach(
    input(),
    new File(['损坏的音频'], 'damaged.mp3', { type: 'audio/mpeg' }),
    new File(['[00:00.00]错误的歌词'], 'damaged.lrc', { type: 'text/plain' })
  );
  await waitFor(() => document.body.textContent.includes('无法读取所选音频'), '损坏音频清晰提示');
  // 强制发生后续工程保存，避免在防抖写入前读取旧记录而误判通过。
  const ratio = before.stage.aspectRatio === '1:1' ? '16:9' : '1:1';
  await clickText('[aria-label="画幅比例切换"] [role="radio"]', ratio);
  const after = await waitFor(async () => {
    const project = await api.getProject(projectId);
    return project.stage.aspectRatio === ratio && project;
  }, '损坏音频后继续编辑并落盘');
  if (after.audioId !== before.audioId) throw new Error('损坏音频覆盖了已保存音轨');
  if (
    JSON.stringify(after.trim) !== JSON.stringify(before.trim) ||
    JSON.stringify(after.lyrics) !== JSON.stringify(before.lyrics) ||
    after.stage.trackTitle !== before.stage.trackTitle ||
    after.stage.artist !== before.stage.artist
  )
    throw new Error('损坏音频改变了已保存的裁剪、歌词或歌曲信息');
  await waitTrack(flac);
  await click('[aria-label="播放预览"]');
  await getVisible('[aria-label="暂停预览"]');
  await click('[aria-label="暂停预览"]');
  await clickText('[aria-label="画幅比例切换"] [role="radio"]', before.stage.aspectRatio);
  replaceAudio(flac);
  replaceAudio(m4a);
  await waitTrack(m4a);
  await clickText('.director-sidebar [role="radio"]', '手动调整');
  await clickText('.controls-panel [role="tab"]', '歌词');
  attach(
    document.querySelector('.controls-lyrics input[type=file]'),
    new File([fixtures.lyrics], 'audit.lrc', { type: 'text/plain' })
  );
  await waitFor(async () => {
    const { lyrics } = await api.getProject(projectId);
    return lyrics.length === 3 && lyrics[1].translation === 'Rain falls' && lyrics[2].timeSec === 4.125;
  }, 'LRC 毫秒、双时间戳、空行与译行');
  const waveTrack = await getVisible('.stage-timeline__wave-track');
  const seek = (sec) => {
    const box = waveTrack.getBoundingClientRect();
    waveTrack.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, clientX: box.left + (box.width * sec) / m4a.duration })
    );
    waveTrack.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  };
  seek(2.8);
  await waitFor(
    () => document.querySelector('.project-editor__engine-foreground')?.getAttribute('aria-label') === '雨落',
    '双语歌词当前句'
  );
  seek(4.19);
  const caption = () => document.querySelector('.project-editor__engine-foreground')?.getAttribute('aria-label');
  await waitFor(() => caption() === '灯影', '原始歌词 4.125 秒');
  await clickText('.controls-lyrics__offset-actions button', '+0.2s');
  await waitFor(() => caption() === '雨落', '正向字幕延迟与画布共享方向');
  await clickText('.controls-lyrics__offset-actions button', '归零');
  seek(2.8);
  await clickText('.controls-panel [role="tab"]', '画面');
  const foreground = await getVisible('.project-editor__engine-foreground');
  const paint = CanvasRenderingContext2D.prototype.fillText;
  const seen = new Set();
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, width) {
    if (this.canvas === foreground && (text === 'Rain falls' || text === '雨落')) {
      const point = this.getTransform().transformPoint({ x, y });
      const half = (Math.min(width ?? Infinity, this.measureText(text).width) * this.getTransform().a) / 2;
      if (point.x - half >= 0 && point.x + half <= foreground.width && point.y > 0 && point.y < foreground.height)
        seen.add(text);
    }
    return paint.apply(this, arguments);
  };
  try {
    for (const title of ['3D 复古黑胶唱片机', '星空钢琴', '3D DJ 舞台', '海边落日', '烟雨江南', '流体丝绸极光']) {
      document.querySelectorAll('.controls-visual .base-select__trigger')[0].click();
      await clickText('[role="option"]', title);
      for (const ratio of ['1:1', '9:16', '16:9']) {
        await clickText('[aria-label="画幅比例切换"] [role="radio"]', ratio);
        await waitFor(async () => (await api.getProject(projectId)).stage.aspectRatio === ratio, '字幕画幅 ' + ratio);
        seen.clear();
        seek(2.76);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        seek(2.8);
        await waitFor(() => seen.size === 2, title + ' ' + ratio + ' 双语字幕位于画幅内');
      }
    }
  } finally {
    CanvasRenderingContext2D.prototype.fillText = paint;
  }
  await clickText('.controls-panel [role="tab"]', '声场');
  const radios = [...document.querySelectorAll('.controls-audio [role=radio]')];
  if (radios.length !== 7) throw new Error('声场数不等于 7');
  await click('.stage-timeline__play-btn');
  for (const radio of radios) {
    radio.click();
    await waitFor(() => radio.getAttribute('aria-checked') === 'true', '声场 ' + radio.textContent);
  }
  await clickText('.controls-audio [role=radio]', 'Slowed');
  const slider = await getVisible('.controls-audio input[aria-label="慢放倍速"]');
  slider.value = '0.80';
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  await waitFor(() => document.querySelector('.controls-audio__pill')?.textContent.includes('0.80x'), '音轨 0.80 倍速');
  if (document.querySelector('.stage-timeline__play-btn')?.getAttribute('aria-pressed') === 'true')
    await click('.stage-timeline__play-btn');
  await clickText('.project-editor__stage-bar button', '片段裁剪');
  const trackBox = await getVisible('.trim-popover__wave-box');
  const drag = (which, from, to) => {
    const box = trackBox.getBoundingClientRect();
    const event = (kind, time) =>
      new PointerEvent(kind, { bubbles: true, clientX: box.left + (box.width * time) / m4a.duration });
    trackBox.querySelector('.trim-popover__handle--' + which).dispatchEvent(event('pointerdown', from));
    trackBox.dispatchEvent(event('pointermove', to));
    trackBox.dispatchEvent(event('pointerup', to));
  };
  drag('start', 0, 1);
  await waitFor(() => document.querySelector('.trim-popover__range')?.textContent.includes('00:01'), '起点 1 秒');
  drag('end', 10, 6);
  const fade = await getVisible('.trim-popover__fade-toggle [role=switch]');
  if (fade.getAttribute('aria-checked') !== 'true') fade.click();
  await waitFor(async () => {
    const { trim, stage } = await api.getProject(projectId);
    return (
      Math.abs(trim.startSec - 1) < 0.02 &&
      Math.abs(trim.endSec - 6) < 0.02 &&
      trim.fadeInSec === 2 &&
      trim.fadeOutSec === 2 &&
      stage.audioFxPreset === 'slowed-reverb' &&
      stage.playbackRate === 0.8
    );
  }, '5 秒源片段、首尾淡化与慢放已保存');
  await clickText('.project-editor__stage-bar button', '片段裁剪');
  seek(1.01);
  await click('.stage-timeline__play-btn');
  await waitFor(
    () => document.querySelector('.project-editor__engine-foreground')?.getAttribute('aria-label') === '灯影',
    '慢放实时歌词跨句',
    10000
  );
  await click('.stage-timeline__play-btn');
  const durationSec = 6.25;
  await waitFor(
    () => document.querySelector('.stage-timeline__timecode')?.textContent.includes('00:06.25'),
    '成片时间轴 6.25 秒'
  );
  await clickText('.project-editor__stage-bar button', '导出 MP4');
  await waitFor(
    () => document.querySelector('.export-dialog')?.textContent.includes('6.3s'),
    '导出成片 6.25 秒的 1 位小数显示'
  );
  await click('.base-dialog__close');
  return {
    durationSec,
    formats: 4,
    soundFields: 7,
    embeddedCovers: 3,
    longTrackSec: 181,
    lyrics: 3,
    subtitleLayouts: 15,
    normalizedBackgrounds: 13,
    deletedOwner: testProject.id,
  };
}
