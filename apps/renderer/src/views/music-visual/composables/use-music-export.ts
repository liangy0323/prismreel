import type { AudioTrimRange, ExportAudioOptions } from '@prismreel/shared';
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
import { resolveExportedClipDurationSec, resolveAudioFxState } from '@/engine/audio/audio-fx-graph';
import { renderOfflineMusicAudioWav } from '@/engine/audio/offline-audio-renderer';
import { sampleAnalyzedAudioFrame } from '@/engine/audio/pcm-analyzer';
import { sampleSyntheticAudioFrame } from '@/engine/audio/synthetic-audio';
import { OffscreenMusicCompositor } from '@/engine/export/offscreen-compositor';
import { ExportCanceledError, runMp4Export, type ExportTaskHandle } from '@/engine/export/mp4-session';
import { createStoryboardEvaluator } from '@/engine/storyboard/storyboard-engine';
import { resolveExportDimensions } from '@/engine/render-dimensions';
import { toVisualScene } from '../domain/scene-reducer';

interface ExportSnapshot {
  stage: MusicStageParams;
  trim: AudioTrimRange;
  track: AnalyzedAudioTrack | null;
  audio: AudioBuffer | null;
  hasAudio: boolean;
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
      if (input.hasAudio && !input.audio) throw new Error('当前音频尚未解码，无法制作包含所选音轨的 MP4。');
      const stage = toIpcPayload(input.stage);
      const scene = toVisualScene(stage);
      const evaluateScene = createStoryboardEvaluator(scene);
      const dims = resolveExportDimensions(scene.aspectRatio, options.resolution);
      const trim = input.hasAudio
        ? { ...input.trim }
        : { startSec: 0, endSec: options.noAudioDurationSec, fadeInSec: 0, fadeOutSec: 0 };
      const fx = resolveAudioFxState({
        preset: stage.audioFxPreset,
        intensity: stage.audioFxIntensity,
        playbackRate: stage.playbackRate,
      });
      const durationSec = resolveExportedClipDurationSec(trim.startSec, trim.endSec, fx.preset, fx.playbackRate);
      const overlay = { ...input.overlay, lyrics: toIpcPayload(input.overlay.lyrics) };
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
          signal.throwIfAborted();
          if (scene.shaderId === 'image-backdrop' && !overlay.backgroundImage) throw new Error('背景图片尚未解码。');
          if (scene.cover?.enabled && !overlay.coverImage) throw new Error('封面尚未解码。');
          if (!input.audio) return { mode: 'none' };
          const wavBytes = await renderOfflineMusicAudioWav({
            sourceBuffer: input.audio,
            trim,
            fxPreset: fx.preset,
            fxIntensity: fx.intensity,
            playbackRate: fx.playbackRate,
          });
          signal.throwIfAborted();
          return { mode: 'rendered-wav', wavBytes };
        },
        produceFrame: async (_sequence, elapsed) => {
          const t = Math.min(trim.endSec, trim.startSec + elapsed * fx.playbackRate);
          const sampleOptions = { trim, enable8D: fx.preset === '8d-orbit', panSpeedHz: fx.panSpeedHz };
          const audio = input.track
            ? sampleAnalyzedAudioFrame(input.track, t, sampleOptions)
            : sampleSyntheticAudioFrame(t, { ...sampleOptions, durationSec: trim.endSec });
          const { activeScene, transition } = evaluateScene(t);
          await renderer.prepareScene(activeScene, transition);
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
