import {
  EXPORT_AUDIO_SAMPLE_RATE,
  EXPORT_AUDIO_WAV_BITS_PER_SAMPLE,
  EXPORT_MAX_RENDERED_WAV_BYTES,
  estimateRenderedWavBytes,
  isIdentityAudioDsp,
  resolveAudioTiming,
} from '@prismreel/shared';
import type { OfflineAudioRenderOptions } from '@/types';

import { AudioFxProcessorChain, audioFxStateToDspSpec, resolveAudioFxState } from './audio-fx-graph';
import { resolveEffectiveClipBounds } from './clip-bounds';

const PEAK_GUARD_KNEE_START = 0.85;
const PEAK_GUARD_CEILING = 0.891;

/**
 * 仅对已激活声场处理后的极少数超阈值瞬态应用透明软天花板保护，避免数字硬削波。
 * 恒等原声路径绝不调用此函数，保持原曲样本完整不变。
 */
const applySoftPeakGuard = (sample: number): number => {
  if (!Number.isFinite(sample)) return 0;
  const abs = Math.abs(sample);
  if (abs <= PEAK_GUARD_KNEE_START) return sample;
  const headroom = PEAK_GUARD_CEILING - PEAK_GUARD_KNEE_START;
  const excess = (abs - PEAK_GUARD_KNEE_START) / headroom;
  const shaped = PEAK_GUARD_KNEE_START + headroom * Math.tanh(excess);
  return sample < 0 ? -shaped : shaped;
};

const clampFiniteUnit = (sample: number): number => {
  if (!Number.isFinite(sample)) return 0;
  return Math.max(-1, Math.min(1, sample));
};

/**
 * 将双声道浮点 PCM 样本（[-1, 1]）编码为标准 Little-Endian 立体声 RIFF WAV 字节流（默认 24-bit，兼容 16-bit）。
 *
 * 纯数学编码函数，零浏览器环境依赖，可供离线导出与单元测试直接调用。
 *
 * @param left 左声道浮点 PCM 数组
 * @param right 右声道浮点 PCM 数组
 * @param sampleRate 采样率（Hz，默认 48000）
 * @param bitsPerSample PCM 位深（默认 24-bit，兼容 16-bit）
 */
export const encodePcmChannelsToWav = (
  left: Float32Array,
  right: Float32Array,
  sampleRate = EXPORT_AUDIO_SAMPLE_RATE,
  bitsPerSample: 16 | 24 = EXPORT_AUDIO_WAV_BITS_PER_SAMPLE
): Uint8Array => {
  const numChannels = 2;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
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
  if (bitsPerSample === 16) {
    for (let i = 0; i < frameCount; i += 1) {
      const lSample = clampFiniteUnit(left[i] ?? 0);
      const rSample = clampFiniteUnit(right[i] ?? 0);
      view.setInt16(byteOffset, lSample < 0 ? Math.round(lSample * 32768) : Math.round(lSample * 32767), true);
      view.setInt16(byteOffset + 2, rSample < 0 ? Math.round(rSample * 32768) : Math.round(rSample * 32767), true);
      byteOffset += 4;
    }
  } else {
    const out = new Uint8Array(buffer);
    const writeInt24 = (offset: number, sample: number): void => {
      const scaled = sample < 0 ? Math.round(sample * 8388608) : Math.round(sample * 8388607);
      const clamped = Math.max(-8388608, Math.min(8388607, scaled));
      const unsigned = clamped < 0 ? clamped + 0x1000000 : clamped;
      out[offset] = unsigned & 0xff;
      out[offset + 1] = (unsigned >> 8) & 0xff;
      out[offset + 2] = (unsigned >> 16) & 0xff;
    };
    for (let i = 0; i < frameCount; i += 1) {
      writeInt24(byteOffset, clampFiniteUnit(left[i] ?? 0));
      writeInt24(byteOffset + 3, clampFiniteUnit(right[i] ?? 0));
      byteOffset += 6;
    }
  }

  return new Uint8Array(buffer);
};

/**
 * 将 `AudioBuffer` 转为标准立体声 PCM WAV 字节流（单声道自动镜像至双声道，默认 24-bit）
 */
export const encodeAudioBufferToWav = (
  audioBuffer: AudioBuffer,
  bitsPerSample: 16 | 24 = EXPORT_AUDIO_WAV_BITS_PER_SAMPLE
): Uint8Array => {
  const left = audioBuffer.getChannelData(0);
  const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;
  return encodePcmChannelsToWav(left, right, audioBuffer.sampleRate, bitsPerSample);
};

/**
 * 使用 `OfflineAudioContext` 与实时同构 `AudioFxProcessorChain` 离线渲染立体声 WAV（默认 48 kHz / 24-bit）。
 *
 * - 恒等原声态彻底旁路声场处理链且不附加软削波，仅执行必要的裁剪、重采样与淡入淡出；
 * - 启用声场或变速时复用统一 `AudioFxProcessorChain`，输出前对超阈值瞬态做透明保护，避免数字硬削波。
 *
 * @param options 离线音频渲染配置
 */
export const renderOfflineMusicAudioWav = async (
  options: OfflineAudioRenderOptions,
  signal?: AbortSignal
): Promise<Uint8Array> => {
  signal?.throwIfAborted();
  const sampleRate = options.sampleRate ?? EXPORT_AUDIO_SAMPLE_RATE;
  const bitsPerSample = options.bitsPerSample ?? EXPORT_AUDIO_WAV_BITS_PER_SAMPLE;
  const fxState = resolveAudioFxState({
    audioDsp: options.audioDsp,
    preset: options.fxPreset,
    enable8D: options.enable8D,
    intensity: options.fxIntensity,
    playbackRate: options.playbackRate,
    panSpeedHz: options.panSpeedHz,
    reverbMix: options.reverbMix,
  });
  const dspSpec = audioFxStateToDspSpec(fxState);

  const bounds = resolveEffectiveClipBounds(options.sourceBuffer.duration, options.trim);
  const timing = resolveAudioTiming(bounds.trimStartSec, bounds.trimEndSec, dspSpec.time.playbackRate);
  const outputDurationSec = timing.outputDurationSec;
  const totalSamples = Math.max(1, Math.ceil(outputDurationSec * sampleRate));
  const estimatedBytes = estimateRenderedWavBytes(outputDurationSec, sampleRate, bitsPerSample);

  if (estimatedBytes > EXPORT_MAX_RENDERED_WAV_BYTES) {
    const limitMb = Math.round(EXPORT_MAX_RENDERED_WAV_BYTES / (1024 * 1024));
    throw new Error(`离线 WAV 超过 ${limitMb} MiB 上限，请缩短导出片段或切换原声高保真直出。`);
  }

  const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);
  const source = offlineCtx.createBufferSource();
  source.buffer = options.sourceBuffer;
  source.playbackRate.setValueAtTime(dspSpec.time.playbackRate, 0);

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

  const identity = isIdentityAudioDsp({ spec: dspSpec });

  let fxChain: AudioFxProcessorChain | null = null;
  if (identity) {
    source.connect(fadeGain);
    fadeGain.connect(offlineCtx.destination);
  } else {
    fxChain = new AudioFxProcessorChain(offlineCtx);
    fxChain.applyDspSpec(dspSpec, false);
    fxChain.scheduleDynamicAutomation(dspSpec, 0, outputDurationSec, 0, 1 / 30);
    fxChain.syncAmbienceLayers(dspSpec, 0, 0);

    source.connect(fxChain.inputNode);
    fxChain.outputNode.connect(fadeGain);
    fadeGain.connect(offlineCtx.destination);
  }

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
      if (identity) {
        return encodeAudioBufferToWav(rendered, bitsPerSample);
      }
      const left = rendered.getChannelData(0);
      const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
      const guardedL = new Float32Array(left.length);
      const guardedR = new Float32Array(right.length);
      for (let i = 0; i < left.length; i += 1) {
        guardedL[i] = applySoftPeakGuard(left[i] ?? 0);
        guardedR[i] = applySoftPeakGuard(right[i] ?? 0);
      }
      return encodePcmChannelsToWav(guardedL, guardedR, rendered.sampleRate, bitsPerSample);
    } finally {
      if (stop) signal?.removeEventListener('abort', stop);
    }
  } finally {
    fxChain?.dispose();
  }
};
