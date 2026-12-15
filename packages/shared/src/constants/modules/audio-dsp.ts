import type {
  AudioDspAmbienceKind,
  AudioDspEqFilterType,
  AudioDspModulationTarget,
  AudioDspSpatialAlgorithm,
  AudioDspSpatialMode,
  AudioDspSpec,
} from '../../types/modules/audio-dsp';
import type { MusicAudioFxPreset } from '../../types/modules/music-visual';

/**
 * 当前开放声学 DSP 协议版本常量。
 */
export const AUDIO_DSP_SPEC_VERSION = 1 as const;

/**
 * 开放声学 DSP 物理范围与容量硬边界。
 */
export const AUDIO_DSP_LIMITS = {
  maxEqBands: 8,
  maxModulations: 2,
  maxAmbienceLayers: 3,
  minPlaybackRate: 0.6,
  maxPlaybackRate: 1.5,
  minFreqHz: 20,
  maxFreqHz: 20_000,
  minEqGainDb: -24,
  maxEqGainDb: 15,
  minEqQ: 0.2,
  maxEqQ: 12,
  minSpatialPeriodSec: 1.25,
  maxSpatialPeriodSec: 60,
  minReverbDecaySec: 0.2,
  maxReverbDecaySec: 8,
  maxReverbPreDelayMs: 120,
  maxReverbWetMix: 0.85,
  minDelayTimeSec: 0.02,
  maxDelayTimeSec: 1.5,
  maxDelayFeedback: 0.78,
  maxDelayWetMix: 0.65,
  minOutputGainDb: -12,
  maxOutputGainDb: 9,
  minAmbienceLevelDb: -48,
  maxAmbienceLevelDb: -10,
} as const;

/**
 * 支持的参数均衡器滤波类型列表。
 */
export const AUDIO_DSP_EQ_FILTER_TYPES: readonly AudioDspEqFilterType[] = [
  'lowshelf',
  'highshelf',
  'peaking',
  'lowpass',
  'highpass',
  'bandpass',
  'notch',
];

/**
 * 支持的空间轨迹模式列表。
 */
export const AUDIO_DSP_SPATIAL_MODES: readonly AudioDspSpatialMode[] = [
  'off',
  'static',
  'orbit',
  'pendulum',
  'figure8',
];

/**
 * 支持的空间声像渲染算法列表。
 */
export const AUDIO_DSP_SPATIAL_ALGORITHMS: readonly AudioDspSpatialAlgorithm[] = [
  'stereo-pan',
  'hrtf-mono',
  'hrtf-dual',
  'parallel-blend',
];

/**
 * 支持的时间调制目标列表。
 */
export const AUDIO_DSP_MODULATION_TARGETS: readonly AudioDspModulationTarget[] = [
  'eq.freq',
  'color.stereoWidth',
  'reverb.wetMix',
];

/**
 * 支持的程序化氛围声源类型列表。
 */
export const AUDIO_DSP_AMBIENCE_KINDS: readonly AudioDspAmbienceKind[] = [
  'vinyl-crackle',
  'rain-window',
  'tape-hiss',
  'ocean-air',
  'warm-room',
];

/**
 * 恒等原声默认 DSP 配置（零滤波、零空间化、零混响、零延迟、零染色、1.0x 原速）。
 */
export const createNeutralAudioDsp = (): AudioDspSpec => ({
  version: AUDIO_DSP_SPEC_VERSION,
  recipe: 'off',
  intensity: 0,
  customized: false,
  time: {
    playbackRate: 1,
  },
  eq: [],
  spatial: {
    mode: 'off',
    algorithm: 'hrtf-dual',
    periodSec: 7.4,
    phaseRad: 0,
    azimuthDeg: 0,
    elevationDeg: 0,
    radiusX: 1.4,
    radiusZ: 1.25,
    spreadDeg: 36,
    depth: 0,
    dryBlend: 0,
    subAnchorHz: 120,
    rolloff: 0.35,
  },
  reverb: {
    enabled: false,
    wetMix: 0,
    dryGain: 1,
    decaySec: 1.4,
    preDelayMs: 18,
    roomSize: 0.55,
    earlyLevel: 0.45,
    damping: 0.45,
    lowCutHz: 180,
    seed: 1337,
  },
  delay: {
    enabled: false,
    mode: 'ping-pong',
    timeSec: 0.32,
    feedback: 0.25,
    filterHz: 3_600,
    wetMix: 0,
  },
  color: {
    stereoWidth: 1,
    saturation: 0,
    outputGainDb: 0,
    autoMakeup: false,
  },
  dynamics: {
    enabled: false,
    thresholdDb: -14,
    ratio: 2.5,
    attackMs: 10,
    releaseMs: 140,
  },
  modulation: [],
  ambience: [],
});

const clamp01 = (v: number): number => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * 将既有 7 个声场预设展开为透明、可继续局部编辑的纯数据 `AudioDspSpec` 起始配方。
 *
 * 预设不再是硬编码 `if/else` 牢笼，而是向开放 DSP 引擎填入初始模块参数的快捷起步配方。
 */
export const createAudioDspForRecipe = (
  preset: MusicAudioFxPreset,
  intensityInput?: number,
  playbackRateInput?: number
): AudioDspSpec => {
  const base = createNeutralAudioDsp();
  const k = clamp01(intensityInput ?? (preset === 'off' ? 0 : 0.72));
  const rate =
    typeof playbackRateInput === 'number' && Number.isFinite(playbackRateInput)
      ? round2(
          Math.min(AUDIO_DSP_LIMITS.maxPlaybackRate, Math.max(AUDIO_DSP_LIMITS.minPlaybackRate, playbackRateInput))
        )
      : preset === 'slowed-reverb'
        ? 0.86
        : 1;

  if (preset === 'off' || (k <= 0.001 && Math.abs(rate - 1) <= 1e-4)) {
    return base;
  }

  if (preset === '8d-orbit') {
    const wet = round2(Math.min(0.36, 0.16 + 0.18 * k));
    return {
      ...base,
      recipe: '8d-orbit',
      intensity: k,
      time: { playbackRate: rate },
      eq: [
        { id: 'recipe-sub', type: 'lowshelf', freqHz: 95, gainDb: round2(1.0 * k), q: 0.7, enabled: true },
        { id: 'recipe-air', type: 'highshelf', freqHz: 10_000, gainDb: round2(1.2 * k), q: 0.7, enabled: true },
      ],
      spatial: {
        ...base.spatial,
        mode: 'orbit',
        algorithm: 'hrtf-dual',
        periodSec: 7.4,
        radiusX: round2(1.05 + 0.55 * k),
        radiusZ: round2(0.95 + 0.45 * k),
        spreadDeg: 36,
        depth: round2(0.45 + 0.5 * k),
        dryBlend: 0.12,
        subAnchorHz: 120,
        rolloff: 0.35,
      },
      reverb: {
        enabled: true,
        wetMix: wet,
        dryGain: round2(1 - wet * 0.18),
        decaySec: 1.35,
        preDelayMs: 20,
        roomSize: 0.62,
        earlyLevel: 0.58,
        damping: 0.42,
        lowCutHz: 180,
        seed: 1337,
      },
      color: {
        ...base.color,
        autoMakeup: true,
      },
    };
  }

  if (preset === 'concert-hall') {
    const wet = round2(0.2 + 0.34 * k);
    return {
      ...base,
      recipe: 'concert-hall',
      intensity: k,
      time: { playbackRate: rate },
      eq: [
        { id: 'recipe-bass', type: 'lowshelf', freqHz: 105, gainDb: round2(2.0 * k), q: 0.7, enabled: true },
        { id: 'recipe-mud', type: 'peaking', freqHz: 380, gainDb: round2(-1.8 * k), q: 1.0, enabled: true },
        { id: 'recipe-air', type: 'highshelf', freqHz: 8_500, gainDb: round2(2.0 * k), q: 0.7, enabled: true },
      ],
      reverb: {
        enabled: true,
        wetMix: wet,
        dryGain: round2(0.94 - 0.12 * k),
        decaySec: 2.55,
        preDelayMs: 32,
        roomSize: 0.85,
        earlyLevel: 0.65,
        damping: 0.36,
        lowCutHz: 180,
        seed: 2411,
      },
      color: {
        ...base.color,
        stereoWidth: round2(1 + 0.18 * k),
        autoMakeup: true,
      },
    };
  }

  if (preset === 'lofi-vinyl') {
    const wet = round2(0.08 + 0.14 * k);
    return {
      ...base,
      recipe: 'lofi-vinyl',
      intensity: k,
      time: { playbackRate: rate },
      eq: [
        { id: 'recipe-lowcut', type: 'lowshelf', freqHz: 170, gainDb: round2(-4.8 * k), q: 0.7, enabled: true },
        { id: 'recipe-mid', type: 'peaking', freqHz: 1_250, gainDb: round2(2.4 * k), q: 0.85, enabled: true },
        {
          id: 'recipe-tone',
          type: 'lowpass',
          freqHz: Math.round(13_500 - 8_800 * k),
          gainDb: 0,
          q: 0.707,
          enabled: true,
        },
      ],
      reverb: {
        enabled: true,
        wetMix: wet,
        dryGain: 0.96,
        decaySec: 0.6,
        preDelayMs: 8,
        roomSize: 0.28,
        earlyLevel: 0.5,
        damping: 0.68,
        lowCutHz: 220,
        seed: 4127,
      },
      color: {
        stereoWidth: round2(1 - 0.18 * k),
        saturation: round2(0.26 * k),
        outputGainDb: 0,
        autoMakeup: true,
      },
      ambience: [
        {
          id: 'recipe-vinyl',
          kind: 'vinyl-crackle',
          levelDb: round2(-32 + 6 * k),
          lowCutHz: 120,
          highCutHz: 9_500,
          stereoWidth: 0.65,
          seed: 5107,
          enabled: true,
        },
      ],
    };
  }

  if (preset === 'slowed-reverb') {
    const wet = round2(0.22 + 0.38 * k);
    return {
      ...base,
      recipe: 'slowed-reverb',
      intensity: k,
      time: { playbackRate: rate },
      eq: [
        { id: 'recipe-bass', type: 'lowshelf', freqHz: 95, gainDb: round2(2.2 * k), q: 0.7, enabled: true },
        { id: 'recipe-presence', type: 'peaking', freqHz: 2_600, gainDb: round2(-1.4 * k), q: 0.85, enabled: true },
        {
          id: 'recipe-tone',
          type: 'lowpass',
          freqHz: Math.round(16_500 - 8_200 * k),
          gainDb: 0,
          q: 0.707,
          enabled: true,
        },
      ],
      reverb: {
        enabled: true,
        wetMix: wet,
        dryGain: round2(0.9 - 0.14 * k),
        decaySec: 3.3,
        preDelayMs: 26,
        roomSize: 0.92,
        earlyLevel: 0.45,
        damping: 0.52,
        lowCutHz: 190,
        seed: 3571,
      },
      color: {
        ...base.color,
        stereoWidth: round2(1 + 0.15 * k),
        autoMakeup: true,
      },
    };
  }

  if (preset === 'muffled-room') {
    const wet = round2(0.12 + 0.2 * k);
    return {
      ...base,
      recipe: 'muffled-room',
      intensity: k,
      time: { playbackRate: rate },
      eq: [
        { id: 'recipe-wall-bass', type: 'lowshelf', freqHz: 110, gainDb: round2(3.6 * k), q: 0.7, enabled: true },
        { id: 'recipe-wall-mid', type: 'peaking', freqHz: 850, gainDb: round2(-3.0 * k), q: 1.1, enabled: true },
        {
          id: 'recipe-wall-lpf',
          type: 'lowpass',
          freqHz: Math.round(2_400 - 1_750 * k),
          gainDb: 0,
          q: 0.75,
          enabled: true,
        },
      ],
      reverb: {
        enabled: true,
        wetMix: wet,
        dryGain: 0.9,
        decaySec: 0.68,
        preDelayMs: 10,
        roomSize: 0.35,
        earlyLevel: 0.6,
        damping: 0.78,
        lowCutHz: 160,
        seed: 4127,
      },
      color: {
        ...base.color,
        stereoWidth: round2(1 - 0.35 * k),
        autoMakeup: true,
      },
    };
  }

  // bass-boost
  return {
    ...base,
    recipe: 'bass-boost',
    intensity: k,
    time: { playbackRate: rate },
    eq: [
      { id: 'recipe-sub', type: 'lowshelf', freqHz: 78, gainDb: round2(2.6 + 4.8 * k), q: 0.75, enabled: true },
      { id: 'recipe-mud', type: 'peaking', freqHz: 300, gainDb: round2(-2.2 * k), q: 1.2, enabled: true },
      { id: 'recipe-air', type: 'highshelf', freqHz: 9_000, gainDb: round2(1.4 * k), q: 0.7, enabled: true },
    ],
    color: {
      ...base.color,
      autoMakeup: true,
    },
  };
};
