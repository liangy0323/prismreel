import { createSceneImages } from '../domain/scene-images';
import { AUDIO_FX_PRESETS } from '../data/preview';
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
  let failedPrepareSignature = '';

  const buildPrepareSignature = (
    scene: MusicVisualScene,
    transition: ShaderTransitionSpec | null | undefined
  ): string =>
    [
      scene.shaderId,
      scene.shaderId === 'image-backdrop' ? (scene.backgroundImage?.assetId ?? '') : '',
      transition?.fromScene.shaderId ?? '',
      transition?.fromScene.shaderId === 'image-backdrop' ? (transition.fromScene.backgroundImage?.assetId ?? '') : '',
    ].join('|');

  const prepare = (scene: MusicVisualScene, transition: ShaderTransitionSpec | null | undefined) => {
    if (!engine) return;
    const request = ++preparation;
    const signature = buildPrepareSignature(scene, transition);
    ready = false;
    renderError.value = '';
    failedPrepareSignature = '';
    preparingImages = true;
    void Promise.all([engine.prepareScene(scene, transition), images.prepare(scene, transition)])
      .then(() => {
        if (preparation !== request) return;
        preparingImages = false;
        failedPrepareSignature = '';
        gpuReady.value = true;
        ready = true;
        lastTime = Number.NaN;
      })
      .catch(() => {
        if (preparation === request) {
          preparingImages = false;
          failedPrepareSignature = signature;
          preparedShader = undefined;
          preparedFrom = undefined;
          gpuReady.value = false;
          renderError.value = '舞台加载失败，请切换画面或重新生成。';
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
      renderError.value = '';
      shaderProbe?.dispose();
      shaderProbe = undefined;
      renderedFrame.value = false;
    }
    overlay = {
      ...overlay,
      trackTitle: input.trackTitle,
      artist: input.artist,
      channelWatermark: input.channelWatermark,
      audioFxLabel: AUDIO_FX_PRESETS.find((item) => item.id === input.audioFxPreset)?.label,
      effectiveRate: input.audioFxPreset === 'slowed-reverb' ? input.playbackRate : 1,
      enable8D: input.audioFxPreset === '8d-orbit',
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
      if (
        signature !== failedPrepareSignature &&
        (preparedShader !== activeScene.shaderId ||
          preparedFrom !== transition?.fromScene.shaderId ||
          (!preparingImages && !images.matches(activeScene, transition)))
      ) {
        preparedShader = activeScene.shaderId;
        preparedFrom = transition?.fromScene.shaderId;
        prepare(activeScene, transition);
      }
      if (ready) images.bind(overlay, transition);
      if (
        ready &&
        engine.renderAt(time, options.audio(time) ?? silentFrame, activeScene, overlay, devicePixelRatio, transition)
      ) {
        currentFrameReady.value = true;
        renderedFrame.value = true;
        lastTime = time;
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
        probes++;
        try {
          return await probe().compileCustom3DScene(toVisualScene(stage), overlay);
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
        await Promise.all([offscreen.prepareScene(active), snapshot.prepare(active, null)]);
        if (offscreen !== shaderProbe || !engine) return null;
        snapshot.bind(sample, null);
        return offscreen.sampleCompositionMetrics(time, options.audio(time) ?? silentFrame, active, sample, 0.35);
      } finally {
        releaseProbe();
      }
    },
  };
};
