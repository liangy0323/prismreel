/**
 * 从已有图片和光效的竖屏舞台开始，通过正常导演对话检查进度条、两侧时间码和版本持久化。
 * 由隔离页面执行，只返回像素计数及断言结果。
 */
export async function verifyForeground({
  api,
  projectId,
  director,
  stage,
  asset,
  image,
  audio,
  inspiration,
  legacy,
  renderBackdrop,
  blackSource,
}) {
  const projects = window.electronAPI.musicVisual;
  const original = {
    ...stage.value,
    shaderId: 'image-backdrop',
    backgroundImage: { ...api.DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, ...asset, url: '', overlayOpacity: 0.28 },
    customFragmentShader: [
      '#version 300 es',
      'precision highp float;',
      'uniform float uTime;',
      'uniform float uBeat;',
      'out vec4 outColor;',
      'void main() { outColor = vec4(0.18 + 0.1 * sin(gl_FragCoord.x * 0.08 + uTime), 0.38, 0.5, 1.0); }',
    ].join('\n'),
  };
  const fixture = inspiration ? { ...stage.value, shaderId: inspiration } : original;
  const saved = await projects.saveProject(projectId, { stage: JSON.parse(JSON.stringify(fixture)) });
  stage.value = saved.stage;
  const bg = document.createElement('canvas');
  const fg = document.createElement('canvas');
  const engine = new api.MusicVisualEngine(bg, fg, true);
  const mixed = document.createElement('canvas');
  mixed.width = 540;
  mixed.height = 960;
  const ctx = mixed.getContext('2d', { willReadFrequently: true });
  const pixels = () => new Uint32Array(ctx.getImageData(0, 0, 540, 960).data.buffer);
  const frame = {
    ...api.DEFAULT_PREVIEW_AUDIO_SAMPLE,
    durationSec: audio.durationSec,
    trimStartSec: 0,
    trimEndSec: audio.durationSec,
    spectrum: new Array(32).fill(0.2),
  };
  const render = async (value) => {
    const scene = api.toVisualScene(value);
    await engine.prepareScene(scene);
    const overlay = {
      trackTitle: value.trackTitle,
      artist: value.artist,
      channelWatermark: '',
      lyrics: [],
      enable8D: false,
      effectiveRate: value.playbackRate,
      backgroundImage: value.backgroundImage?.assetId === asset.assetId ? image : null,
    };
    if (!engine.renderAt(45, frame, scene, overlay, 1)) throw new Error('前景试绘失败。');
    ctx.drawImage(bg, 0, 0);
    const background = pixels();
    const [redL, , blueL] = ctx.getImageData(135, 480, 1, 1).data;
    const [redR, , blueR] = ctx.getImageData(405, 480, 1, 1).data;
    ctx.drawImage(fg, 0, 0);
    const merged = pixels();
    // 在合成帧中找改变了背景的像素。分别检查横线、已播放时间与总时长，不能只靠参数断言。
    const count = (x0, y0, x1, y1) => {
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let i = y * 540 + x0; i < y * 540 + x1; i++) if (merged[i] !== background[i]) n++;
      }
      return n;
    };
    return {
      background,
      merged,
      hasImage: redL > blueL + 30 && blueR > redR + 30,
      title: inspiration ? count(110, 75, 430, 155) : count(110, 385, 430, 495),
      bar: count(110, 764, 430, 777),
      left: count(110, 777, 175, 803),
      right: count(365, 777, 430, 803),
    };
  };
  const same = (a, b) => a.every((pixel, i) => pixel === b[i]);
  // 关闭后期，复用 320×180 的同帧读回，验证旧项目、纯黑和弱光渐变的真实混合结果。
  const verifyBlend = async () => {
    const probe = (overlayBlendMode, overlayOpacity, customFragmentShader = blackSource, offline = false) =>
      renderBackdrop(
        {
          ...original,
          aspectRatio: '16:9',
          vignette: 36,
          postFx: { preset: 'clean' },
          backgroundImage: { ...original.backgroundImage, overlayBlendMode, overlayOpacity },
          customFragmentShader,
        },
        offline
      );
    for (const invalid of [
      blackSource.replaceAll('outColor', 'otherOutput'),
      blackSource.replace('precision', '#define VALUE 1\nprecision'),
    ]) {
      if (engine.compileCustomShader(invalid, undefined, original).ok) throw new Error('提交前漏检违规光效。');
      const issue = await probe('screen', 0.28, invalid).then(
        () => '',
        (error) => error.message
      );
      if (!issue.includes('图片叠加光效编译失败')) throw new Error('违规光效缺少明确错误。');
    }
    const blackResult = engine.compileCustomShader(blackSource, undefined, original);
    if (blackResult.ok || !blackResult.error?.includes('全黑')) throw new Error('首次全黑光效未被拦截。');
    const collision = blackSource
      .replace(
        'void main()',
        'float prismReelOverlayMain=0.2; float uPrismReelScreenGain=0.3; // main\nvoid /* main */ main()'
      )
      .replace('0.,0.,0.,1.', 'prismReelOverlayMain,uPrismReelScreenGain,0.,1.');
    if (!engine.compileCustomShader(collision, undefined, original).ok) throw new Error('宿主增益与模型变量冲突。');
    const base = await probe('screen', 0);
    const black = await probe('screen', 0.28);
    const legacyBlack = await probe(undefined, 0.28);
    const normal = await probe('normal', 0.28);
    if (!same(base, black) || same(base, normal) || !same(legacyBlack, normal))
      throw new Error('纯黑滤色改变底图，或旧项目普通混合不兼容。');
    const gradient = blackSource.replace('0.,0.,0.,1.', 'gl_FragCoord.x / 320.,0.12,1.2,0.');
    let maxError = 0;
    for (const opacity of [0.15, 0.28, 0.8]) {
      const actual = await probe('screen', opacity, gradient);
      const exported = await probe('screen', opacity, gradient, true);
      if (!same(actual, exported)) throw new Error('滤色预览与离屏导出帧不一致。');
      for (let x = 0; x < 320; x++) {
        const fx = [(x + 0.5) / 320, 0.12, 1];
        for (let c = 0; c < 3; c++) {
          const n = (90 * 320 + x) * 4 + c;
          const expected = base[n] + (255 - base[n]) * fx[c] * Math.min(0.45, opacity);
          maxError = Math.max(maxError, Math.abs(actual[n] - expected));
        }
      }
    }
    if (maxError > 2) throw new Error('滤色光效增益或通道钳制不正确。');
    return { blackUnchanged: true, normalCompatible: true, exportMatched: true, maxError: Number(maxError.toFixed(2)) };
  };
  // 仅屏蔽这次允许变化的字段，其余配置包括着色器、构图和前景开关都必须保留。
  const protectedFields = ({ foreground, ...rest }) =>
    JSON.stringify({
      ...rest,
      title: foreground?.title ?? true,
      watermarkVisible: foreground?.watermark ?? true,
      spatialRailVisible: foreground?.spatialRail ?? true,
    });
  try {
    const blend = inspiration ? undefined : await verifyBlend();
    // 重写着色器时，纯注释变化要被拒绝，仅在节拍出现时生效的修改仍应被接受。
    const source = original.customFragmentShader;
    const comment = engine.compileCustomShader(source + '\n// unchanged', source, saved.stage);
    const beat = engine.compileCustomShader(source.replace('0.38,', '0.38 + 0.2 * uBeat,'), source, saved.stage);
    if (comment.ok || !comment.error?.includes('未检测到像素变化') || !beat.ok)
      throw new Error('GLSL 重写验证未区分注释改动和节拍光效。');
    const initial = await render(saved.stage);
    const plain = await render({
      ...saved.stage,
      backgroundImage: { ...saved.stage.backgroundImage, overlayOpacity: 0 },
    });
    const hasTrack = ({ bar, left, right }) => bar > 500 && left > 10 && right > 10;
    if (
      !initial.title ||
      !hasTrack(initial) ||
      (!inspiration && (!initial.hasImage || same(initial.background, plain.background)))
    )
      throw new Error('初始底图、标题、进度条、时间码或光效缺失。');
    const rows = [];
    for (const [i, prompt] of ['去掉进度条', '把进度条加回来'].entries()) {
      const start = performance.now();
      await director.submit({ prompt, modelId: 'audit', attachments: [] });
      const ms = Math.round(performance.now() - start);
      const message = director.messages.value.at(-1);
      const current = stage.value;
      const view = await render(current);
      const restored = await projects.getProject(projectId);
      const reopened = await render(restored.stage);
      const visible = i === 1;
      const trackOk = visible
        ? hasTrack(view) && same(view.merged, initial.merged)
        : view.bar + view.left + view.right === 0 &&
          view.merged.every((pixel, index) => {
            const y = Math.floor(index / 540);
            return pixel === (y >= 764 && y < 803 ? view.background[index] : initial.merged[index]);
          });
      const unchanged =
        same(view.background, initial.background) && protectedFields(current) === protectedFields(saved.stage);
      const persisted =
        restored.activeVersionId === message?.id &&
        (restored.stage.foreground?.progress ?? true) === visible &&
        protectedFields(restored.stage) === protectedFields(saved.stage) &&
        same(view.merged, reopened.merged);
      const actions = message?.actionTrace?.filter(({ status }) => status === 'applied') ?? [];
      const targeted = actions.length === 1 && actions[0].tool === 'set_foreground_visibility';
      rows.push({
        step: i + 1,
        blend: i === 0 ? blend : undefined,
        ms,
        bar: view.bar,
        elapsed: view.left,
        duration: view.right,
        trackOk,
        targeted,
        unchanged,
        persisted,
        pass: Boolean(
          message?.snapshot &&
          (current.foreground?.progress ?? true) === visible &&
          targeted &&
          trackOk &&
          unchanged &&
          persisted
        ),
      });
    }
    // 不复用固定说法，验证同一条指令涉及多个对象、后续省略主语和只读问答的情况。
    if (inspiration || legacy) return rows;
    const followups = [
      '把歌名和底下那排计时都藏起来，保留原图和光效。',
      '把歌名加回来，底下那排还是别显示。顺便把叠加光效强度调到 15%。',
      '现在光效强度是多少？只告诉我答案，保持画面不变。',
    ];
    for (const [i, prompt] of followups.entries()) {
      const previous = director.activeVersionId.value;
      const start = performance.now();
      await director.submit({ prompt, modelId: 'audit', attachments: [] });
      const ms = Math.round(performance.now() - start);
      const message = director.messages.value.at(-1);
      const current = stage.value;
      const view = await render(current);
      const restored = await projects.getProject(projectId);
      const title = i !== 0;
      const opacity = i === 0 ? 0.28 : 0.15;
      const expected = {
        ...saved.stage,
        foreground: { title, progress: false },
        backgroundImage: { ...saved.stage.backgroundImage, overlayOpacity: opacity },
      };
      const exact = (value) =>
        protectedFields(value) === protectedFields(expected) && value.foreground?.progress === false;
      const trackOk = view.bar + view.left + view.right === 0;
      const titleOk = title ? view.title > 0 : view.title === 0;
      const persisted = exact(restored.stage) && same(view.merged, (await render(restored.stage)).merged);
      const expectedVersion = i === 2 ? previous : message?.id;
      const versionOk =
        !!expectedVersion &&
        restored.activeVersionId === expectedVersion &&
        (i === 2 ? !message?.snapshot && /15\s*%|0\.15/.test(message?.content ?? '') : !!message?.snapshot);
      const pass =
        exact(current) &&
        trackOk &&
        titleOk &&
        versionOk &&
        persisted &&
        (i === 0 ? same(view.background, initial.background) : !same(view.background, initial.background));
      rows.push({
        step: i + 3,
        ms,
        trackOk,
        titleOk,
        opacity: current.backgroundImage?.overlayOpacity,
        versionOk,
        persisted,
        pass,
      });
    }
    return rows;
  } finally {
    engine.dispose();
  }
}
