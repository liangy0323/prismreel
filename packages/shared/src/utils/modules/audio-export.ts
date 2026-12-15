import {
  EXPORT_AUDIO_AAC_BITRATES,
  EXPORT_AUDIO_CHANNELS,
  EXPORT_AUDIO_SAMPLE_RATE,
  EXPORT_AUDIO_WAV_BITS_PER_SAMPLE,
  EXPORT_MAX_RENDERED_WAV_BYTES,
} from '../../constants/modules/export';
import type { AudioExportPlan, AudioExportPlanInput, IdentityAudioDspInput } from '../../types/modules/audio-dsp';
import type { ExportQualityPreset } from '../../types/modules/electron';

import { summarizeActiveAudioModules } from './audio-dsp';

const WAV_HEADER_BYTES = 44;

/**
 * 判断当前生效声场是否属于恒等原声（零染色、原速、零额外增益）。
 *
 * 不能仅凭预设名称判定：优先依据展开后的完整 `AudioDspSpec` 判断全部模块均为中性。
 */
export const isIdentityAudioDsp = (input: IdentityAudioDspInput): boolean => {
  if (input.spec) {
    return summarizeActiveAudioModules(input.spec).length === 0;
  }
  if (input.hasActiveCustomDsp) return false;
  const rate = typeof input.playbackRate === 'number' && Number.isFinite(input.playbackRate) ? input.playbackRate : 1;
  if (Math.abs(rate - 1) > 1e-4) return false;
  const gainDb = typeof input.outputGainDb === 'number' && Number.isFinite(input.outputGainDb) ? input.outputGainDb : 0;
  if (Math.abs(gainDb) > 1e-4) return false;
  const preset = input.preset ?? 'off';
  if (preset === 'off') return true;
  const intensity = typeof input.intensity === 'number' && Number.isFinite(input.intensity) ? input.intensity : 1;
  return intensity <= 0.001;
};

/**
 * 按输出时长与 PCM 规格精确估算中间立体声 WAV 的字节数。
 */
export const estimateRenderedWavBytes = (
  outputDurationSec: number,
  sampleRate = EXPORT_AUDIO_SAMPLE_RATE,
  bitsPerSample: 16 | 24 = EXPORT_AUDIO_WAV_BITS_PER_SAMPLE
): number => {
  const safeDuration = Number.isFinite(outputDurationSec) && outputDurationSec > 0 ? outputDurationSec : 0;
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? Math.round(sampleRate) : EXPORT_AUDIO_SAMPLE_RATE;
  const bytesPerFrame = EXPORT_AUDIO_CHANNELS * (bitsPerSample / 8);
  const frameCount = Math.max(1, Math.ceil(safeDuration * safeRate));
  return WAV_HEADER_BYTES + frameCount * bytesPerFrame;
};

/**
 * 根据导出画质档位解析对应的 AAC 音频码率字符串。
 */
export const resolveExportAudioBitrate = (quality: ExportQualityPreset = 'high'): string =>
  EXPORT_AUDIO_AAC_BITRATES[quality] ?? EXPORT_AUDIO_AAC_BITRATES.high;

/**
 * 统一决定音频导出路由，由快照校验与导出执行器共同调用：
 * - 无音轨：纯视觉静音导出；
 * - 恒等原声且具备受控源文件：优先走 `source-file` 由 FFmpeg 直读裁剪与淡化，跳过中间 WAV；
 * - 恒等原声但仅有解码缓冲：走 `rendered-wav`（绕过声场处理链，仅执行必要裁剪与淡化）；
 * - 启用任意 DSP 或变速且有解码缓冲：走统一离线处理图输出 48 kHz / 24-bit WAV；
 * - 特殊封装未解码出 PCM 却要求声场处理：显式阻断并提示，绝不用粗近似滤镜冒充；
 * - 声明含音轨但所有来源均不可用：显式阻断，绝不静默降级为无声。
 */
export const resolveAudioExportPlan = (input: AudioExportPlanInput): AudioExportPlan => {
  if (!input.hasAudio) {
    return { kind: 'none' };
  }
  if (!input.hasDecodedBuffer && !input.hasSourceAsset) {
    return {
      kind: 'blocked',
      code: 'AUDIO_MISSING',
      reason: '当前音频来源不可用，请重新导入音频后再导出包含音轨的 MP4。',
    };
  }
  if (input.isIdentity && input.hasSourceAsset) {
    return { kind: 'source-file' };
  }
  if (!input.hasDecodedBuffer) {
    return {
      kind: 'blocked',
      code: 'DSP_REQUIRES_DECODED_PCM',
      reason: '该音频封装暂不支持离线声场重渲染，请先切换为「原声高保真」导出或更换标准 WAV / MP3 / FLAC 音频。',
    };
  }

  const sampleRate = input.sampleRate ?? EXPORT_AUDIO_SAMPLE_RATE;
  const bitsPerSample = input.bitsPerSample ?? EXPORT_AUDIO_WAV_BITS_PER_SAMPLE;
  const maxWavBytes = input.maxWavBytes ?? EXPORT_MAX_RENDERED_WAV_BYTES;
  const estimatedWavBytes = estimateRenderedWavBytes(input.outputDurationSec, sampleRate, bitsPerSample);

  if (estimatedWavBytes > maxWavBytes) {
    const bytesPerSec = sampleRate * EXPORT_AUDIO_CHANNELS * (bitsPerSample / 8);
    const maxMinutes = Math.floor((maxWavBytes - WAV_HEADER_BYTES) / bytesPerSec / 60);
    const maxRemSec = Math.floor(((maxWavBytes - WAV_HEADER_BYTES) / bytesPerSec) % 60);
    const limitMb = Math.round(maxWavBytes / (1024 * 1024));
    return {
      kind: 'blocked',
      code: 'WAV_SIZE_LIMIT_EXCEEDED',
      reason: `声场预渲染音频预计超过 ${limitMb} MiB 上限（当前规格约支持最长 ${maxMinutes} 分 ${maxRemSec} 秒成片），请缩短裁剪片段或切换「原声高保真」直出。`,
    };
  }

  return {
    kind: 'rendered-wav',
    bypassDsp: input.isIdentity,
    estimatedWavBytes,
  };
};
