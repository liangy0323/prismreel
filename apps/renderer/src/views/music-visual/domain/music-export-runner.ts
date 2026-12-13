import type { ExportAudioOptions } from '@prismreel/shared';

import {
  computeAudioFxDspParameters,
  resolveAudioFxState,
  resolveExportedClipDurationSec,
} from '@/engine/audio/audio-fx-graph';
import { resolveEffectiveClipBounds } from '@/engine/audio/clip-bounds';
import { renderOfflineMusicAudioWav } from '@/engine/audio/offline-audio-renderer';
import { sampleAnalyzedAudioFrame } from '@/engine/audio/pcm-analyzer';
import { createSilentAudioFrame } from '@/engine/audio/silent-frame';
import { runMp4Export } from '@/engine/export/mp4-session';
import { OffscreenMusicCompositor } from '@/engine/export/offscreen-compositor';
import { resolveExportDimensions } from '@/engine/render-dimensions';
import { createStoryboardEvaluator } from '@/engine/storyboard/storyboard-engine';
import type {
  ExportDialogStartPayload,
  ExportProgressSnapshot,
  ExportSnapshot,
  ExportTaskHandle,
  ForegroundOverlayContext,
  ResolveImage,
} from '@/types';
import { getElectronApi, toIpcPayload } from '@/utils';

import { createSceneImages } from './scene-images';
import { toVisualScene } from './scene-reducer';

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
    const image = new Image();
    image.src = url;
    await image.decode();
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

const decodeDataUrlImage = async (dataUrl: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  return image;
};

/**
 * 在入队前同步校验导出快照是否完备，避免无效任务进入后台排队。
 */
export const validateMusicExportSnapshot = (snapshot: ExportSnapshot): string | null => {
  if (!snapshot.stage.shaderId) return '请先生成画面或手动选择舞台。';
  if (snapshot.hasAudio && !snapshot.audio && !snapshot.sourceAsset)
    return '当前音频尚未解码，无法制作包含所选音轨的 MP4。';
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

/**
 * 使用冻结快照与独立离屏管线执行单次音乐视效 MP4 导出，完全脱离页面组件生命周期。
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
  const bounds = resolveEffectiveClipBounds(
    snapshot.audio?.duration ?? snapshot.track?.durationSec ?? options.noAudioDurationSec,
    snapshot.trim
  );
  const trim = snapshot.hasAudio
    ? { ...snapshot.trim, startSec: bounds.trimStartSec, endSec: bounds.trimEndSec }
    : { startSec: 0, endSec: options.noAudioDurationSec, fadeInSec: 0, fadeOutSec: 0 };
  const fx = resolveAudioFxState({
    preset: snapshot.hasAudio ? stage.audioFxPreset : 'off',
    intensity: stage.audioFxIntensity,
    playbackRate: stage.playbackRate,
  });
  const durationSec = resolveExportedClipDurationSec(trim.startSec, trim.endSec, fx.preset, fx.playbackRate);
  const dsp = computeAudioFxDspParameters(fx);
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
  } catch (error) {
    isolatedAssets.dispose();
    return {
      promise: Promise.reject(error instanceof Error ? error : new Error('无法初始化离屏 WebGL2 舞台。')),
      cancel: async () => {},
    };
  }
  const renderer = compositor;
  if (!renderer.isReady) {
    renderer.dispose();
    isolatedAssets.dispose();
    return {
      promise: Promise.reject(new Error('无法初始化离屏 WebGL2 舞台。')),
      cancel: async () => {},
    };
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
    prepareAudio: async (signal): Promise<ExportAudioOptions> => {
      // 预热分镜中引用的全部受控图片，确保多图轮播及转场切段逐帧合成零黑帧、零 I/O 抖动。
      if (scene.storyboard?.enabled && scene.storyboard.imageAssets?.length) {
        await Promise.all(scene.storyboard.imageAssets.map((item) => isolatedAssets.resolve(item.assetId)));
        signal.throwIfAborted();
      }
      const { activeScene, transition } = evaluateScene(trim.startSec);
      await renderer.prepareScene(activeScene, transition);
      if (!images.matches(activeScene, transition)) await images.prepare(activeScene, transition);
      images.bind(overlay, transition);

      // 独立解码封面图，避免用户离开原工程导致旧 Blob URL 失效。
      if (scene.cover?.enabled) {
        if (stage.cover.assetId) {
          overlay.coverImage = await isolatedAssets.resolve(stage.cover.assetId);
        } else if (stage.cover.dataUrl.startsWith('data:')) {
          overlay.coverImage = await decodeDataUrlImage(stage.cover.dataUrl);
        }
      }
      signal.throwIfAborted();
      if (activeScene.shaderId === 'image-backdrop' && !overlay.backgroundImage) throw new Error('背景图片尚未解码。');
      if (scene.cover?.enabled && !overlay.coverImage) throw new Error('封面尚未解码。');
      if (!snapshot.audio) {
        if (!snapshot.hasAudio || !snapshot.sourceAsset) return { mode: 'none' };
        const audioFilters: string[] = [];
        if (fx.playbackRate !== 1)
          audioFilters.push('aresample=44100', 'asetrate=' + Math.round(44100 * fx.playbackRate), 'aresample=44100');
        if (fx.preset === 'bass-boost') audioFilters.push('bass=g=' + Math.round(fx.intensity * 10));
        if (fx.preset === '8d-orbit') audioFilters.push('apulsator=hz=' + fx.panSpeedHz.toFixed(3));
        if (fx.preset === 'muffled-room') audioFilters.push('lowpass=f=1200');
        if (fx.preset === 'concert-hall' || fx.preset === 'slowed-reverb') audioFilters.push('aecho=0.9:0.8:80:0.2');
        return {
          mode: 'source-file',
          sourceAsset: snapshot.sourceAsset,
          trimStartSec: trim.startSec,
          clipDurationSec: trim.endSec - trim.startSec,
          fadeInSec: trim.fadeInSec,
          fadeOutSec: trim.fadeOutSec,
          audioFilters,
        };
      }
      const wavBytes = await renderOfflineMusicAudioWav(
        {
          sourceBuffer: snapshot.audio,
          trim,
          fxPreset: fx.preset,
          fxIntensity: fx.intensity,
          playbackRate: fx.playbackRate,
        },
        signal
      );
      signal.throwIfAborted();
      return { mode: 'rendered-wav', wavBytes };
    },
    produceFrame: async (_sequence, elapsed) => {
      const t = Math.min(trim.endSec, trim.startSec + elapsed * fx.playbackRate);
      const sampleOptions = {
        trim,
        spatialPanDepth: dsp.spatialPanDepth,
        enable8D: overlay.enable8D || fx.preset === '8d-orbit',
        panSpeedHz: fx.panSpeedHz,
      };
      const audio = snapshot.track
        ? sampleAnalyzedAudioFrame(snapshot.track, t, sampleOptions)
        : createSilentAudioFrame(trim.endSec, trim);
      audio.bass = Math.min(1, audio.bass * dsp.visualBassBoost);
      audio.beat = Math.min(1, audio.beat * (1 + (dsp.visualBassBoost - 1) * 0.75));
      const { activeScene, transition } = evaluateScene(t);
      await renderer.prepareScene(activeScene, transition);
      if (!images.matches(activeScene, transition)) await images.prepare(activeScene, transition);
      images.bind(overlay, transition);
      return pixelFormat === 'yuv420p'
        ? renderer.renderYuvFrame(t, audio, activeScene, overlay, dims, transition)
        : renderer.renderRgbaFrame(t, audio, activeScene, overlay, dims, transition);
    },
    onProgress,
  });

  const promise = handle.promise.finally(() => {
    renderer.dispose();
    isolatedAssets.dispose();
  });

  return {
    promise,
    cancel: () => handle.cancel(),
  };
};
