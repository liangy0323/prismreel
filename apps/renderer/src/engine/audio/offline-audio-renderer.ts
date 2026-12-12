import { EXPORT_MAX_RENDERED_WAV_BYTES } from '@prismreel/shared';
import type { OfflineAudioRenderOptions } from '@/types';

import {
  AudioFxProcessorChain,
  computeAudioFxDspParameters,
  resolveAudioFxState,
  resolveExportedClipDurationSec,
} from './audio-fx-graph';
import { resolveEffectiveClipBounds } from './clip-bounds';

/**
 * 离线导出立体声 WAV 默认采样率（与 FFmpeg AAC 44.1kHz 输出匹配）
 */
const OFFLINE_EXPORT_SAMPLE_RATE = 44_100;

/**
 * 将双声道浮点 PCM 样本（[-1, 1]）编码为标准 16-bit Little-Endian 立体声 RIFF WAV 字节流
 *
 * 纯数学编码函数，零浏览器环境依赖，可供离线导出与单元测试直接调用。
 *
 * @param left 左声道浮点 PCM 数组
 * @param right 右声道浮点 PCM 数组
 * @param sampleRate 采样率（Hz）
 */
export const encodePcmChannelsToWav = (
  left: Float32Array,
  right: Float32Array,
  sampleRate = OFFLINE_EXPORT_SAMPLE_RATE
): Uint8Array => {
  const numChannels = 2;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const frameCount = Math.min(left.length, right.length);
  const dataSize = frameCount * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let byteOffset = 44;
  for (let i = 0; i < frameCount; i += 1) {
    const lSample = Math.max(-1, Math.min(1, left[i] ?? 0));
    const rSample = Math.max(-1, Math.min(1, right[i] ?? 0));
    view.setInt16(byteOffset, lSample < 0 ? Math.round(lSample * 32768) : Math.round(lSample * 32767), true);
    view.setInt16(byteOffset + 2, rSample < 0 ? Math.round(rSample * 32768) : Math.round(rSample * 32767), true);
    byteOffset += 4;
  }

  return new Uint8Array(buffer);
};

/**
 * 将 `AudioBuffer` 转为标准立体声 16-bit PCM WAV 字节流（单声道自动镜像至双声道）
 */
export const encodeAudioBufferToWav = (audioBuffer: AudioBuffer): Uint8Array => {
  const left = audioBuffer.getChannelData(0);
  const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;
  return encodePcmChannelsToWav(left, right, audioBuffer.sampleRate);
};

/**
 * 使用 `OfflineAudioContext` 与实时同构 `AudioFxProcessorChain` 离线渲染多声场立体声 WAV
 *
 * 完整支持 7 态声场（含 Slowed + Reverb 降速时长重映射、Live 场馆、黑胶 Lo-Fi、隔壁房间闷响与超重低音），
 * 确保导出 MP4 与实时预览 100% 听感一致、歌词与鼓点零漂移。
 *
 * @param options 离线音频渲染配置
 */
export const renderOfflineMusicAudioWav = async (
  options: OfflineAudioRenderOptions,
  signal?: AbortSignal
): Promise<Uint8Array> => {
  signal?.throwIfAborted();
  const sampleRate = options.sampleRate ?? OFFLINE_EXPORT_SAMPLE_RATE;
  const fxState = resolveAudioFxState({
    preset: options.fxPreset,
    enable8D: options.enable8D,
    intensity: options.fxIntensity,
    playbackRate: options.playbackRate,
    panSpeedHz: options.panSpeedHz,
    reverbMix: options.reverbMix,
  });

  const bounds = resolveEffectiveClipBounds(options.sourceBuffer.duration, options.trim);
  const outputDurationSec = resolveExportedClipDurationSec(
    bounds.trimStartSec,
    bounds.trimEndSec,
    fxState.preset,
    fxState.playbackRate
  );
  const totalSamples = Math.max(1, Math.ceil(outputDurationSec * sampleRate));

  if (44 + totalSamples * 4 > EXPORT_MAX_RENDERED_WAV_BYTES) throw new Error('离线 WAV 超过 160 MiB，请缩短导出片段。');
  const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);
  const source = offlineCtx.createBufferSource();
  source.buffer = options.sourceBuffer;
  source.playbackRate.setValueAtTime(fxState.playbackRate, 0);

  const fadeGain = offlineCtx.createGain();
  const maxFade = outputDurationSec * 0.35;
  const fadeIn = Math.min(maxFade, Math.max(0, options.trim.fadeInSec));
  const fadeOut = Math.min(maxFade, Math.max(0, options.trim.fadeOutSec));

  if (fadeIn > 0.05) {
    fadeGain.gain.setValueAtTime(0.001, 0);
    fadeGain.gain.linearRampToValueAtTime(1, fadeIn);
  } else {
    fadeGain.gain.setValueAtTime(1, 0);
  }

  if (fadeOut > 0.05 && outputDurationSec > fadeOut) {
    const fadeOutStart = Math.max(fadeIn, outputDurationSec - fadeOut);
    fadeGain.gain.setValueAtTime(1, fadeOutStart);
    fadeGain.gain.linearRampToValueAtTime(0.001, outputDurationSec);
  }

  const fxChain = new AudioFxProcessorChain(offlineCtx);
  const dspParams = computeAudioFxDspParameters(fxState);
  fxChain.applyState(fxState, false);

  if (dspParams.spatialPanDepth > 0.001) {
    const stepSec = 1 / 30;
    const initialPan = Math.sin(bounds.trimStartSec * Math.PI * 2 * fxState.panSpeedHz) * dspParams.spatialPanDepth;
    fxChain.pannerNode.pan.setValueAtTime(initialPan, 0);
    for (let t = stepSec; t <= outputDurationSec; t += stepSec) {
      const songTime = bounds.trimStartSec + t * fxState.playbackRate;
      const panVal = Math.sin(songTime * Math.PI * 2 * fxState.panSpeedHz) * dspParams.spatialPanDepth;
      fxChain.pannerNode.pan.linearRampToValueAtTime(panVal, Math.min(outputDurationSec, t));
    }
  }

  if (dspParams.vinylNoiseGain > 0.001) {
    fxChain.ensureVinylNoiseRunning(0);
  }

  source.connect(fxChain.inputNode);
  fxChain.outputNode.connect(fadeGain);
  fadeGain.connect(offlineCtx.destination);

  try {
    // 输出样本数已限定墙钟时长；源从裁剪点按实际速率播放至离线上下文结束。
    source.start(0, bounds.trimStartSec);
    source.stop(outputDurationSec);
    let stop: (() => void) | undefined;
    try {
      const rendered = await new Promise<AudioBuffer>((resolve, reject) => {
        stop = () => {
          void offlineCtx.suspend(offlineCtx.currentTime + 256 / sampleRate).catch(() => {});
          reject(signal?.reason);
        };
        signal?.addEventListener('abort', stop, { once: true });
        offlineCtx.startRendering().then(resolve, reject);
      });
      signal?.throwIfAborted();
      return encodeAudioBufferToWav(rendered);
    } finally {
      if (stop) signal?.removeEventListener('abort', stop);
    }
  } finally {
    fxChain.dispose();
    source.disconnect();
    fadeGain.disconnect();
  }
};
