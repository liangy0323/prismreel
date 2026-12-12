import { resolveEffectiveClipBounds } from './clip-bounds';

import type { EngineAudioFrame, SyntheticAudioOptions } from '@/types';

/**
 * 频谱采样段数（兼顾声场光轨细腻度与 60fps 零压力绘制）
 */
const SPECTRUM_BAND_COUNT = 32;

/**
 * 纯函数合成确定性单帧音频特征
 *
 * 严格只依赖输入时刻 `timeSec` 与配置项，不读取 `Date.now()` 或帧间累加状态，
 * 保证实时预览、拖拽跳转与离线逐帧渲染的画面完全一致。
 *
 * @param timeSec 当前渲染时刻（秒）
 * @param options 8D 声场与裁剪边界参数
 */
export const sampleSyntheticAudioFrame = (timeSec: number, options: SyntheticAudioOptions): EngineAudioFrame => {
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const { durationSec, trimStartSec, trimEndSec } = resolveEffectiveClipBounds(options.durationSec, options.trim);
  const animated = options.animated !== false;
  const panSpeedHz =
    typeof options.panSpeedHz === 'number' && Number.isFinite(options.panSpeedHz) && options.panSpeedHz > 0
      ? options.panSpeedHz
      : 0.16;

  // 120 BPM 确定性节拍相位（每 0.5 秒一拍，每 2 秒一次强底鼓）
  const beatPhase = (safeTime * 2) % 1;
  const barPhase = (safeTime * 0.5) % 1;
  const downbeatBoost = barPhase < 0.25 ? 1.18 : 0.88;
  const rawBeat = Math.exp(-beatPhase * 6.2) * downbeatBoost;

  const beat = animated ? Math.min(1, rawBeat * 0.9) : 0.22;
  const bass = animated ? Math.min(1, 0.22 + beat * 0.62) : 0.36;
  const mid = animated ? Math.min(1, 0.24 + 0.17 * Math.sin(safeTime * 1.45) + beat * 0.18) : 0.28;
  const high = animated ? Math.min(1, 0.18 + 0.15 * Math.cos(safeTime * 2.35) + 0.08 * Math.sin(safeTime * 5.1)) : 0.22;
  const pan = options.enable8D ? (animated ? Math.sin(safeTime * Math.PI * 2 * panSpeedHz) * 0.84 : 0.24) : 0;

  const spectrum: number[] = new Array(SPECTRUM_BAND_COUNT);
  for (let i = 0; i < SPECTRUM_BAND_COUNT; i += 1) {
    const ratio = i / (SPECTRUM_BAND_COUNT - 1);
    const lowWeight = Math.exp(-ratio * 3.2);
    const midWeight = Math.exp(-Math.pow((ratio - 0.42) / 0.24, 2));
    const highWeight = Math.pow(ratio, 1.6);

    const harmonic = animated
      ? 0.5 + 0.5 * Math.sin(safeTime * (2.6 + ratio * 3.4) + i * 0.48 + pan * 1.6)
      : 0.48 + 0.28 * Math.sin(i * 0.55 + 0.8);

    const energy =
      bass * lowWeight * 0.88 + mid * midWeight * 0.72 + high * highWeight * 0.55 + harmonic * (animated ? 0.24 : 0.14);
    spectrum[i] = Math.min(1, Math.max(0.06, energy));
  }

  return {
    bass,
    mid,
    high,
    beat,
    pan,
    spectrum,
    durationSec,
    trimStartSec,
    trimEndSec,
  };
};
