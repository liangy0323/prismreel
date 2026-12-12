/**
 * 在隐藏的制作台上下文执行合成素材对话。仅返回工具名、耗时和画面实测值。
 */
export async function runSession(api, projectId, useNativeTools, reference, foregroundCheck, inspiration, controls) {
  const { ref, createApp, createPinia, createDefaultStageParams, useMusicDirector, MusicVisualEngine } = api;
  const canvas = () => document.createElement('canvas');
  const sample = canvas();
  sample.width = sample.height = 256;
  const ctx = sample.getContext('2d');
  ctx.fillStyle = '#f34316';
  ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = '#0d79de';
  ctx.fillRect(128, 0, 128, 256);
  const image = new Image();
  image.src = sample.toDataURL();
  await image.decode();
  const asset = { assetId: 'sample-a', fileName: 'sample.png', width: 256, height: 256 };
  const audio = { title: '海边的夜', durationSec: 180, bpm: 86, sections: [] };
  const stage = ref(
    createDefaultStageParams({ title: audio.title, prompt: '原创', aspectRatio: foregroundCheck ? '9:16' : '16:9' })
  );
  const engine = new MusicVisualEngine(canvas(), canvas());
  const preview = new api.WebGLShaderRenderer(canvas(), true);
  const gl = preview.getContext();
  if (!gl || !engine.isWebGLSupported) throw new Error('WebGL2 不可用');
  let director;
  let reads = 0;
  const app = createApp({
    setup() {
      director = useMusicDirector({
        stage,
        projectId,
        original: !inspiration,
        // 新版走真实模型资料驱动的自动路由，旧版仅供相同输入的对照。
        useNativeTools: useNativeTools ? undefined : false,
        context: () => ({ audio, imageAssets: [asset], lyrics: { lineCount: 0 }, coverAvailable: false }),
        prepareContext: async (files) => (files.length ? [asset.assetId] : []),
        flushEdits: async () => {},
        resolveImage: async (id) => {
          if (id !== asset.assetId) throw new Error('未知图片');
          reads++;
          return image;
        },
        compile: {
          shader: (source, previous, value) => engine.compileCustomShader(source, previous, value),
          scene: async () => ({ ok: false, error: '本例只测试二维场景' }),
          imageAsset: async (id) => {
            if (id !== asset.assetId) throw new Error('未知图片');
            return { ...api.DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, ...asset, url: image.src };
          },
        },
      });
      return () => null;
    },
  });
  const pinia = createPinia();
  app.use(pinia);
  api.useModelStore(pinia).modelList = [{ id: 'audit', provider: 'deepseek', baseUrl: 'https://api.deepseek.com' }];
  app.mount(document.createElement('div'));

  // 同一时间和音频条件下读取合成帧。左橙右蓝标记用于核对实际底图与图像边界。
  const render = async (value, offline = false) => {
    const scene = api.toVisualScene(value);
    await preview.prepareScene(scene);
    const background = value.backgroundImage?.assetId === asset.assetId ? image : null;
    const args = [scene, 1.5, api.DEFAULT_PREVIEW_AUDIO_SAMPLE, 320, 180, null];
    const drawn = offline
      ? preview.renderFrameToTexture(...args, 1, background)
      : preview.renderFrame(...args, background);
    if (!drawn) throw new Error('舞台试绘失败');
    if (
      offline &&
      gl.getFramebufferAttachmentParameter(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME
      ) !== drawn
    )
      throw new Error('当前帧缓冲与离屏目标不一致。');
    const pixels = new Uint8Array(320 * 180 * 4);
    gl.readPixels(0, 0, 320, 180, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('无法读取画面');
    return pixels;
  };
  const tasks = controls
    ? [
        '用这张图做背景，铺满整个画面，稍稍压暗、加柔焦和缓慢漂移。不要叠加光效。',
        '开启 8D 环绕，但隐藏 8D 光轨，画面后期切换到纯净模式。',
        '后期切到电影胶片预设，声音改用 Slowed + Reverb 预设。其他不动。',
      ]
    : reference
      ? ['只参考这张图的颜色做全屏效果', '还是用刚才那张图做背景']
      : [
          '用这张图片作为场景的背景，然后叠加一些符合当前歌曲的元素',
          '图片缩小 20%，光效别动。',
          '光效淡一点，图片保持现在的大小。',
        ];
  const rows = [];
  const blackSource =
    '#version 300 es\nprecision highp float;\nout vec4 outColor;\nvoid main(){outColor=vec4(0.,0.,0.,1.);}';
  try {
    if (foregroundCheck)
      return await foregroundCheck({
        api,
        projectId,
        director,
        stage,
        asset,
        image,
        audio,
        inspiration,
        renderBackdrop: render,
        blackSource,
        legacy: !useNativeTools,
      });
    for (const [i, prompt] of tasks.entries()) {
      const previous = stage.value;
      const start = performance.now();
      await director.submit({
        prompt,
        modelId: 'audit',
        attachments: i ? [] : [{ kind: 'image', imageRole: 'auto', name: asset.fileName }],
      });
      const ms = Math.round(performance.now() - start);
      const message = director.messages.value.at(-1);
      const current = stage.value;
      const backdrop = current.backgroundImage;
      const zoom = backdrop?.zoom;
      const opacity = backdrop?.overlayOpacity ?? 0;
      const tools =
        message?.actionTrace?.map(({ tool, status }) => [/^[a-z0-9_]{1,40}$/.test(tool) ? tool : 'unknown', status]) ??
        [];
      const pixels = current.shaderId ? await render(current) : null;
      const contrast = (x) => (pixels ? pixels[(90 * 320 + x) * 4] - pixels[(90 * 320 + x) * 4 + 2] : 0);
      const visible =
        current.shaderId === 'image-backdrop' &&
        backdrop?.assetId === asset.assetId &&
        contrast(120) > 30 &&
        contrast(200) < -30;
      const sameShader = current.customFragmentShader === previous.customFragmentShader;
      let fxDelta = 0;
      let imageWidth = 0;
      if (visible) {
        const plain =
          current.customFragmentShader && opacity > 0
            ? await render({ ...current, backgroundImage: { ...backdrop, overlayOpacity: 0 } })
            : pixels;
        // 普通混合的纯黑层会压暗整张图，以同强度的纯黑层为基线，不能把压暗量当成光效。
        if (current.customFragmentShader && opacity > 0) {
          const black = await render({ ...current, customFragmentShader: blackSource });
          for (let n = 0; n < pixels.length; n++) fxDelta += Math.abs(black[n] - pixels[n]);
        }
        const saturation = (x) => Math.abs(plain[(90 * 320 + x) * 4] - plain[(90 * 320 + x) * 4 + 2]);
        for (let x = 0; x < 320; x++) {
          const center = x < 160 ? 120 : 200;
          if (saturation(x) > saturation(center) * 0.75) imageWidth++;
        }
      }
      const issue = message?.snapshot
        ? undefined
        : ([
            [/401|403|密钥|鉴权/i, 'auth'],
            [/超时|timeout/i, 'timeout'],
            [/网络|请求失败|连接中断/i, 'network'],
            [/429|限流/i, 'rate-limit'],
            [/编译|试绘/i, 'compile'],
            [/无效|失败|工具/i, 'tool'],
          ].find(([pattern]) => pattern.test(message?.content ?? ''))?.[1] ?? 'no-change');
      if (controls) {
        const imageOk =
          visible &&
          backdrop.fitMode === 'cover' &&
          backdrop.blur > 0 &&
          backdrop.drift > 0 &&
          backdrop.dim > api.DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.dim &&
          opacity === 0;
        const audioOk =
          i === 0 ||
          ((i === 1
            ? current.audioFxPreset === '8d-orbit' &&
              current.foreground?.spatialRail === false &&
              !current.enableSoundRail
            : current.audioFxPreset === 'slowed-reverb' && current.playbackRate === 0.86) &&
            current.audioFxIntensity > 0);
        const postOk =
          i === 0 ||
          (i === 1
            ? current.postFx.preset === 'clean'
            : current.postFx.preset === 'cinema' && current.postFx.bloom > 0 && current.postFx.grain > 0);
        const kept = i === 0 || JSON.stringify(backdrop) === JSON.stringify(previous.backgroundImage);
        rows.push({
          step: i + 1,
          tools,
          imageOk,
          audio: current.audioFxPreset,
          post: current.postFx.preset,
          spectrum: current.enableSoundRail,
          spatialRail: current.foreground?.spatialRail,
          audioOk,
          postOk,
          kept,
          fitMode: backdrop?.fitMode,
          blur: backdrop?.blur,
          drift: backdrop?.drift,
          dim: backdrop?.dim,
          pass: Boolean(message?.snapshot && imageOk && audioOk && postOk && kept),
        });
        continue;
      }
      const tests = reference
        ? [current.shaderId === 'custom' && !backdrop && reads > 0, visible]
        : [
            visible && backdrop.fitMode === 'contain' && zoom === 1 && fxDelta > 0 && Math.abs(imageWidth - 180) <= 5,
            visible &&
              zoom === 0.8 &&
              fxDelta > 0 &&
              Math.abs(imageWidth - 144) <= 5 &&
              sameShader &&
              opacity === previous.backgroundImage?.overlayOpacity,
            visible &&
              zoom === previous.backgroundImage?.zoom &&
              imageWidth === rows[1]?.imageWidth &&
              opacity > 0 &&
              opacity < previous.backgroundImage?.overlayOpacity &&
              fxDelta > 0 &&
              fxDelta < rows[1]?.fxDelta &&
              sameShader,
          ];
      rows.push({
        step: i + 1,
        ms,
        tools,
        mode: current.shaderId,
        fitMode: backdrop?.fitMode,
        zoom,
        opacity,
        blend: backdrop?.overlayBlendMode,
        visible,
        imageWidth,
        fxDelta,
        reads,
        issue,
        pass: Boolean(
          message?.snapshot && tests[i] && (reference || !useNativeTools || backdrop?.overlayBlendMode === 'screen')
        ),
      });
    }
    return rows;
  } finally {
    app.unmount();
    preview.dispose();
    engine.dispose();
  }
}
