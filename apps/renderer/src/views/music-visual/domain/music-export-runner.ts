import {
  isIdentityAudioDsp,
  outputTimeToSourceTime,
  resolveAudioExportPlan,
  resolveAudioTiming,
  resolveEffectiveAudioDsp,
} from '@prismreel/shared';
import type { AudioDspSpec, AudioExportPlan, ExportAudioOptions } from '@prismreel/shared';

import { computeAudioFxDspParameters, resolveAudioFxState } from '@/engine/audio/audio-fx-graph';
import { resolveEffectiveClipBounds } from '@/engine/audio/clip-bounds';
import { renderOfflineMusicAudioWav } from '@/engine/audio/offline-audio-renderer';
import { sampleAnalyzedAudioFrame } from '@/engine/audio/pcm-analyzer';
import { createSilentAudioFrame } from '@/engine/audio/silent-frame';
import { evaluateSpatialTrajectory } from '@/engine/audio/spatial-trajectory';
import { ExportCanceledError, runMp4Export } from '@/engine/export/mp4-session';
import { OffscreenMusicCompositor } from '@/engine/export/offscreen-compositor';
import {
  probeWebCodecsSupport,
  runWebCodecsMp4Export,
  WebCodecsFallbackError,
} from '@/engine/export/webcodecs-session';
import { resolveExportDimensions } from '@/engine/render-dimensions';
import { createStoryboardEvaluator } from '@/engine/storyboard/storyboard-engine';
import type {
  ExportDialogStartPayload,
  ExportProgressSnapshot,
  ExportRunResult,
  ExportSnapshot,
  ExportTaskHandle,
  ForegroundOverlayContext,
  ResolveImage,
} from '@/types';
import { decodeImageUrl, getElectronApi, toIpcPayload } from '@/utils';

import { createSceneImages } from './scene-images';
import { ensureThreeSandboxConnected, resolveProgramSlotImages } from './three-sandbox-bridge';
import { toVisualScene } from './scene-reducer';

const NON_RETRYABLE_ERROR_PATTERN =
  /ENOSPC|EACCES|EPERM|磁盘|空间不足|权限|未经过|系统保存对话框|上限|声场|封装|音频来源|MiB/i;

/**
 * 为单次后台导出任务创建独立图片缓存，任务结束或取消后自行释放全部 Blob URL，
 * 确保用户在导出期间切换或关闭原工程时，后台编码不受制作页资源回收影响。
 */
const createIsolatedImageResolver = (
  projectId: string,
  fallback?: ResolveImage
): { resolve: ResolveImage; dispose: () => void } => {
  const cache = new Map<string, HTMLImageElement>();
  const pending = new Map<string, Promise<HTMLImageElement>>();
  const ownedUrls: string[] = [];
  let disposed = false;

  const decodeBlob = async (id: string, blob: Blob): Promise<HTMLImageElement> => {
    const url = URL.createObjectURL(blob);
    ownedUrls.push(url);
    const image = await decodeImageUrl(url);
    if (disposed) throw new Error('导出任务已结束。');
    cache.set(id, image);
    return image;
  };

  const resolve: ResolveImage = async (assetId) => {
    if (disposed) throw new Error('导出任务已结束。');
    const hit = cache.get(assetId);
    if (hit) return hit;
    const loading = pending.get(assetId);
    if (loading) return loading;

    const api = getElectronApi()?.musicVisual;
    const task =
      api && projectId
        ? api
            .readImageAsset({ projectId, assetId })
            .then(({ data, mimeType }) => decodeBlob(assetId, new Blob([Uint8Array.from(data)], { type: mimeType })))
        : fallback
          ? fallback(assetId)
          : Promise.reject(new Error('无法读取导出所需的工程图片素材。'));
    pending.set(assetId, task);
    try {
      return await task;
    } finally {
      pending.delete(assetId);
    }
  };

  const dispose = (): void => {
    disposed = true;
    for (const url of ownedUrls) {
      URL.revokeObjectURL(url);
    }
    ownedUrls.length = 0;
    cache.clear();
    pending.clear();
  };

  return { resolve, dispose };
};

const evaluateSnapshotAudioPlan = (
  snapshot: ExportSnapshot,
  noAudioDurationSec = 10
): {
  plan: AudioExportPlan;
  trim: { startSec: number; endSec: number; fadeInSec: number; fadeOutSec: number };
  audioDsp: AudioDspSpec;
  fx: ReturnType<typeof resolveAudioFxState>;
  durationSec: number;
} => {
  const stage = snapshot.stage;
  const bounds = resolveEffectiveClipBounds(
    snapshot.audio?.duration ?? snapshot.track?.durationSec ?? noAudioDurationSec,
    snapshot.trim
  );
  const trim = snapshot.hasAudio
    ? { ...snapshot.trim, startSec: bounds.trimStartSec, endSec: bounds.trimEndSec }
    : { startSec: 0, endSec: noAudioDurationSec, fadeInSec: 0, fadeOutSec: 0 };
  const audioDsp = snapshot.hasAudio
    ? resolveEffectiveAudioDsp(stage)
    : resolveEffectiveAudioDsp({ audioFxPreset: 'off', audioFxIntensity: 0, playbackRate: 1 });
  const fx = resolveAudioFxState({
    audioDsp,
    preset: snapshot.hasAudio ? stage.audioFxPreset : 'off',
    intensity: stage.audioFxIntensity,
    playbackRate: audioDsp.time.playbackRate,
  });
  const durationSec = resolveAudioTiming(trim.startSec, trim.endSec, audioDsp.time.playbackRate).outputDurationSec;
  const isIdentity = isIdentityAudioDsp({ spec: audioDsp });
  const plan = resolveAudioExportPlan({
    hasAudio: snapshot.hasAudio,
    hasDecodedBuffer: Boolean(snapshot.audio),
    hasSourceAsset: Boolean(snapshot.sourceAsset),
    isIdentity,
    outputDurationSec: durationSec,
  });
  return { plan, trim, audioDsp, fx, durationSec };
};

/**
 * 在入队前同步校验导出快照是否完备，避免无效任务进入后台排队。
 */
export const validateMusicExportSnapshot = (snapshot: ExportSnapshot): string | null => {
  if (!snapshot.stage.shaderId) return '请先生成画面或手动选择舞台。';
  const { plan } = evaluateSnapshotAudioPlan(snapshot);
  if (plan.kind === 'blocked') return plan.reason;
  return null;
};

/**
 * 在任务入队瞬间冻结所有可变舞台参数、裁剪区间与前景歌词，
 * 确保排队期间用户继续编辑当前工程不会污染已提交的导出任务。
 */
export const freezeMusicExportSnapshot = (snapshot: ExportSnapshot): ExportSnapshot => ({
  ...snapshot,
  stage: toIpcPayload(snapshot.stage),
  trim: { ...snapshot.trim },
  sourceAsset: snapshot.sourceAsset ? { ...snapshot.sourceAsset } : undefined,
  overlay: {
    ...snapshot.overlay,
    lyrics: toIpcPayload(snapshot.overlay.lyrics),
    backgroundImage: null,
  },
});

const shouldFallbackToRaw = (cause: unknown, aborted: boolean): boolean => {
  if (aborted || cause instanceof ExportCanceledError) return false;
  if (cause instanceof WebCodecsFallbackError) return true;
  if (cause instanceof Error && NON_RETRYABLE_ERROR_PATTERN.test(cause.message)) return false;
  return true;
};

/**
 * 使用冻结快照与独立离屏管线执行单次音乐视效 MP4 导出，完全脱离页面组件生命周期。
 *
 * 编码路由策略：
 * - 开启硬件加速且环境支持 WebCodecs 时，优先走 GPU 零读回 WebCodecs H.264 路径 + 主进程无损混流；
 * - 若 WebCodecs 不可用、用户关闭硬件加速，或编码中途发生非取消/非磁盘故障，自动清理会话并从第 0 帧无感回退至原始帧 FFmpeg 路径。
 */
export const startMusicExportTask = (
  snapshot: ExportSnapshot,
  options: ExportDialogStartPayload,
  onProgress: (progress: ExportProgressSnapshot) => void
): ExportTaskHandle => {
  const validationError = validateMusicExportSnapshot(snapshot);
  if (validationError) {
    return {
      promise: Promise.reject(new Error(validationError)),
      cancel: async () => {},
    };
  }

  const stage = toIpcPayload(snapshot.stage);
  const scene = toVisualScene(stage);
  const evaluateScene = createStoryboardEvaluator(scene);
  const dims = resolveExportDimensions(scene.aspectRatio, options.resolution);
  const {
    plan: audioPlan,
    trim,
    audioDsp,
    fx,
    durationSec,
  } = evaluateSnapshotAudioPlan(snapshot, options.noAudioDurationSec);
  if (audioPlan.kind === 'blocked') {
    return {
      promise: Promise.reject(new Error(audioPlan.reason)),
      cancel: async () => {},
    };
  }
  const dsp = computeAudioFxDspParameters(fx);

  const outerAbort = new AbortController();
  let activeSubHandle: ExportTaskHandle | null = null;
  let cachedAudioOptions: ExportAudioOptions | null = null;

  const prepareAudioPayload = async (signal: AbortSignal): Promise<ExportAudioOptions> => {
    if (cachedAudioOptions) return cachedAudioOptions;
    if (audioPlan.kind === 'none') {
      cachedAudioOptions = { mode: 'none' };
      return cachedAudioOptions;
    }
    if (audioPlan.kind === 'source-file') {
      if (!snapshot.sourceAsset) {
        throw new Error('缺少受控原音频引用，无法按原声直读模式导出。');
      }
      cachedAudioOptions = {
        mode: 'source-file',
        sourceAsset: snapshot.sourceAsset,
        trimStartSec: trim.startSec,
        clipDurationSec: trim.endSec - trim.startSec,
        fadeInSec: trim.fadeInSec,
        fadeOutSec: trim.fadeOutSec,
      };
      return cachedAudioOptions;
    }
    if (!snapshot.audio) {
      throw new Error('当前音频缺少离线 PCM 缓冲，无法渲染自定义声场。');
    }
    const wavBytes = await renderOfflineMusicAudioWav(
      {
        sourceBuffer: snapshot.audio,
        trim,
        audioDsp,
        fxPreset: fx.preset,
        fxIntensity: fx.intensity,
        playbackRate: audioDsp.time.playbackRate,
      },
      signal
    );
    signal.throwIfAborted();
    cachedAudioOptions = { mode: 'rendered-wav', wavBytes };
    return cachedAudioOptions;
  };

  const runAttempt = async (mode: 'webcodecs' | 'raw'): Promise<ExportRunResult> => {
    outerAbort.signal.throwIfAborted();
    const isolatedAssets = createIsolatedImageResolver(snapshot.projectId, snapshot.resolveImage);
    const images = createSceneImages(isolatedAssets.resolve);
    const overlay: ForegroundOverlayContext = {
      trackTitle: snapshot.overlay.trackTitle,
      artist: snapshot.overlay.artist,
      channelWatermark: snapshot.overlay.channelWatermark,
      audioFxLabel: snapshot.overlay.audioFxLabel,
      enable8D: snapshot.overlay.enable8D,
      effectiveRate: fx.playbackRate,
      lyrics: toIpcPayload(snapshot.overlay.lyrics),
      coverImage: snapshot.overlay.coverImage ?? null,
      backgroundImage: null,
    };

    let compositor: OffscreenMusicCompositor | undefined;
    try {
      compositor = new OffscreenMusicCompositor();
      if (!compositor.isReady) {
        throw new Error('无法初始化离屏 WebGL2 舞台。');
      }
      const renderer = compositor;

      const prepareAll = async (signal: AbortSignal): Promise<ExportAudioOptions> => {
        ensureThreeSandboxConnected();
        // 预热分镜中引用的全部受控图片，确保多图轮播及转场切段逐帧合成零黑帧、零 I/O 抖动。
        if (scene.storyboard?.enabled && scene.storyboard.imageAssets?.length) {
          await Promise.all(scene.storyboard.imageAssets.map((item) => isolatedAssets.resolve(item.assetId)));
          signal.throwIfAborted();
        }
        const { activeScene, transition } = evaluateScene(trim.startSec);
        const [slotImages, fromSlotImages] = await Promise.all([
          activeScene.shaderId === 'custom-3d'
            ? resolveProgramSlotImages(activeScene.custom3dProgram, isolatedAssets.resolve)
            : undefined,
          transition?.fromScene.shaderId === 'custom-3d'
            ? resolveProgramSlotImages(transition.fromScene.custom3dProgram, isolatedAssets.resolve)
            : undefined,
        ]);
        await renderer.prepareScene(activeScene, transition, slotImages, fromSlotImages);
        if (!images.matches(activeScene, transition)) await images.prepare(activeScene, transition);
        images.bind(overlay, transition);

        // 独立解码封面图，避免用户离开原工程导致旧 Blob URL 失效。
        if (scene.cover?.enabled) {
          if (stage.cover.assetId) {
            overlay.coverImage = await isolatedAssets.resolve(stage.cover.assetId);
          } else if (stage.cover.dataUrl.startsWith('data:')) {
            overlay.coverImage = await decodeImageUrl(stage.cover.dataUrl);
          }
        }
        signal.throwIfAborted();
        if (activeScene.shaderId === 'image-backdrop' && !overlay.backgroundImage)
          throw new Error('背景图片尚未解码。');
        if (scene.cover?.enabled && !overlay.coverImage) throw new Error('封面尚未解码。');
        return prepareAudioPayload(signal);
      };

      const spatialActive =
        audioDsp.spatial.mode !== 'off' && (audioDsp.spatial.mode === 'static' || audioDsp.spatial.depth > 0.001);
      const sampleAtElapsed = async (elapsed: number) => {
        const t = Math.min(trim.endSec, outputTimeToSourceTime(elapsed, trim.startSec, audioDsp.time.playbackRate));
        const sampleOptions = {
          trim,
          spatialPanDepth: dsp.spatialPanDepth,
          enable8D: spatialActive,
          panSpeedHz: 1 / Math.max(1.25, audioDsp.spatial.periodSec),
        };
        const audio = snapshot.track
          ? sampleAnalyzedAudioFrame(snapshot.track, t, sampleOptions)
          : createSilentAudioFrame(trim.endSec, trim);
        if (spatialActive) {
          audio.pan = evaluateSpatialTrajectory(audioDsp.spatial, elapsed).panScalar;
        }
        audio.bass = Math.min(1, audio.bass * dsp.visualBassBoost);
        audio.beat = Math.min(1, audio.beat * (1 + (dsp.visualBassBoost - 1) * 0.75));
        const { activeScene, transition } = evaluateScene(t);
        const [slotImages, fromSlotImages] = await Promise.all([
          activeScene.shaderId === 'custom-3d'
            ? resolveProgramSlotImages(activeScene.custom3dProgram, isolatedAssets.resolve)
            : undefined,
          transition?.fromScene.shaderId === 'custom-3d'
            ? resolveProgramSlotImages(transition.fromScene.custom3dProgram, isolatedAssets.resolve)
            : undefined,
        ]);
        await renderer.prepareScene(activeScene, transition, slotImages, fromSlotImages);
        if (!images.matches(activeScene, transition)) await images.prepare(activeScene, transition);
        images.bind(overlay, transition);
        await renderer.prepareFrame(t, audio, activeScene, dims, transition);
        return { t, audio, activeScene, transition };
      };

      if (mode === 'webcodecs') {
        if (!renderer.supportsGpuCompositeCanvas) {
          throw new WebCodecsFallbackError('当前 WebGL2 合成画布不支持 GPU 零读回直编。');
        }
        const codecConfig = await probeWebCodecsSupport(dims.width, dims.height, options.fps, options.quality);
        outerAbort.signal.throwIfAborted();
        if (!codecConfig) {
          throw new WebCodecsFallbackError('当前设备不支持目标规格的 WebCodecs H.264 硬件编码。');
        }
        const handle = runWebCodecsMp4Export({
          start: {
            width: dims.width,
            height: dims.height,
            fps: options.fps,
            quality: options.quality,
            durationSec,
            preferHardwareEncoder: true,
            outputPath: options.outputPath,
            suggestedFileName: snapshot.suggestedFileName,
          },
          codecConfig,
          prepareAudio: prepareAll,
          produceCanvas: async (_sequence, elapsed) => {
            const { t, audio, activeScene, transition } = await sampleAtElapsed(elapsed);
            return renderer.renderCompositeFrame(t, audio, activeScene, overlay, dims, transition);
          },
          onProgress,
        });
        activeSubHandle = handle;
        return await handle.promise;
      }

      const pixelFormat = renderer.resolvePixelFormat(dims);
      const handle = runMp4Export({
        start: {
          width: dims.width,
          height: dims.height,
          fps: options.fps,
          quality: options.quality,
          durationSec,
          pixelFormat,
          preferHardwareEncoder: options.preferHardwareEncoder,
          outputPath: options.outputPath,
          suggestedFileName: snapshot.suggestedFileName,
        },
        prepareAudio: prepareAll,
        produceFrame: async (_sequence, elapsed) => {
          const { t, audio, activeScene, transition } = await sampleAtElapsed(elapsed);
          return pixelFormat === 'yuv420p'
            ? renderer.renderYuvFrame(t, audio, activeScene, overlay, dims, transition)
            : renderer.renderRgbaFrame(t, audio, activeScene, overlay, dims, transition);
        },
        onProgress,
      });
      activeSubHandle = handle;
      return await handle.promise;
    } finally {
      activeSubHandle = null;
      compositor?.dispose();
      isolatedAssets.dispose();
    }
  };

  const promise = (async (): Promise<ExportRunResult> => {
    if (options.preferHardwareEncoder) {
      try {
        return await runAttempt('webcodecs');
      } catch (cause) {
        if (!shouldFallbackToRaw(cause, outerAbort.signal.aborted)) {
          if (cause instanceof WebCodecsFallbackError && outerAbort.signal.aborted) {
            throw new ExportCanceledError();
          }
          throw cause;
        }
      }
    }
    if (outerAbort.signal.aborted) {
      throw new ExportCanceledError();
    }
    return await runAttempt('raw');
  })();

  return {
    promise,
    cancel: async () => {
      outerAbort.abort(new ExportCanceledError());
      if (activeSubHandle) {
        await activeSubHandle.cancel().catch(() => undefined);
      }
    },
  };
};
