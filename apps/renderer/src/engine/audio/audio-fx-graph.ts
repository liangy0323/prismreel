import { DEFAULT_AUDIO_FX_INTENSITY, DEFAULT_SLOWED_PLAYBACK_RATE } from '@prismreel/shared';
import type { MusicAudioFxPreset } from '@prismreel/shared';

import type { AudioFxDspParameters, AudioFxImpulseProfile, AudioFxState } from '@/types';

/**
 * 根据声场预设与用户输入计算受限后的有效播放倍速
 */
export const resolveEffectivePlaybackRate = (preset: MusicAudioFxPreset, playbackRate?: number): number => {
  if (preset !== 'slowed-reverb') {
    return 1;
  }
  const raw =
    typeof playbackRate === 'number' && Number.isFinite(playbackRate) ? playbackRate : DEFAULT_SLOWED_PLAYBACK_RATE;
  return Math.round(Math.min(0.94, Math.max(0.78, raw)) * 100) / 100;
};

/**
 * 根据裁剪区间与声场倍速计算实际播放与 MP4 导出的墙钟时长（秒）
 *
 * Slowed + Reverb 降速至 0.86x 时，12s 原歌片段对应 12 / 0.86 ≈ 13.95s 成片，确保歌词与节拍毫秒级同步。
 */
export const resolveExportedClipDurationSec = (
  trimStartSec: number,
  trimEndSec: number,
  preset: MusicAudioFxPreset,
  playbackRate?: number
): number => {
  const sourceSpan = Math.max(0.5, trimEndSec - trimStartSec);
  const rate = resolveEffectivePlaybackRate(preset, playbackRate);
  return sourceSpan / rate;
};

/**
 * 将部分声场字段（含旧版 enable8D 布尔标记）规整为完整的 `AudioFxState`
 */
export const resolveAudioFxState = (input?: {
  preset?: MusicAudioFxPreset;
  enable8D?: boolean;
  intensity?: number;
  playbackRate?: number;
  panSpeedHz?: number;
  reverbMix?: number;
}): AudioFxState => {
  const preset: MusicAudioFxPreset = input?.preset ?? (input?.enable8D ? '8d-orbit' : 'off');
  const rawIntensity =
    typeof input?.intensity === 'number' && Number.isFinite(input.intensity)
      ? input.intensity
      : preset === 'off'
        ? 0
        : DEFAULT_AUDIO_FX_INTENSITY;
  const intensity = Math.min(1, Math.max(0, rawIntensity));
  const panSpeedHz =
    typeof input?.panSpeedHz === 'number' && Number.isFinite(input.panSpeedHz) && input.panSpeedHz > 0
      ? Math.min(1, Math.max(0.05, input.panSpeedHz))
      : 0.16;
  const reverbMix =
    typeof input?.reverbMix === 'number' && Number.isFinite(input.reverbMix)
      ? Math.min(1, Math.max(0, input.reverbMix))
      : 0.28;

  return {
    preset,
    intensity,
    playbackRate: resolveEffectivePlaybackRate(preset, input?.playbackRate),
    panSpeedHz,
    reverbMix,
  };
};

/**
 * 纯函数映射：将 7 态声场预设与强度转换为无爆音、防削波的 Web Audio DSP 节点目标参数
 */
export const computeAudioFxDspParameters = (state: AudioFxState): AudioFxDspParameters => {
  const k = Math.min(1, Math.max(0, state.intensity));
  const rate = resolveEffectivePlaybackRate(state.preset, state.playbackRate);

  const base: AudioFxDspParameters = {
    impulseProfile: 'none',
    bassFilterType: 'lowshelf',
    bassFreqHz: 90,
    bassGainDb: 0,
    midFreqHz: 1200,
    midQ: 1.0,
    midGainDb: 0,
    toneFilterType: 'lowpass',
    toneFreqHz: 20_000,
    toneGainDb: 0,
    dryGain: 1,
    wetGain: 0,
    vinylNoiseGain: 0,
    spatialPanDepth: 0,
    compressorThresholdDb: -6,
    compressorRatio: 2.5,
    effectivePlaybackRate: rate,
    visualBassBoost: 1,
  };

  if (state.preset === 'off' || k <= 0.001) {
    return base;
  }

  if (state.preset === '8d-orbit') {
    const wet = Math.min(0.48, (0.14 + state.reverbMix * 0.44) * k);
    return {
      ...base,
      impulseProfile: 'hall',
      bassGainDb: 1.4 * k,
      toneFreqHz: 18_500,
      dryGain: 1 - wet * 0.32,
      wetGain: wet,
      spatialPanDepth: 0.42 + 0.46 * k,
    };
  }

  if (state.preset === 'concert-hall') {
    const wet = 0.22 + 0.42 * k;
    return {
      ...base,
      impulseProfile: 'arena',
      bassFreqHz: 105,
      bassGainDb: 2.6 * k,
      midFreqHz: 420,
      midQ: 0.9,
      midGainDb: -1.6 * k,
      toneFilterType: 'highshelf',
      toneFreqHz: 7_800,
      toneGainDb: 2.4 * k,
      dryGain: 0.9 - 0.12 * k,
      wetGain: wet,
      compressorThresholdDb: -9,
      compressorRatio: 3,
    };
  }

  if (state.preset === 'lofi-vinyl') {
    const wet = 0.08 + 0.14 * k;
    return {
      ...base,
      impulseProfile: 'room',
      bassFilterType: 'lowshelf',
      bassFreqHz: 170,
      bassGainDb: -5.5 * k,
      midFreqHz: 1_350,
      midQ: 0.85,
      midGainDb: 3.4 * k,
      toneFilterType: 'lowpass',
      toneFreqHz: Math.round(13_500 - 9_600 * k),
      dryGain: 0.96,
      wetGain: wet,
      vinylNoiseGain: 0.042 * k,
      compressorThresholdDb: -10,
      compressorRatio: 3.2,
    };
  }

  if (state.preset === 'slowed-reverb') {
    const wet = 0.24 + 0.46 * k;
    return {
      ...base,
      impulseProfile: 'dream',
      bassFreqHz: 95,
      bassGainDb: 2.8 * k,
      midFreqHz: 2_600,
      midQ: 0.8,
      midGainDb: -1.4 * k,
      toneFilterType: 'lowpass',
      toneFreqHz: Math.round(16_000 - 8_800 * k),
      dryGain: 0.88 - 0.14 * k,
      wetGain: wet,
      compressorThresholdDb: -9,
      compressorRatio: 3,
    };
  }

  if (state.preset === 'muffled-room') {
    const wet = 0.12 + 0.24 * k;
    return {
      ...base,
      impulseProfile: 'room',
      bassFreqHz: 115,
      bassGainDb: 4.8 * k,
      midFreqHz: 850,
      midQ: 1.1,
      midGainDb: -3.2 * k,
      toneFilterType: 'lowpass',
      toneFreqHz: Math.round(2_400 - 1_820 * k),
      dryGain: 0.88,
      wetGain: wet,
      compressorThresholdDb: -8,
      compressorRatio: 3,
    };
  }

  // bass-boost：82Hz 精准重低音增强 + 中低频去浑浊 + 软限幅防削波
  return {
    ...base,
    impulseProfile: 'none',
    bassFreqHz: 82,
    bassGainDb: 3.0 + 7.2 * k,
    midFreqHz: 380,
    midQ: 1.2,
    midGainDb: -1.6 * k,
    toneFilterType: 'highshelf',
    toneFreqHz: 8_800,
    toneGainDb: 1.8 * k,
    dryGain: 0.94,
    wetGain: 0,
    compressorThresholdDb: -11,
    compressorRatio: 4.5,
    visualBassBoost: 1 + 0.28 * k,
  };
};

/**
 * 线性同余确定性伪随机数生成器，保证实时预览与离线导出拥有完全一致的声学脉冲与黑胶底噪
 */
const createSeededPrng = (seed: number): (() => number) => {
  let state = seed % 2147483647;
  if (state <= 0) {
    state += 2147483646;
  }
  return () => {
    state = (state * 16807) % 2147483647;
    return (state / 2147483647) * 2 - 1;
  };
};

/**
 * 按空间轮廓生成确定性立体声脉冲响应（IR），同时服务 AudioContext 与 OfflineAudioContext
 */
export const buildSpatialImpulseBuffer = (
  ctx: BaseAudioContext,
  profile: Exclude<AudioFxImpulseProfile, 'none'>
): AudioBuffer => {
  const sampleRate = ctx.sampleRate;
  const spec =
    profile === 'arena'
      ? {
          durationSec: 2.65,
          decayPower: 2.1,
          preDelaySec: 0.028,
          dampAlpha: 0.34,
          gain: 0.56,
          seedL: 2411,
          seedR: 8821,
        }
      : profile === 'dream'
        ? {
            durationSec: 3.2,
            decayPower: 1.85,
            preDelaySec: 0.022,
            dampAlpha: 0.22,
            gain: 0.6,
            seedL: 3571,
            seedR: 9923,
          }
        : profile === 'room'
          ? {
              durationSec: 0.55,
              decayPower: 3.5,
              preDelaySec: 0.006,
              dampAlpha: 0.16,
              gain: 0.48,
              seedL: 4127,
              seedR: 6199,
            }
          : {
              durationSec: 1.35,
              decayPower: 2.75,
              preDelaySec: 0.014,
              dampAlpha: 0.48,
              gain: 0.55,
              seedL: 1337,
              seedR: 7331,
            };

  const length = Math.max(1, Math.floor(sampleRate * spec.durationSec));
  const preDelaySamples = Math.floor(sampleRate * spec.preDelaySec);
  const impulse = ctx.createBuffer(2, length, sampleRate);

  const randL = createSeededPrng(spec.seedL);
  const randR = createSeededPrng(spec.seedR);
  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);

  let lpL = 0;
  let lpR = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / length;
    const decay = Math.pow(1 - t, spec.decayPower);
    const gate = i < preDelaySamples ? (i / Math.max(1, preDelaySamples)) * 0.25 : 1;

    lpL += spec.dampAlpha * (randL() - lpL);
    lpR += spec.dampAlpha * (randR() - lpR);

    left[i] = lpL * decay * gate * spec.gain;
    right[i] = lpR * decay * gate * spec.gain;
  }

  return impulse;
};

/**
 * 生成确定性 Lo-Fi 黑胶唱片微弱暖色底噪与偶发精细尘粒噼啪循环缓冲
 */
export const buildVinylTextureBuffer = (ctx: BaseAudioContext, durationSec = 4): AudioBuffer => {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const randL = createSeededPrng(5107);
  const randR = createSeededPrng(8317);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  let warmL = 0;
  let warmR = 0;
  for (let i = 0; i < length; i += 1) {
    const rawL = randL();
    const rawR = randR();
    warmL = warmL * 0.88 + rawL * 0.12;
    warmR = warmR * 0.88 + rawR * 0.12;

    // 约每秒 4~5 次克制柔和的黑胶尘粒脉冲，不刺耳且导出完全确定性一致
    const crackleChance = randL();
    const pop = crackleChance > 0.99965 ? (crackleChance - 0.99965) * 1400 : 0;
    const crackleR = randR();
    const popR = crackleR > 0.99965 ? (crackleR - 0.99965) * 1400 : 0;

    left[i] = Math.max(-0.9, Math.min(0.9, warmL * 0.38 + pop));
    right[i] = Math.max(-0.9, Math.min(0.9, warmR * 0.38 + popR));
  }

  return buffer;
};

/**
 * 可复用的 7 态多声场 Web Audio DSP 处理链，同时运行于实时 `AudioContext` 与离线 `OfflineAudioContext`
 */
export class AudioFxProcessorChain {
  public readonly inputNode: GainNode;
  public readonly pannerNode: StereoPannerNode;
  public readonly outputNode: DynamicsCompressorNode;

  private readonly ctx: BaseAudioContext;
  private readonly bassFilter: BiquadFilterNode;
  private readonly midFilter: BiquadFilterNode;
  private readonly toneFilter: BiquadFilterNode;
  private readonly dryGain: GainNode;
  private readonly wetGain: GainNode;
  private readonly convolver: ConvolverNode;
  private readonly vinylGain: GainNode;

  private readonly impulseCache = new Map<Exclude<AudioFxImpulseProfile, 'none'>, AudioBuffer>();
  private currentImpulseProfile: AudioFxImpulseProfile = 'none';
  private vinylBuffer: AudioBuffer | null = null;
  private vinylSource: AudioBufferSourceNode | null = null;

  /**
   * 在指定音频上下文上搭建完整均衡、空间混响、8D 声像、黑胶纹理与防削波限幅拓扑
   */
  public constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.inputNode = ctx.createGain();
    this.inputNode.gain.value = 1;

    this.bassFilter = ctx.createBiquadFilter();
    this.bassFilter.type = 'lowshelf';
    this.bassFilter.frequency.value = 90;
    this.bassFilter.gain.value = 0;

    this.midFilter = ctx.createBiquadFilter();
    this.midFilter.type = 'peaking';
    this.midFilter.frequency.value = 1200;
    this.midFilter.Q.value = 1;
    this.midFilter.gain.value = 0;

    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.toneFilter.frequency.value = 20_000;
    this.toneFilter.gain.value = 0;

    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 1;

    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 0;

    this.convolver = ctx.createConvolver();
    this.convolver.buffer = this.getImpulse('hall');
    this.currentImpulseProfile = 'hall';

    this.pannerNode = ctx.createStereoPanner();
    this.pannerNode.pan.value = 0;

    this.vinylGain = ctx.createGain();
    this.vinylGain.gain.value = 0;

    this.outputNode = ctx.createDynamicsCompressor();
    this.outputNode.threshold.value = -6;
    this.outputNode.knee.value = 12;
    this.outputNode.ratio.value = 2.5;
    this.outputNode.attack.value = 0.008;
    this.outputNode.release.value = 0.16;

    // 拓扑：input -> bass -> mid -> tone -> (dry + convolver -> wet) -> panner -> compressor(output)
    this.inputNode.connect(this.bassFilter);
    this.bassFilter.connect(this.midFilter);
    this.midFilter.connect(this.toneFilter);

    this.toneFilter.connect(this.dryGain);
    this.toneFilter.connect(this.convolver);
    this.convolver.connect(this.wetGain);

    this.dryGain.connect(this.pannerNode);
    this.wetGain.connect(this.pannerNode);
    this.pannerNode.connect(this.outputNode);
    this.vinylGain.connect(this.outputNode);
  }

  /**
   * 按指定声场配置平滑更新全部 EQ、混响脉冲、黑胶纹理与软限幅参数
   *
   * @param state 规整后的声场状态
   * @param smooth 实时播放时传 true 以 35ms 时间常数平滑过渡避免爆音；离线导出传 false 立即设定
   */
  public applyState(state: AudioFxState, smooth = true): AudioFxDspParameters {
    const params = computeAudioFxDspParameters(state);
    const now = this.ctx.currentTime;

    const setParam = (param: AudioParam, value: number): void => {
      param.cancelScheduledValues(now);
      if (smooth) {
        param.setTargetAtTime(value, now, 0.035);
      } else {
        param.setValueAtTime(value, now);
      }
    };

    if (params.impulseProfile !== 'none' && params.impulseProfile !== this.currentImpulseProfile) {
      this.convolver.buffer = this.getImpulse(params.impulseProfile);
      this.currentImpulseProfile = params.impulseProfile;
    }

    this.bassFilter.type = params.bassFilterType;
    setParam(this.bassFilter.frequency, params.bassFreqHz);
    setParam(this.bassFilter.gain, params.bassGainDb);

    setParam(this.midFilter.frequency, params.midFreqHz);
    setParam(this.midFilter.Q, params.midQ);
    setParam(this.midFilter.gain, params.midGainDb);

    this.toneFilter.type = params.toneFilterType;
    setParam(this.toneFilter.frequency, params.toneFreqHz);
    setParam(this.toneFilter.gain, params.toneGainDb);

    setParam(this.dryGain.gain, params.dryGain);
    setParam(this.wetGain.gain, params.wetGain);
    setParam(this.vinylGain.gain, params.vinylNoiseGain);
    setParam(this.outputNode.threshold, params.compressorThresholdDb);
    setParam(this.outputNode.ratio, params.compressorRatio);

    if (params.spatialPanDepth <= 0.001) {
      setParam(this.pannerNode.pan, 0);
    }

    return params;
  }

  /**
   * 启动循环黑胶纹理发生器（仅在播放中且需要 Lo-Fi 黑胶纹理时触发，暂停时可停机零能耗）
   */
  public ensureVinylNoiseRunning(startAt = 0): void {
    if (this.vinylSource) {
      return;
    }
    if (!this.vinylBuffer) {
      this.vinylBuffer = buildVinylTextureBuffer(this.ctx, 4);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.vinylBuffer;
    noise.loop = true;
    noise.connect(this.vinylGain);
    noise.start(startAt);
    this.vinylSource = noise;
  }

  /**
   * 停止黑胶纹理发生器
   */
  public stopVinylNoise(): void {
    if (!this.vinylSource) {
      return;
    }
    try {
      this.vinylSource.stop();
    } catch {
      // 忽略已停止异常。
    }
    try {
      this.vinylSource.disconnect();
    } catch {
      // 忽略断开异常。
    }
    this.vinylSource = null;
  }

  /**
   * 释放全部音频节点与脉冲缓存
   */
  public dispose(): void {
    this.stopVinylNoise();
    this.impulseCache.clear();
    this.vinylBuffer = null;
  }

  private getImpulse(profile: Exclude<AudioFxImpulseProfile, 'none'>): AudioBuffer {
    const cached = this.impulseCache.get(profile);
    if (cached) {
      return cached;
    }
    const created = buildSpatialImpulseBuffer(this.ctx, profile);
    this.impulseCache.set(profile, created);
    return created;
  }
}
