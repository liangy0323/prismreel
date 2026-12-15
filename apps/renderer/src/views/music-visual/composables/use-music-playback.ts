import { resolveEffectiveAudioDsp } from '@prismreel/shared';
import type { Ref } from 'vue';
import { WebAudioMusicPlayer } from '@/engine/audio/web-audio-player';
import { toast } from '@/composables';
import type { AudioTrimRange, MusicStageParams, MusicPlaybackController } from '@/types';

/**
 * 以音频或预览时钟驱动舞台播放，按较低频率同步时间轴状态。
 */
export const useMusicPlayback = (
  stageParams: Ref<MusicStageParams>,
  audioDurationSec: Ref<number>,
  hasLocalAudio: Ref<boolean>,
  audioFailed: Ref<boolean>
): MusicPlaybackController => {
  const player = new WebAudioMusicPlayer();
  const isPlaying = ref(false);
  const isMuted = ref(false);
  const currentTimeSec = ref(0);

  const trim = ref<AudioTrimRange>({
    startSec: 0,
    endSec: 0,
    fadeInSec: 0,
    fadeOutSec: 0,
  });

  /* ==================== 60fps 播放引擎（12fps 节流同步 UI） ==================== */
  let rafId: number | null = null;
  let lastFrameTs = 0;
  let lastUiSyncTs = 0;
  let internalTimeSec = 0;

  const stopPlaybackLoop = (): void => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  // 空舞台也有独立预览时钟；音轨导入后以播放器为准。
  const previewDurationSec = 5;
  let clockState = { playing: false, hasAudio: false, start: 0, end: previewDurationSec, enable8D: false };
  watchEffect(
    () => {
      const dsp = resolveEffectiveAudioDsp(stageParams.value);
      clockState = {
        playing: isPlaying.value,
        hasAudio: hasLocalAudio.value,
        start: trim.value.startSec,
        end: trim.value.endSec,
        enable8D: dsp.spatial.mode !== 'off' && (dsp.spatial.mode === 'static' || dsp.spatial.depth > 0.001),
      };
    },
    { flush: 'sync' }
  );
  const tickPlayback = (now: number): void => {
    if (!clockState.playing) return;
    if (clockState.hasAudio) {
      internalTimeSec = player.getCurrentTime();
      if (!player.isPlaying) {
        pausePlayback();
        return;
      }
      if (!player.decodedBuffer && internalTimeSec >= clockState.end - 0.01) {
        player.seek(clockState.start);
        internalTimeSec = clockState.start;
      }
    } else {
      const dtSec = lastFrameTs ? Math.min(0.1, (now - lastFrameTs) / 1000) : 0;
      lastFrameTs = now;
      internalTimeSec += dtSec;
      if (internalTimeSec >= clockState.end) internalTimeSec = clockState.start;
    }
    if (now - lastUiSyncTs >= 80) {
      currentTimeSec.value = Math.round(internalTimeSec * 100) / 100;
      lastUiSyncTs = now;
    }
    rafId = requestAnimationFrame(tickPlayback);
  };
  const startPlaybackLoop = (): void => {
    if (isPlaying.value) return;
    isPlaying.value = true;
    lastFrameTs = performance.now();
    lastUiSyncTs = lastFrameTs;
    rafId = requestAnimationFrame(tickPlayback);
  };

  const pausePlayback = (): void => {
    isPlaying.value = false;
    stopPlaybackLoop();
    currentTimeSec.value = Math.round(internalTimeSec * 100) / 100;
  };

  const handleTogglePlay = async (): Promise<void> => {
    if (isPlaying.value) {
      player.pause();
      pausePlayback();
      return;
    }
    if (!hasLocalAudio.value) {
      startPlaybackLoop();
      return;
    }
    if (!player.hasLoadedTrack) {
      toast.info(audioFailed.value ? '无法读取当前音轨，请重新选择音频。' : '请等待音轨加载完成。');
      return;
    }
    try {
      if (await player.play(internalTimeSec)) startPlaybackLoop();
    } catch {
      toast.error('无法播放所选音轨。');
    }
  };

  const handleSeek = (nextSec: number): void => {
    const target = Math.min(audioDurationSec.value, Math.max(0, nextSec));
    internalTimeSec = hasLocalAudio.value && player.hasLoadedTrack ? player.seek(target) : target;
    currentTimeSec.value = Math.round(internalTimeSec * 100) / 100;
  };
  watch(
    trim,
    (value) => {
      player.setTrimRange(value);
      if (
        player.hasLoadedTrack &&
        !player.isPlaying &&
        (internalTimeSec < value.startSec || internalTimeSec >= value.endSec)
      )
        handleSeek(value.startSec);
    },
    { deep: true }
  );
  watch(isMuted, (value) => player.setMuted(value));
  watchEffect(() => {
    const audioDsp = resolveEffectiveAudioDsp(stageParams.value);
    player.setAudioFx({
      audioDsp,
      preset: stageParams.value.audioFxPreset,
      intensity: stageParams.value.audioFxIntensity,
      playbackRate: audioDsp.time.playbackRate,
    });
  });

  return {
    player,
    trim,
    isPlaying,
    isMuted,
    currentTimeSec,
    handleSeek,
    handleTogglePlay,
    pausePlayback,
    previewDurationSec,
    get clockState() {
      return clockState;
    },
    get time() {
      return internalTimeSec;
    },
    set time(sec: number) {
      internalTimeSec = sec;
    },
  };
};
