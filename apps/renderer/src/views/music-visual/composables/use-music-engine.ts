import type { Ref } from 'vue';

import type { MusicVisualScene, StageCompositionMetrics } from '@prismreel/shared';

import { MusicVisualEngine } from '@/engine/music-visual-engine';
import { createStoryboardEvaluator } from '@/engine/storyboard/storyboard-engine';
import type {
  EngineAudioFrame,
  ForegroundOverlayContext,
  MusicLyricLine,
  MusicStageParams,
  ShaderCompileResult,
  ShaderTransitionSpec,
} from '@/types';
import { toIpcPayload } from '@/utils';

import { toVisualScene } from '../domain/scene-reducer';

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
  background: Readonly<Ref<HTMLCanvasElement | null>>;
  foreground: Readonly<Ref<HTMLCanvasElement | null>>;
  stage: Readonly<Ref<MusicStageParams>>;
  lyrics: Readonly<Ref<MusicLyricLine[]>>;
  time: () => number;
  audio: (seconds: number) => EngineAudioFrame | null;
}) => {
  let engine: MusicVisualEngine | undefined;
  let shaderProbe: MusicVisualEngine | undefined;
  let state = toVisualScene(options.stage.value);
  let evaluateScene = createStoryboardEvaluator(state);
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
  let backgroundUrl = '';
  let backgroundLoad = 0;
  const gpuReady = ref(false);
  const renderedFrame = ref(false);

  let preparation = 0;
  let ready = false;
  let firstFramePending = true;
  let preparedShader: string | undefined;
  let preparedFrom: string | undefined;
  const prepare = (scene: MusicVisualScene, transition: ShaderTransitionSpec | null | undefined) => {
    if (!engine) return;
    const request = ++preparation;
    ready = false;
    firstFramePending = true;
    renderedFrame.value = false;
    void engine
      .prepareScene(scene, transition)
      .then(() => {
        if (preparation !== request) return;
        gpuReady.value = true;
        ready = true;
        lastTime = Number.NaN;
      })
      .catch(() => {
        if (preparation === request) gpuReady.value = false;
      });
  };

  watchEffect(() => {
    const input = options.stage.value;
    state = toIpcPayload(toVisualScene(input));
    evaluateScene = createStoryboardEvaluator(state);
    overlay = {
      ...overlay,
      trackTitle: input.trackTitle,
      artist: input.artist,
      channelWatermark: input.channelWatermark,
      enable8D: input.audioFxPreset === '8d-orbit',
      lyrics: toIpcPayload(options.lyrics.value),
    };
    if (input.cover.dataUrl !== coverId) {
      coverId = input.cover.dataUrl;
      const request = ++coverLoad;
      overlay.coverImage = null;
      if (coverId) {
        const image = new Image();
        image.src = coverId;
        void image.decode().then(
          () => {
            if (request !== coverLoad) return;
            overlay.coverImage = image;
            lastTime = Number.NaN;
          },
          () => {}
        );
      }
    }
    const url = input.backgroundImage?.url ?? '';
    if (url !== backgroundUrl) {
      backgroundUrl = url;
      const request = ++backgroundLoad;
      overlay.backgroundImage = null;
      if (url) {
        const image = new Image();
        image.src = url;
        void image.decode().then(
          () => {
            if (request !== backgroundLoad) return;
            overlay.backgroundImage = image;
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
    if (engine && lastTime !== time) {
      const { activeScene, transition } = evaluateScene(time);
      if (preparedShader !== activeScene.shaderId || preparedFrom !== transition?.fromScene.shaderId) {
        preparedShader = activeScene.shaderId;
        preparedFrom = transition?.fromScene.shaderId;
        prepare(activeScene, transition);
      }
      if (
        ready &&
        engine.renderAt(time, options.audio(time) ?? silentFrame, activeScene, overlay, devicePixelRatio, transition)
      ) {
        if (firstFramePending) {
          firstFramePending = false;
          renderedFrame.value = true;
        }
      }
      lastTime = time;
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
    backgroundLoad += 1;
    cancelAnimationFrame(frameId);
    engine?.dispose();
    shaderProbe?.dispose();
    engine = undefined;
  });

  const unavailable = (): ShaderCompileResult => ({ ok: false, error: 'WebGL2 舞台不可用。' });
  const probe = () =>
    (shaderProbe ??= new MusicVisualEngine(document.createElement('canvas'), document.createElement('canvas')));
  return {
    gpuReady,
    renderedFrame,
    getOverlay: () => ({ ...overlay }),
    compile: {
      shader: (shader: string) => {
        if (!engine?.isWebGLSupported) return unavailable();
        return probe().compileCustomShader(shader);
      },
      scene: async (stage: MusicStageParams) =>
        engine?.isWebGLSupported ? probe().compileCustom3DScene(toVisualScene(stage), overlay) : unavailable(),
    },
    sampleComposition: (): StageCompositionMetrics | null => {
      const time = options.time();
      lastTime = Number.NaN;
      return engine?.sampleCompositionMetrics(time, options.audio(time) ?? silentFrame, state, overlay) ?? null;
    },
  };
};
