import { createSceneImages, type ResolveImage } from '../domain/scene-images';
import type { AudioTrimRange, ExportAudioOptions } from '@prismreel/shared';
import { resolveEffectiveClipBounds } from '@/engine/audio/clip-bounds';
import { toIpcPayload } from '@/utils';
import type {
  AnalyzedAudioTrack,
  ExportDialogStartPayload,
  ExportDialogStatus,
  ExportProgressSnapshot,
  ExportRunResult,
  ForegroundOverlayContext,
  MusicStageParams,
} from '@/types';
import {
  computeAudioFxDspParameters,
  resolveExportedClipDurationSec,
  resolveAudioFxState,
} from '@/engine/audio/audio-fx-graph';
import { renderOfflineMusicAudioWav } from '@/engine/audio/offline-audio-renderer';
import { sampleAnalyzedAudioFrame } from '@/engine/audio/pcm-analyzer';
import { sampleSyntheticAudioFrame } from '@/engine/audio/synthetic-audio';
import { OffscreenMusicCompositor } from '@/engine/export/offscreen-compositor';
import { ExportCanceledError, runMp4Export, type ExportTaskHandle } from '@/engine/export/mp4-session';
import { createStoryboardEvaluator } from '@/engine/storyboard/storyboard-engine';
import { resolveExportDimensions } from '@/engine/render-dimensions';
import { toVisualScene } from '../domain/scene-reducer';

interface ExportSnapshot {
  resolveImage: ResolveImage;
  stage: MusicStageParams;
  trim: AudioTrimRange;
  track: AnalyzedAudioTrack | null;
  audio: AudioBuffer | null;
  hasAudio: boolean;
  sourceAsset?: { projectId: string; audioId: string };
  overlay: ForegroundOverlayContext;
  suggestedFileName: string;
}

/**
 * 冻结当前场景与真实音轨，使用独立 GPU 资源和有界端口逐帧导出。
 */
export const useMusicExport = (snapshot: () => ExportSnapshot) => {
  const exportStatus = ref<ExportDialogStatus>('idle');
  const exportProgress = ref<ExportProgressSnapshot | null>(null);
  const exportResult = ref<ExportRunResult | null>(null);
  const exportErrorMessage = ref('');
  let active: ExportTaskHandle | null = null;

  const handleResetExport = () => {
    if (active) return;
    exportStatus.value = 'idle';
    exportProgress.value = null;
    exportResult.value = null;
    exportErrorMessage.value = '';
  };

  const handleStartExport = async (options: ExportDialogStartPayload) => {
    if (active) return;
    handleResetExport();
    let compositor: OffscreenMusicCompositor | undefined;
    try {
      const input = snapshot();
      if (!input.stage.shaderId) throw new Error('请先生成画面或手动选择舞台。');
      if (input.hasAudio && !input.audio && !input.sourceAsset)
        throw new Error('当前音频尚未解码，无法制作包含所选音轨的 MP4。');
      const stage = toIpcPayload(input.stage);
      const scene = toVisualScene(stage);
      const evaluateScene = createStoryboardEvaluator(scene);
      const dims = resolveExportDimensions(scene.aspectRatio, options.resolution);
      const bounds = resolveEffectiveClipBounds(
        input.audio?.duration ?? input.track?.durationSec ?? options.noAudioDurationSec,
        input.trim
      );
      const trim = input.hasAudio
        ? { ...input.trim, startSec: bounds.trimStartSec, endSec: bounds.trimEndSec }
        : { startSec: 0, endSec: options.noAudioDurationSec, fadeInSec: 0, fadeOutSec: 0 };
      const fx = resolveAudioFxState({
        preset: input.hasAudio ? stage.audioFxPreset : 'off',
        intensity: stage.audioFxIntensity,
        playbackRate: stage.playbackRate,
      });
      const durationSec = resolveExportedClipDurationSec(trim.startSec, trim.endSec, fx.preset, fx.playbackRate);
      const dsp = computeAudioFxDspParameters(fx);
      const images = createSceneImages(input.resolveImage);
      const overlay = { ...input.overlay, effectiveRate: fx.playbackRate, lyrics: toIpcPayload(input.overlay.lyrics) };
      compositor = new OffscreenMusicCompositor();
      const renderer = compositor;
      if (!renderer.isReady) throw new Error('无法初始化离屏 WebGL2 舞台。');
      exportStatus.value = 'exporting';
      const pixelFormat = renderer.resolvePixelFormat(dims);
      active = runMp4Export({
        start: {
          width: dims.width,
          height: dims.height,
          fps: options.fps,
          quality: options.quality,
          durationSec,
          pixelFormat,
          preferHardwareEncoder: options.preferHardwareEncoder,
          outputPath: options.outputPath,
          suggestedFileName: input.suggestedFileName,
        },
        prepareAudio: async (signal): Promise<ExportAudioOptions> => {
          const { activeScene, transition } = evaluateScene(trim.startSec);
          await renderer.prepareScene(activeScene, transition);
          if (!images.matches(activeScene, transition)) await images.prepare(activeScene, transition);
          images.bind(overlay, transition);
          signal.throwIfAborted();
          if (activeScene.shaderId === 'image-backdrop' && !overlay.backgroundImage)
            throw new Error('背景图片尚未解码。');
          if (scene.cover?.enabled && !overlay.coverImage) throw new Error('封面尚未解码。');
          if (!input.audio) {
            if (!input.hasAudio || !input.sourceAsset) return { mode: 'none' };
            const audioFilters: string[] = [];
            if (fx.playbackRate !== 1)
              audioFilters.push(
                'aresample=44100',
                'asetrate=' + Math.round(44100 * fx.playbackRate),
                'aresample=44100'
              );
            if (fx.preset === 'bass-boost') audioFilters.push('bass=g=' + Math.round(fx.intensity * 10));
            if (fx.preset === '8d-orbit') audioFilters.push('apulsator=hz=' + fx.panSpeedHz.toFixed(3));
            if (fx.preset === 'muffled-room') audioFilters.push('lowpass=f=1200');
            if (fx.preset === 'concert-hall' || fx.preset === 'slowed-reverb')
              audioFilters.push('aecho=0.9:0.8:80:0.2');
            return {
              mode: 'source-file',
              sourceAsset: input.sourceAsset,
              trimStartSec: trim.startSec,
              clipDurationSec: trim.endSec - trim.startSec,
              fadeInSec: trim.fadeInSec,
              fadeOutSec: trim.fadeOutSec,
              audioFilters,
            };
          }
          const wavBytes = await renderOfflineMusicAudioWav(
            {
              sourceBuffer: input.audio,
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
            enable8D: input.overlay.enable8D || fx.preset === '8d-orbit',
            panSpeedHz: fx.panSpeedHz,
          };
          const audio = input.track
            ? sampleAnalyzedAudioFrame(input.track, t, sampleOptions)
            : sampleSyntheticAudioFrame(t, { ...sampleOptions, durationSec: trim.endSec });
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
        onProgress: (value) => {
          exportProgress.value = value;
        },
      });
      exportResult.value = await active.promise;
      exportStatus.value = 'done';
    } catch (cause) {
      if (cause instanceof ExportCanceledError) {
        exportStatus.value = 'idle';
      } else {
        exportStatus.value = 'error';
        exportErrorMessage.value = cause instanceof Error ? cause.message : '导出失败。';
      }
    } finally {
      active = null;
      compositor?.dispose();
    }
  };
  const handleCancelExport = () => active?.cancel();
  onBeforeUnmount(() => {
    void handleCancelExport();
  });
  return {
    exportStatus,
    exportProgress,
    exportResult,
    exportErrorMessage,
    handleStartExport,
    handleCancelExport,
    handleResetExport,
  };
};
