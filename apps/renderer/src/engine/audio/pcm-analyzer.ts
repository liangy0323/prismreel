import type { AnalyzedAudioTrack, AnalyzedSampleOptions, EngineAudioFrame } from '@/types';

import { resolveEffectiveClipBounds } from './clip-bounds';

/**
 * 离线音频分析时间轴采样率（30Hz 帧率，3 分钟曲目仅 5400 帧，内存极轻且支持任意时刻插值）
 */
export const AUDIO_ANALYSIS_FPS = 30;

/**
 * 32 段归一化对数频谱宽度（与前景声场光轨对齐）
 */
export const AUDIO_SPECTRUM_BANDS = 32;

/**
 * 默认 PCM 波形柱条数量（兼顾裁剪弹层视觉细腻度与绘制性能）
 */
export const DEFAULT_WAVEFORM_BAR_COUNT = 160;

/**
 * 512 点基-2 快速傅里叶变换窗口大小（44.1kHz 下约 86Hz/bin）
 */
const FFT_SIZE = 512;
const FFT_HALF = FFT_SIZE / 2;

/**
 * 预计算 Hann 窗函数与位反转查表，避免逐帧重复分配与三角运算
 */
const HANN_WINDOW = new Float32Array(FFT_SIZE);
const BIT_REVERSAL = new Uint16Array(FFT_SIZE);
const COS_TABLE = new Float32Array(FFT_HALF);
const SIN_TABLE = new Float32Array(FFT_HALF);

(() => {
  const bits = Math.log2(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i += 1) {
    HANN_WINDOW[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
    let rev = 0;
    let val = i;
    for (let b = 0; b < bits; b += 1) {
      rev = (rev << 1) | (val & 1);
      val >>= 1;
    }
    BIT_REVERSAL[i] = rev;
  }
  for (let i = 0; i < FFT_HALF; i += 1) {
    const angle = (-2 * Math.PI * i) / FFT_SIZE;
    COS_TABLE[i] = Math.cos(angle);
    SIN_TABLE[i] = Math.sin(angle);
  }
})();

/**
 * 原地执行 512 点基-2 Cooley-Tukey FFT，并将前半幅值写入 `magnitudes`
 */
const computeFftMagnitudes = (real: Float32Array, imag: Float32Array, magnitudes: Float32Array): void => {
  for (let i = 0; i < FFT_SIZE; i += 1) {
    const j = BIT_REVERSAL[i]!;
    if (j > i) {
      const tmpR = real[i]!;
      real[i] = real[j]!;
      real[j] = tmpR;
    }
    imag[i] = 0;
  }

  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >> 1;
    const step = FFT_SIZE / size;
    for (let start = 0; start < FFT_SIZE; start += size) {
      for (let k = 0; k < half; k += 1) {
        const twIdx = k * step;
        const wr = COS_TABLE[twIdx]!;
        const wi = SIN_TABLE[twIdx]!;
        const evenIdx = start + k;
        const oddIdx = evenIdx + half;
        const or = real[oddIdx]!;
        const oi = imag[oddIdx]!;
        const tr = wr * or - wi * oi;
        const ti = wr * oi + wi * or;
        real[oddIdx] = real[evenIdx]! - tr;
        imag[oddIdx] = imag[evenIdx]! - ti;
        real[evenIdx] = real[evenIdx]! + tr;
        imag[evenIdx] = imag[evenIdx]! + ti;
      }
    }
  }

  const norm = 2 / FFT_SIZE;
  for (let i = 0; i < FFT_HALF; i += 1) {
    const re = real[i]!;
    const im = imag[i]!;
    magnitudes[i] = Math.hypot(re, im) * norm;
  }
};

/**
 * 利用鼓点包络自相关估算曲目 BPM（区间 70~175 BPM）
 */
const estimateTrackBpm = (beatTrack: Float32Array, framesPerSec: number): number => {
  const n = beatTrack.length;
  if (n < framesPerSec * 4) {
    return 120;
  }

  const minLag = Math.max(4, Math.round((60 / 175) * framesPerSec));
  const maxLag = Math.min(n - 1, Math.round((60 / 70) * framesPerSec));
  let bestLag = Math.round((60 / 120) * framesPerSec);
  let bestScore = 0;

  // 采样前 45 秒即可稳健捕获主节拍周期，兼顾长音频分析速度
  const limit = Math.min(n, framesPerSec * 45);
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let score = 0;
    const span = limit - lag;
    for (let i = 0; i < span; i += 1) {
      score += beatTrack[i]! * beatTrack[i + lag]!;
    }
    const normalized = span > 0 ? score / span : 0;
    if (normalized > bestScore) {
      bestScore = normalized;
      bestLag = lag;
    }
  }

  if (bestScore < 0.004) {
    return 120;
  }
  const rawBpm = (60 * framesPerSec) / bestLag;
  return Math.round(Math.min(180, Math.max(68, rawBpm)));
};

/**
 * 对单声道 PCM 样本执行全量离线波形、三频 FFT、32 段频谱与鼓点包络分析
 *
 * 纯数学确定性函数，无 DOM / 浏览器主线程 API 依赖，可直接运行于 Web Worker 或 Node 单元测试。
 *
 * @param channelData 单声道归一化 PCM 浮点样本（-1~1）
 * @param sampleRate 音频采样率（Hz）
 * @param barCount 波形柱条数量（默认 160）
 */
export const analyzePcmAudio = (
  channelData: Float32Array,
  sampleRate: number,
  barCount = DEFAULT_WAVEFORM_BAR_COUNT
): AnalyzedAudioTrack => {
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44_100;
  const totalSamples = channelData.length;
  const durationSec = totalSamples > 0 ? totalSamples / safeRate : 0;
  const safeBars = Math.max(16, Math.min(512, Math.floor(barCount)));

  // 1. 提取 160 柱 RMS + 峰值混合波形（视觉层次比纯峰值更丰满）
  const waveformPeaks = new Float32Array(safeBars);
  if (totalSamples > 0) {
    const samplesPerBar = totalSamples / safeBars;
    let maxBarEnergy = 0.0001;
    for (let b = 0; b < safeBars; b += 1) {
      const start = Math.floor(b * samplesPerBar);
      const end = Math.min(totalSamples, Math.max(start + 1, Math.floor((b + 1) * samplesPerBar)));
      const stride = Math.max(1, Math.floor((end - start) / 128));
      let peak = 0;
      let sumSq = 0;
      let count = 0;
      for (let s = start; s < end; s += stride) {
        const absVal = Math.abs(channelData[s]!);
        if (absVal > peak) {
          peak = absVal;
        }
        sumSq += absVal * absVal;
        count += 1;
      }
      const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
      const blended = peak * 0.48 + rms * 0.72;
      waveformPeaks[b] = blended;
      if (blended > maxBarEnergy) {
        maxBarEnergy = blended;
      }
    }
    for (let b = 0; b < safeBars; b += 1) {
      waveformPeaks[b] = Math.min(1, Math.max(0.06, waveformPeaks[b]! / maxBarEnergy));
    }
  }

  // 2. 构建 30Hz 离线 FFT 三频能量、32 段对数频谱与频谱通量鼓点包络
  const frameCount = Math.max(1, Math.ceil(durationSec * AUDIO_ANALYSIS_FPS));
  const bassTrack = new Float32Array(frameCount);
  const midTrack = new Float32Array(frameCount);
  const highTrack = new Float32Array(frameCount);
  const rawFlux = new Float32Array(frameCount);
  const beatTrack = new Float32Array(frameCount);
  const spectrumTrack = new Uint8Array(frameCount * AUDIO_SPECTRUM_BANDS);

  const real = new Float32Array(FFT_SIZE);
  const imag = new Float32Array(FFT_SIZE);
  const mags = new Float32Array(FFT_HALF);
  const prevMags = new Float32Array(FFT_HALF);

  const hzPerBin = safeRate / FFT_SIZE;
  const bassEnd = Math.max(2, Math.min(FFT_HALF - 1, Math.round(250 / hzPerBin)));
  const midEnd = Math.max(bassEnd + 1, Math.min(FFT_HALF - 1, Math.round(2_400 / hzPerBin)));
  const highEnd = Math.max(midEnd + 1, Math.min(FFT_HALF - 1, Math.round(12_000 / hzPerBin)));

  // 预计算 32 段对数频段边界
  const bandRanges = new Uint16Array(AUDIO_SPECTRUM_BANDS + 1);
  const minBin = 1;
  const maxBin = Math.max(minBin + AUDIO_SPECTRUM_BANDS, highEnd);
  for (let b = 0; b <= AUDIO_SPECTRUM_BANDS; b += 1) {
    const ratio = b / AUDIO_SPECTRUM_BANDS;
    const mapped = Math.round(minBin * Math.pow(maxBin / minBin, ratio));
    bandRanges[b] = Math.min(FFT_HALF - 1, Math.max(minBin, mapped));
  }

  let peakBass = 0.001;
  let peakMid = 0.001;
  let peakHigh = 0.001;

  for (let f = 0; f < frameCount; f += 1) {
    const centerSample = Math.floor((f / AUDIO_ANALYSIS_FPS) * safeRate);
    const startSample = Math.max(0, Math.min(Math.max(0, totalSamples - FFT_SIZE), centerSample));

    for (let i = 0; i < FFT_SIZE; i += 1) {
      const sample = startSample + i < totalSamples ? channelData[startSample + i]! : 0;
      real[i] = sample * HANN_WINDOW[i]!;
    }

    computeFftMagnitudes(real, imag, mags);

    let bassSum = 0;
    for (let i = 1; i <= bassEnd; i += 1) {
      bassSum += mags[i]!;
    }
    const bassAvg = bassSum / Math.max(1, bassEnd);

    let midSum = 0;
    for (let i = bassEnd + 1; i <= midEnd; i += 1) {
      midSum += mags[i]!;
    }
    const midAvg = midSum / Math.max(1, midEnd - bassEnd);

    let highSum = 0;
    for (let i = midEnd + 1; i <= highEnd; i += 1) {
      highSum += mags[i]!;
    }
    const highAvg = highSum / Math.max(1, highEnd - midEnd);

    bassTrack[f] = bassAvg;
    midTrack[f] = midAvg;
    highTrack[f] = highAvg;
    if (bassAvg > peakBass) peakBass = bassAvg;
    if (midAvg > peakMid) peakMid = midAvg;
    if (highAvg > peakHigh) peakHigh = highAvg;

    // 低中频正向频谱通量作为鼓点瞬态特征
    let flux = 0;
    for (let i = 1; i <= midEnd; i += 1) {
      const diff = mags[i]! - prevMags[i]!;
      if (diff > 0) {
        flux += diff * (i <= bassEnd ? 1.8 : 0.7);
      }
      prevMags[i] = mags[i]!;
    }
    rawFlux[f] = flux;

    // 量化 32 段对数频谱（压缩动态范围以增强视觉对比）
    const baseOffset = f * AUDIO_SPECTRUM_BANDS;
    for (let b = 0; b < AUDIO_SPECTRUM_BANDS; b += 1) {
      const lo = bandRanges[b]!;
      const hi = Math.max(lo, bandRanges[b + 1]!);
      let bandPeak = 0;
      for (let k = lo; k <= hi; k += 1) {
        if (mags[k]! > bandPeak) {
          bandPeak = mags[k]!;
        }
      }
      const compressed = Math.min(1, Math.pow(bandPeak * 3.8, 0.58));
      spectrumTrack[baseOffset + b] = Math.round(compressed * 255);
    }
  }

  // 归一化三频能量并轻度时间平滑，兼顾动态冲击与丝滑质感
  let smoothBass = 0;
  let smoothMid = 0;
  let smoothHigh = 0;
  for (let f = 0; f < frameCount; f += 1) {
    const nb = Math.min(1, Math.pow(bassTrack[f]! / peakBass, 0.72));
    const nm = Math.min(1, Math.pow(midTrack[f]! / peakMid, 0.72));
    const nh = Math.min(1, Math.pow(highTrack[f]! / peakHigh, 0.75));
    smoothBass = smoothBass * 0.45 + nb * 0.55;
    smoothMid = smoothMid * 0.5 + nm * 0.5;
    smoothHigh = smoothHigh * 0.52 + nh * 0.48;
    bassTrack[f] = smoothBass;
    midTrack[f] = smoothMid;
    highTrack[f] = smoothHigh;
  }

  // 自适应局部阈值提取鼓点瞬态，并叠加自然指数衰减
  let beatEnv = 0;
  const halfWin = 7;
  for (let f = 0; f < frameCount; f += 1) {
    let localSum = 0;
    let localCount = 0;
    const lo = Math.max(0, f - halfWin);
    const hi = Math.min(frameCount - 1, f + halfWin);
    for (let k = lo; k <= hi; k += 1) {
      localSum += rawFlux[k]!;
      localCount += 1;
    }
    const localAvg = localCount > 0 ? localSum / localCount : 0;
    const excess = Math.max(0, rawFlux[f]! - localAvg * 1.28);
    const onset = localAvg > 1e-5 ? Math.min(1, excess / (localAvg * 1.55)) : 0;
    beatEnv = Math.max(onset, beatEnv * 0.8);
    beatTrack[f] = beatEnv;
  }

  const bpm = estimateTrackBpm(beatTrack, AUDIO_ANALYSIS_FPS);

  return {
    durationSec,
    bpm,
    waveformPeaks,
    framesPerSec: AUDIO_ANALYSIS_FPS,
    frameCount,
    bassTrack,
    midTrack,
    highTrack,
    beatTrack,
    spectrumTrack,
  };
};

/**
 * 滑动窗口定位整首曲目能量最高的高潮片段区间（供「副歌 15s / 高潮 30s / 片段 60s」一键定位）
 *
 * @param waveformPeaks 归一化波形数组
 * @param durationSec 音频总时长（秒）
 * @param windowSec 目标高潮片段长度（秒）
 */
export const findLoudestClipWindow = (
  waveformPeaks: ArrayLike<number>,
  durationSec: number,
  windowSec: number
): { startSec: number; endSec: number } => {
  const safeDuration = Math.max(1, Number.isFinite(durationSec) ? durationSec : 1);
  const targetSpan = Math.min(safeDuration, Math.max(3, windowSec));
  const count = waveformPeaks.length;
  if (count === 0 || targetSpan >= safeDuration - 0.1) {
    return { startSec: 0, endSec: safeDuration };
  }

  const windowBars = Math.max(1, Math.min(count, Math.round((targetSpan / safeDuration) * count)));
  let bestStartBar = 0;
  let bestSum = -1;
  let runningSum = 0;

  for (let i = 0; i < count; i += 1) {
    runningSum += Number(waveformPeaks[i] ?? 0);
    if (i >= windowBars) {
      runningSum -= Number(waveformPeaks[i - windowBars] ?? 0);
    }
    if (i >= windowBars - 1 && runningSum > bestSum) {
      bestSum = runningSum;
      bestStartBar = i - windowBars + 1;
    }
  }

  const rawStart = (bestStartBar / count) * safeDuration;
  const startSec = Math.round(Math.min(safeDuration - targetSpan, Math.max(0, rawStart)) * 10) / 10;
  const endSec = Math.round(Math.min(safeDuration, startSec + targetSpan) * 10) / 10;
  return { startSec, endSec };
};

/**
 * 从离线分析音轨按任意时刻线性插值读取确定性 `EngineAudioFrame`
 *
 * 同时服务实时预览、时间轴静止拖拽与未来 T5 离线逐帧导出，保证音画帧级零漂移。
 *
 * @param track 离线分析完成的音频特征对象
 * @param timeSec 目标渲染时刻（秒）
 * @param options 8D 声场与裁剪边界参数
 */
export const sampleAnalyzedAudioFrame = (
  track: AnalyzedAudioTrack,
  timeSec: number,
  options: AnalyzedSampleOptions
): EngineAudioFrame => {
  const safeTime = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
  const bounds = resolveEffectiveClipBounds(track.durationSec, options.trim);
  const animated = options.animated !== false;
  const panSpeedHz =
    typeof options.panSpeedHz === 'number' && Number.isFinite(options.panSpeedHz) && options.panSpeedHz > 0
      ? options.panSpeedHz
      : 0.16;

  const exactFrame = safeTime * track.framesPerSec;
  const idx0 = Math.min(track.frameCount - 1, Math.max(0, Math.floor(exactFrame)));
  const idx1 = Math.min(track.frameCount - 1, idx0 + 1);
  const frac = Math.min(1, Math.max(0, exactFrame - idx0));

  const lerp = (arr: Float32Array): number => arr[idx0]! * (1 - frac) + arr[idx1]! * frac;
  const bass = lerp(track.bassTrack);
  const mid = lerp(track.midTrack);
  const high = lerp(track.highTrack);
  const beat = lerp(track.beatTrack);
  const pan = options.enable8D
    ? animated
      ? Math.sin(safeTime * Math.PI * 2 * panSpeedHz) * (options.spatialPanDepth ?? 0.86)
      : Math.sin(safeTime * Math.PI * 2 * panSpeedHz) * 0.55
    : 0;

  const spectrum: number[] = new Array(AUDIO_SPECTRUM_BANDS);
  const offset0 = idx0 * AUDIO_SPECTRUM_BANDS;
  const offset1 = idx1 * AUDIO_SPECTRUM_BANDS;
  for (let b = 0; b < AUDIO_SPECTRUM_BANDS; b += 1) {
    const v0 = track.spectrumTrack[offset0 + b]! / 255;
    const v1 = track.spectrumTrack[offset1 + b]! / 255;
    spectrum[b] = Math.max(0.05, v0 * (1 - frac) + v1 * frac);
  }

  return {
    bass,
    mid,
    high,
    beat,
    pan,
    spectrum,
    durationSec: bounds.durationSec,
    trimStartSec: bounds.trimStartSec,
    trimEndSec: bounds.trimEndSec,
  };
};
