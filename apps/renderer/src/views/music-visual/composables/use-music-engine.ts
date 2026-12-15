import { createSceneImages } from '../domain/scene-images';
import { ensureThreeSandboxConnected, resolveProgramSlotImages } from '../domain/three-sandbox-bridge';
import { AUDIO_FX_PRESETS } from '../data/preview';
import { resolveEffectiveAudioDsp } from '@prismreel/shared';
import type { Ref } from 'vue';

import type { MusicVisualScene, StageCompositionMetrics } from '@prismreel/shared';

import { MusicVisualEngine } from '@/engine/music-visual-engine';
import { createStoryboardEvaluator } from '@/engine/storyboard/storyboard-engine';

import { decodeImageUrl, toIpcPayload } from '@/utils';

import { toVisualScene } from '../domain/scene-reducer';
import type {
  EngineAudioFrame,
  ForegroundOverlayContext,
  MusicLyricLine,
  MusicStageParams,
  ResolveImage,
  ShaderCompileResult,
  ShaderTransitionSpec,
  MusicEngineController,
} from '@/types';

const silence = new Array<number>(32).fill(0);
const silentFrame: EngineAudioFrame = {
  bass: 0,
  mid: 0,
  high: 0,
  beat: 0,
  pan: 0,
  spectrum: silence,
  durationSec: 0,
  trimStartSec: 0,
  trimEndSec: 0,
};

/**
 * 将 Vue 编辑状态同步为普通渲染数据，绘制循环只读取引擎、音频与普通快照。
 */
export const useMusicEngine = (options: {
  resolveImage: ResolveImage;
  background: Readonly<Ref<HTMLCanvasElement | null>>;
  foreground: Readonly<Ref<HTMLCanvasElement | null>>;
  stage: Readonly<Ref<MusicStageParams>>;
  lyrics: Readonly<Ref<MusicLyricLine[]>>;
  time: () => number;
  audio: (seconds: number) => EngineAudioFrame | null;
}): MusicEngineController => {
  let engine: MusicVisualEngine | undefined;
  let shaderProbe: MusicVisualEngine | undefined;
  let probes = 0;
  // 同轮工具和纠错复用试绘上下文。闲置或退出制作台时释放。
  let probeTimer: ReturnType<typeof setTimeout> | undefined;
  const releaseProbe = () => {
    if (--probes || !engine || !shaderProbe) return;
    probeTimer = setTimeout(() => {
      if (probes) return;
      shaderProbe?.dispose();
      shaderProbe = undefined;
    }, 15000);
  };
  let state: MusicVisualScene | undefined;
  let evaluateScene: ReturnType<typeof createStoryboardEvaluator> | undefined;
  let overlay: ForegroundOverlayContext = {
    trackTitle: '',
    artist: '',
    channelWatermark: '',
    enable8D: false,
    lyrics: [],
  };
  let frameId = 0;
  let lastTime = Number.NaN;
  let coverId = '';
  let coverLoad = 0;
  const images = createSceneImages(options.resolveImage);
  let preparingImages = false;
  const gpuReady = ref(false);
  // 切场准备期间继续显示上一帧，单独标记新场景是否已完成首绘。
  const renderedFrame = ref(false);
  const currentFrameReady = ref(false);

  let preparation = 0;
  let ready = false;
  const renderError = ref('');
  let preparedShader: string | undefined;
  let preparedFrom: string | undefined;
  let preparedProgramDigest = '';
  let preparedFromProgramDigest = '';
  let failedPrepareSignature = '';
  let asyncFrameGeneration = 0;
  let asyncFrameInFlight = false;
  let pendingAsyncRetry = false;

  const sceneUsesProgram = (scene: MusicVisualScene, transition: ShaderTransitionSpec | null | undefined): boolean =>
    (scene.shaderId === 'custom-3d' && Boolean(scene.custom3dProgram)) ||
    (transition?.fromScene.shaderId === 'custom-3d' && Boolean(transition.fromScene.custom3dProgram));

  const buildPrepareSignature = (
    scene: MusicVisualScene,
    transition: ShaderTransitionSpec | null | undefined
  ): string =>
    [
      scene.shaderId,
      scene.shaderId === 'image-backdrop' ? (scene.backgroundImage?.assetId ?? '') : '',
      scene.shaderId === 'custom-3d' ? (scene.custom3dProgram?.digest ?? '') : '',
      transition?.fromScene.shaderId ?? '',
      transition?.fromScene.shaderId === 'image-backdrop' ? (transition.fromScene.backgroundImage?.assetId ?? '') : '',
      transition?.fromScene.shaderId === 'custom-3d' ? (transition.fromScene.custom3dProgram?.digest ?? '') : '',
    ].join('|');

  const prepare = (scene: MusicVisualScene, transition: ShaderTransitionSpec | null | undefined) => {
    if (!engine) return;
    ensureThreeSandboxConnected();
    const request = ++preparation;
    asyncFrameGeneration += 1;
    asyncFrameInFlight = false;
    pendingAsyncRetry = false;
    const signature = buildPrepareSignature(scene, transition);
    ready = false;
    renderError.value = '';
    failedPrepareSignature = '';
    preparingImages = true;
    void (async () => {
      const [slotImages, fromSlotImages] = await Promise.all([
        scene.shaderId === 'custom-3d'
          ? resolveProgramSlotImages(scene.custom3dProgram, options.resolveImage)
          : undefined,
        transition?.fromScene.shaderId === 'custom-3d'
          ? resolveProgramSlotImages(transition.fromScene.custom3dProgram, options.resolveImage)
          : undefined,
      ]);
      await Promise.all([
        engine!.prepareScene(scene, transition, slotImages, fromSlotImages),
        images.prepare(scene, transition),
      ]);
    })()
      .then(() => {
        if (preparation !== request) return;
        preparingImages = false;
        failedPrepareSignature = '';
        gpuReady.value = true;
        ready = true;
        lastTime = Number.NaN;
      })
      .catch((err: unknown) => {
        if (preparation === request) {
          preparingImages = false;
          failedPrepareSignature = signature;
          preparedShader = undefined;
          preparedFrom = undefined;
          preparedProgramDigest = '';
          preparedFromProgramDigest = '';
          gpuReady.value = false;
          renderError.value =
            err instanceof Error && err.message ? err.message : '舞台加载失败，请切换画面或重新生成。';
        }
      });
  };

  watchEffect(() => {
    const input = options.stage.value;
    currentFrameReady.value = false;
    failedPrepareSignature = '';
    state = input.shaderId ? toIpcPayload(toVisualScene(input)) : undefined;
    evaluateScene = state && createStoryboardEvaluator(state);
    if (!state) {
      engine?.clearScene();
      preparation++;
      preparingImages = false;
      ready = false;
      preparedShader = undefined;
      preparedFrom = undefined;
      preparedProgramDigest = '';
      preparedFromProgramDigest = '';
      asyncFrameGeneration += 1;
      asyncFrameInFlight = false;
      pendingAsyncRetry = false;
      renderError.value = '';
      shaderProbe?.dispose();
      shaderProbe = undefined;
      renderedFrame.value = false;
    }
    const effectiveDsp = resolveEffectiveAudioDsp(input);
    const presetLabel = AUDIO_FX_PRESETS.find((item) => item.id === input.audioFxPreset)?.label;
    overlay = {
      ...overlay,
      trackTitle: input.trackTitle,
      artist: input.artist,
      channelWatermark: input.channelWatermark,
      audioFxLabel: effectiveDsp.customized ? '自定义组合声场' : presetLabel,
      effectiveRate: effectiveDsp.time.playbackRate,
      enable8D:
        effectiveDsp.spatial.mode !== 'off' &&
        (effectiveDsp.spatial.mode === 'static' || effectiveDsp.spatial.depth > 0.001),
      lyrics: toIpcPayload(options.lyrics.value),
    };
    if (input.cover.dataUrl !== coverId) {
      coverId = input.cover.dataUrl;
      const request = ++coverLoad;
      overlay.coverImage = null;
      if (coverId) {
        void decodeImageUrl(coverId).then(
          (image) => {
            if (request !== coverLoad) return;
            overlay.coverImage = image;
            lastTime = Number.NaN;
          },
          () => {}
        );
      }
    }
    lastTime = Number.NaN;
  });

  const loop = (): void => {
    const time = options.time();
    if (engine && evaluateScene && lastTime !== time) {
      const { activeScene, transition } = evaluateScene(time);
      const signature = buildPrepareSignature(activeScene, transition);
      const nextProgDigest = activeScene.shaderId === 'custom-3d' ? (activeScene.custom3dProgram?.digest ?? '') : '';
      const nextFromProgDigest =
        transition?.fromScene.shaderId === 'custom-3d' ? (transition.fromScene.custom3dProgram?.digest ?? '') : '';
      if (
        signature !== failedPrepareSignature &&
        (preparedShader !== activeScene.shaderId ||
          preparedFrom !== transition?.fromScene.shaderId ||
          preparedProgramDigest !== nextProgDigest ||
          preparedFromProgramDigest !== nextFromProgDigest ||
          (!preparingImages && !images.matches(activeScene, transition)))
      ) {
        preparedShader = activeScene.shaderId;
        preparedFrom = transition?.fromScene.shaderId;
        preparedProgramDigest = nextProgDigest;
        preparedFromProgramDigest = nextFromProgDigest;
        prepare(activeScene, transition);
      }
      if (ready) images.bind(overlay, transition);
      if (ready) {
        if (sceneUsesProgram(activeScene, transition)) {
          if (asyncFrameInFlight) {
            pendingAsyncRetry = true;
          } else {
            asyncFrameInFlight = true;
            pendingAsyncRetry = false;
            const gen = asyncFrameGeneration;
            const audioSnap = options.audio(time) ?? silentFrame;
            const targetTime = time;
            void engine
              .prepareFrame(targetTime, audioSnap, activeScene, devicePixelRatio, transition)
              .then(() => {
                if (!engine || gen !== asyncFrameGeneration) return;
                if (engine.renderAt(targetTime, audioSnap, activeScene, overlay, devicePixelRatio, transition)) {
                  currentFrameReady.value = true;
                  renderedFrame.value = true;
                  lastTime = targetTime;
                }
              })
              .catch((err: unknown) => {
                if (gen === asyncFrameGeneration) {
                  renderError.value = err instanceof Error ? err.message : '程序化 3D 渲染失败。';
                }
              })
              .finally(() => {
                if (gen === asyncFrameGeneration) {
                  asyncFrameInFlight = false;
                  if (pendingAsyncRetry) {
                    pendingAsyncRetry = false;
                    lastTime = Number.NaN;
                  }
                }
              });
          }
        } else if (
          engine.renderAt(time, options.audio(time) ?? silentFrame, activeScene, overlay, devicePixelRatio, transition)
        ) {
          currentFrameReady.value = true;
          renderedFrame.value = true;
          lastTime = time;
        }
      }
    }
    frameId = requestAnimationFrame(loop);
  };

  onMounted(() => {
    const bg = options.background.value;
    const fg = options.foreground.value;
    if (!bg || !fg) return;
    engine = new MusicVisualEngine(bg, fg, true);
    gpuReady.value = engine.isWebGLSupported;
    loop();
  });

  onBeforeUnmount(() => {
    preparation += 1;
    coverLoad += 1;

    cancelAnimationFrame(frameId);
    engine?.dispose();
    clearTimeout(probeTimer);
    shaderProbe?.dispose();
    engine = undefined;
  });

  const unavailable = (): ShaderCompileResult => ({ ok: false, error: 'WebGL2 舞台不可用。' });
  const probe = () => {
    clearTimeout(probeTimer);
    return (shaderProbe ??= new MusicVisualEngine(document.createElement('canvas'), document.createElement('canvas')));
  };
  return {
    gpuReady,
    renderError,
    renderedFrame,
    currentFrameReady,
    getOverlay: () => ({ ...overlay }),
    compile: {
      shader: (shader: string, previous?: string, stage?: MusicStageParams) => {
        if (!engine?.isWebGLSupported) return unavailable();
        probes++;
        try {
          return probe().compileCustomShader(shader, previous, stage);
        } finally {
          releaseProbe();
        }
      },
      scene: async (stage: MusicStageParams) => {
        if (!engine?.isWebGLSupported) return unavailable();
        ensureThreeSandboxConnected();
        probes++;
        try {
          const visual = toVisualScene(stage);
          const slotImages = visual.custom3dProgram
            ? await resolveProgramSlotImages(visual.custom3dProgram, options.resolveImage)
            : undefined;
          return await probe().compileCustom3DScene(visual, overlay, slotImages);
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : '3D 场景试绘失败。' };
        } finally {
          releaseProbe();
        }
      },
    },
    sampleComposition: async (): Promise<StageCompositionMetrics | null> => {
      if (!state || !evaluateScene) return null;
      const time = options.time();
      const active = evaluateScene(time).activeScene;
      probes++;
      try {
        const offscreen = probe();
        const sample = { ...overlay };
        const snapshot = createSceneImages(options.resolveImage);
        const slotImages = active.custom3dProgram
          ? await resolveProgramSlotImages(active.custom3dProgram, options.resolveImage)
          : undefined;
        await Promise.all([offscreen.prepareScene(active, null, slotImages), snapshot.prepare(active, null)]);
        if (offscreen !== shaderProbe || !engine) return null;
        snapshot.bind(sample, null);
        const audioSnap = options.audio(time) ?? silentFrame;
        await offscreen.prepareFrame(time, audioSnap, active, 0.35, null);
        return offscreen.sampleCompositionMetrics(time, audioSnap, active, sample, 0.35);
      } finally {
        releaseProbe();
      }
    },
  };
};
