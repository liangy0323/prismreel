import {
  AUDIO_DSP_LIMITS,
  DEFAULT_AUDIO_FX_INTENSITY,
  DEFAULT_SLOWED_PLAYBACK_RATE,
  createAudioDspForRecipe,
  createNeutralAudioDsp,
  isIdentityAudioDsp,
  resolveAudioTiming,
} from '@prismreel/shared';
import type { AudioDspAmbienceItem, AudioDspSpec, MusicAudioFxPreset } from '@prismreel/shared';

import type { ActiveAmbienceHandle, AudioFxDspParameters, AudioFxImpulseProfile, AudioFxState } from '@/types';

import {
  buildAnalogSaturationCurve,
  buildParametricImpulseBuffer,
  buildProceduralAmbienceBuffer,
  buildSafetyCeilingCurve,
} from './procedural-audio-buffers';
import { evaluateLfoValue, evaluateSpatialTrajectory } from './spatial-trajectory';

const dbToLinear = (db: number): number => Math.pow(10, db / 20);

const clampNyquist = (freqHz: number, sampleRate: number): number =>
  Math.max(20, Math.min(freqHz, Math.max(1000, sampleRate * 0.45)));

/**
 * 根据声场预设与用户输入计算受限后的有效播放倍速（A2 起解除单预设锁死，支持 0.60x~1.50x 自由倍速）。
 */
export const resolveEffectivePlaybackRate = (preset: MusicAudioFxPreset, playbackRate?: number): number => {
  if (typeof playbackRate === 'number' && Number.isFinite(playbackRate)) {
    const clamped = Math.min(
      AUDIO_DSP_LIMITS.maxPlaybackRate,
      Math.max(AUDIO_DSP_LIMITS.minPlaybackRate, playbackRate)
    );
    return Math.round(clamped * 100) / 100;
  }
  if (preset === 'slowed-reverb') {
    return DEFAULT_SLOWED_PLAYBACK_RATE;
  }
  return 1;
};

/**
 * 根据裁剪区间与有效播放倍速计算实际播放与 MP4 导出的成片墙钟时长（秒）。
 */
export const resolveExportedClipDurationSec = (
  trimStartSec: number,
  trimEndSec: number,
  preset: MusicAudioFxPreset,
  playbackRate?: number
): number => {
  const rate = resolveEffectivePlaybackRate(preset, playbackRate);
  return resolveAudioTiming(trimStartSec, trimEndSec, rate).outputDurationSec;
};

/**
 * 将部分声场字段（含旧版 enable8D 布尔标记与 A2 开放 `audioDsp`）规整为兼容 `AudioFxState`。
 */
export const resolveAudioFxState = (input?: {
  audioDsp?: AudioDspSpec;
  preset?: MusicAudioFxPreset;
  enable8D?: boolean;
  intensity?: number;
  playbackRate?: number;
  panSpeedHz?: number;
  reverbMix?: number;
}): AudioFxState => {
  if (input?.audioDsp) {
    const spec = input.audioDsp;
    const preset: MusicAudioFxPreset = spec.recipe === 'custom' ? (input.preset ?? 'off') : spec.recipe;
    return {
      preset,
      intensity: spec.intensity,
      playbackRate: spec.time.playbackRate,
      panSpeedHz: 1 / Math.max(1.25, spec.spatial.periodSec),
      reverbMix: spec.reverb.enabled ? spec.reverb.wetMix : 0,
      audioDsp: spec,
    };
  }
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
      ? Math.min(1, Math.max(0.02, input.panSpeedHz))
      : 1 / 7.4;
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
 * 将兼容 `AudioFxState` 解析为底层唯一真相源 `AudioDspSpec`。
 */
export const audioFxStateToDspSpec = (state: AudioFxState): AudioDspSpec => {
  if (state.audioDsp) return state.audioDsp;
  const spec = createAudioDspForRecipe(state.preset, state.intensity, state.playbackRate);
  if (state.preset === '8d-orbit' && state.panSpeedHz > 0) {
    spec.spatial.periodSec = Math.min(
      AUDIO_DSP_LIMITS.maxSpatialPeriodSec,
      Math.max(AUDIO_DSP_LIMITS.minSpatialPeriodSec, Math.round((1 / state.panSpeedHz) * 100) / 100)
    );
  }
  return spec;
};

/**
 * 纯函数映射：将当前声场状态投影为兼容摘要参数快照（保留对外接口供测试与视觉联动读取）。
 */
export const computeAudioFxDspParameters = (state: AudioFxState): AudioFxDspParameters => {
  const spec = audioFxStateToDspSpec(state);
  const bypass = isIdentityAudioDsp({ spec });
  const lowBand = spec.eq.find((b) => b.enabled !== false && b.type === 'lowshelf');
  const midBand = spec.eq.find((b) => b.enabled !== false && b.type === 'peaking');
  const toneBand = spec.eq.find((b) => b.enabled !== false && (b.type === 'lowpass' || b.type === 'highshelf'));
  const vinylAmb = spec.ambience.find((a) => a.enabled !== false && a.kind === 'vinyl-crackle');
  const spatialDepth = spec.spatial.mode === 'off' ? 0 : spec.spatial.depth;
  const visualBassBoost = lowBand && lowBand.gainDb > 2 ? 1 + Math.min(0.35, (lowBand.gainDb - 2) * 0.04) : 1;

  return {
    bypass,
    preHeadroomGain: bypass ? 1 : 0.84,
    reverbLowCutHz: spec.reverb.lowCutHz,
    impulseProfile: !spec.reverb.enabled
      ? 'none'
      : spec.reverb.decaySec > 2.8
        ? 'dream'
        : spec.reverb.decaySec > 1.8
          ? 'arena'
          : spec.reverb.decaySec < 0.8
            ? 'room'
            : 'hall',
    bassFilterType: lowBand?.type ?? 'lowshelf',
    bassFreqHz: lowBand?.freqHz ?? 90,
    bassGainDb: lowBand?.gainDb ?? 0,
    midFreqHz: midBand?.freqHz ?? 1200,
    midQ: midBand?.q ?? 1,
    midGainDb: midBand?.gainDb ?? 0,
    toneFilterType: toneBand?.type ?? 'lowpass',
    toneFreqHz: toneBand?.freqHz ?? 20_000,
    toneGainDb: toneBand?.gainDb ?? 0,
    dryGain: spec.reverb.enabled ? spec.reverb.dryGain : 1,
    wetGain: spec.reverb.enabled ? spec.reverb.wetMix : 0,
    vinylNoiseGain: vinylAmb ? dbToLinear(vinylAmb.levelDb) : 0,
    spatialPanDepth: spatialDepth,
    compressorThresholdDb: -1.5,
    compressorRatio: 16,
    effectivePlaybackRate: spec.time.playbackRate,
    visualBassBoost,
  };
};

/**
 * 兼容旧引用：按轮廓生成参数化确定性脉冲响应。
 */
export const buildSpatialImpulseBuffer = (
  ctx: BaseAudioContext,
  profile: Exclude<AudioFxImpulseProfile, 'none'>
): AudioBuffer => {
  const recipe =
    profile === 'arena'
      ? createAudioDspForRecipe('concert-hall', 0.8)
      : profile === 'dream'
        ? createAudioDspForRecipe('slowed-reverb', 0.8)
        : profile === 'room'
          ? createAudioDspForRecipe('lofi-vinyl', 0.8)
          : createAudioDspForRecipe('8d-orbit', 0.8);
  return buildParametricImpulseBuffer(ctx, recipe.reverb);
};

/**
 * 兼容旧引用：生成确定性黑胶微噪循环缓冲。
 */
export const buildVinylTextureBuffer = (ctx: BaseAudioContext, durationSec = 4): AudioBuffer =>
  buildProceduralAmbienceBuffer(
    ctx,
    {
      id: 'vinyl-compat',
      kind: 'vinyl-crackle',
      levelDb: -26,
      lowCutHz: 120,
      highCutHz: 9_500,
      stereoWidth: 0.65,
      seed: 5107,
      enabled: true,
    },
    durationSec
  );

const configureHrtfPanner = (panner: PannerNode, rolloff: number): void => {
  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';
  panner.refDistance = 1;
  panner.maxDistance = 10;
  panner.rolloffFactor = rolloff;
  panner.coneInnerAngle = 360;
  panner.coneOuterAngle = 360;
  panner.coneOuterGain = 1;
};

const SAFETY_CEILING_CURVE = buildSafetyCeilingCurve(0.83, 0.891);

const estimateHeadroomAndMakeup = (spec: AudioDspSpec): { preHeadroom: number; makeupLinear: number } => {
  let maxPositiveEqDb = 0;
  for (const band of spec.eq) {
    if (band.enabled !== false && band.gainDb > 0) {
      maxPositiveEqDb += band.gainDb;
    }
  }
  const reverbExtraDb = spec.reverb.enabled ? spec.reverb.wetMix * 3.0 : 0;
  const delayExtraDb = spec.delay.enabled ? spec.delay.wetMix * 2.0 : 0;
  const headroomDb = -Math.min(7.5, 1.0 + maxPositiveEqDb * 0.4 + reverbExtraDb + delayExtraDb);
  const preHeadroom = dbToLinear(headroomDb);

  let makeupDb = spec.color.outputGainDb;
  if (spec.color.autoMakeup) {
    // 对前置动态余量做克制线性还原；HRTF 支路自身已单独标定单位响度，避免额外叠高导致静段变响。
    let autoDb = -headroomDb * 0.55;
    if (spec.spatial.mode !== 'off' && spec.spatial.algorithm === 'stereo-pan') {
      autoDb += 1.2;
    }
    makeupDb += Math.min(4.5, autoDb);
  }
  return { preHeadroom, makeupLinear: dbToLinear(Math.max(-12, Math.min(10, makeupDb))) };
};

/**
 * 统一开放式可组合 Web Audio DSP 处理链，实时 `AudioContext` 与离线 `OfflineAudioContext` 100% 同构执行。
 *
 * 拓扑：
 * - 恒等原声态：`inputNode -> bypassGain(1) -> outputNode`（物理断开处理支路，逐样本 0 残差）；
 * - 开放处理态：`inputNode -> preHeadroom -> EQ(0~8段) -> [干声/四路空间化 + 并行物理混响 + 并行立体声/乒乓延迟 + 环境声层] -> M/S 宽度 -> 可选饱和 -> 可选创作压缩 -> 输出增益/补偿 -> 安全限幅 -> outputNode`。
 */
export class AudioFxProcessorChain {
  public readonly inputNode: GainNode;
  public readonly pannerNode: StereoPannerNode;
  public readonly outputNode: GainNode;

  private readonly ctx: BaseAudioContext;
  private readonly bypassGain: GainNode;
  private readonly fxInputGain: GainNode;
  private readonly preHeadroomGain: GainNode;
  private readonly eqFilters: BiquadFilterNode[];
  private readonly postEqNode: GainNode;

  // 干声与四路空间化支路
  private readonly dryDirectGain: GainNode;
  private readonly stereoPanGain: GainNode;
  private readonly subLowpass: BiquadFilterNode;
  private readonly subAnchorGain: GainNode;
  private readonly orbitHighpass: BiquadFilterNode;
  private readonly hrtfMonoPanner: PannerNode;
  private readonly hrtfMonoGain: GainNode;
  private readonly hrtfDualSplitter: ChannelSplitterNode;
  private readonly hrtfDualLeftPanner: PannerNode;
  private readonly hrtfDualRightPanner: PannerNode;
  private readonly hrtfDualGain: GainNode;

  // 并行物理混响支路（绝不进入单耳声像）
  private readonly reverbHighpass: BiquadFilterNode;
  private readonly convolver: ConvolverNode;
  private readonly reverbWetGain: GainNode;

  // 并行立体声 / 乒乓延迟支路
  private readonly delaySendGain: GainNode;
  private readonly delaySplitter: ChannelSplitterNode;
  private readonly delayNodeL: DelayNode;
  private readonly delayNodeR: DelayNode;
  private readonly delayFilterL: BiquadFilterNode;
  private readonly delayFilterR: BiquadFilterNode;
  private readonly delaySelfFbL: GainNode;
  private readonly delaySelfFbR: GainNode;
  private readonly delayCrossFbL2R: GainNode;
  private readonly delayCrossFbR2L: GainNode;
  private readonly delayMerger: ChannelMergerNode;
  private readonly delayWetGain: GainNode;

  // 汇流 -> M/S 宽度 -> 饱和 -> 可选创作压缩 -> 输出增益 -> 安全限幅
  private readonly mixBus: GainNode;
  private readonly msSplitter: ChannelSplitterNode;
  private readonly msLtoL: GainNode;
  private readonly msRtoL: GainNode;
  private readonly msLtoR: GainNode;
  private readonly msRtoR: GainNode;
  private readonly msMerger: ChannelMergerNode;
  private readonly saturationBypassGain: GainNode;
  private readonly saturationWetGain: GainNode;
  private readonly saturationNode: WaveShaperNode;
  private readonly colorOutBus: GainNode;
  private readonly creativeCompBypassGain: GainNode;
  private readonly creativeCompWetGain: GainNode;
  private readonly creativeCompressor: DynamicsCompressorNode;
  private readonly outputGainNode: GainNode;
  private readonly fxOutputGain: GainNode;
  private readonly safetyPreScale: GainNode;
  private readonly safetyLimiter: WaveShaperNode;

  private readonly impulseCache = new Map<string, AudioBuffer>();
  private readonly ambienceBufferCache = new Map<string, AudioBuffer>();
  private activeAmbience: ActiveAmbienceHandle[] = [];
  private activeSpec: AudioDspSpec = createNeutralAudioDsp();
  private eqIndexById = new Map<string, number>();
  private currentImpulseKey = '';
  private fxConnected = false;
  private isBypassActive = true;
  private bypassCleanupTimer: ReturnType<typeof setTimeout> | undefined;
  private switchToken = 0;

  public constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;

    // 固定 Listener 朝向 -z、头顶 +y
    if (ctx.listener.positionX) {
      ctx.listener.positionX.value = 0;
      ctx.listener.positionY.value = 0;
      ctx.listener.positionZ.value = 0;
      ctx.listener.forwardX.value = 0;
      ctx.listener.forwardY.value = 0;
      ctx.listener.forwardZ.value = -1;
      ctx.listener.upX.value = 0;
      ctx.listener.upY.value = 1;
      ctx.listener.upZ.value = 0;
    } else {
      ctx.listener.setPosition(0, 0, 0);
      ctx.listener.setOrientation(0, 0, -1, 0, 1, 0);
    }

    this.inputNode = ctx.createGain();
    this.outputNode = ctx.createGain();
    this.bypassGain = ctx.createGain();
    this.fxInputGain = ctx.createGain();
    this.fxInputGain.gain.value = 0;
    this.preHeadroomGain = ctx.createGain();

    // 8 段固定可复用参数均衡器槽位（未用槽位设 0dB peaking 透明透传）
    this.eqFilters = Array.from({ length: AUDIO_DSP_LIMITS.maxEqBands }, () => {
      const f = ctx.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = 1000;
      f.Q.value = 1;
      f.gain.value = 0;
      return f;
    });
    this.postEqNode = ctx.createGain();

    // 干声与四路空间化节点
    this.dryDirectGain = ctx.createGain();
    this.dryDirectGain.gain.value = 1;

    this.pannerNode = ctx.createStereoPanner();
    this.stereoPanGain = ctx.createGain();
    this.stereoPanGain.gain.value = 0;

    this.subLowpass = ctx.createBiquadFilter();
    this.subLowpass.type = 'lowpass';
    this.subLowpass.frequency.value = 120;
    this.subLowpass.Q.value = 0.707;
    this.subAnchorGain = ctx.createGain();
    this.subAnchorGain.gain.value = 0;

    this.orbitHighpass = ctx.createBiquadFilter();
    this.orbitHighpass.type = 'highpass';
    this.orbitHighpass.frequency.value = 120;
    this.orbitHighpass.Q.value = 0.707;

    this.hrtfMonoPanner = ctx.createPanner();
    configureHrtfPanner(this.hrtfMonoPanner, 0.35);
    this.hrtfMonoGain = ctx.createGain();
    this.hrtfMonoGain.gain.value = 0;

    this.hrtfDualSplitter = ctx.createChannelSplitter(2);
    this.hrtfDualLeftPanner = ctx.createPanner();
    this.hrtfDualRightPanner = ctx.createPanner();
    configureHrtfPanner(this.hrtfDualLeftPanner, 0.35);
    configureHrtfPanner(this.hrtfDualRightPanner, 0.35);
    this.hrtfDualGain = ctx.createGain();
    this.hrtfDualGain.gain.value = 0;

    // 并行物理混响（normalize = false，能量已由生成器精准标定）
    this.reverbHighpass = ctx.createBiquadFilter();
    this.reverbHighpass.type = 'highpass';
    this.reverbHighpass.frequency.value = 180;
    this.reverbHighpass.Q.value = 0.707;
    this.convolver = ctx.createConvolver();
    this.convolver.normalize = false;
    this.reverbWetGain = ctx.createGain();
    this.reverbWetGain.gain.value = 0;

    // 并行立体声 / 乒乓延迟
    this.delaySendGain = ctx.createGain();
    this.delaySendGain.gain.value = 0;
    this.delaySplitter = ctx.createChannelSplitter(2);
    this.delayNodeL = ctx.createDelay(AUDIO_DSP_LIMITS.maxDelayTimeSec + 0.1);
    this.delayNodeR = ctx.createDelay(AUDIO_DSP_LIMITS.maxDelayTimeSec + 0.1);
    this.delayFilterL = ctx.createBiquadFilter();
    this.delayFilterR = ctx.createBiquadFilter();
    this.delayFilterL.type = 'lowpass';
    this.delayFilterR.type = 'lowpass';
    this.delayFilterL.frequency.value = 3600;
    this.delayFilterR.frequency.value = 3600;
    this.delaySelfFbL = ctx.createGain();
    this.delaySelfFbR = ctx.createGain();
    this.delayCrossFbL2R = ctx.createGain();
    this.delayCrossFbR2L = ctx.createGain();
    this.delaySelfFbL.gain.value = 0;
    this.delaySelfFbR.gain.value = 0;
    this.delayCrossFbL2R.gain.value = 0;
    this.delayCrossFbR2L.gain.value = 0;
    this.delayMerger = ctx.createChannelMerger(2);
    this.delayWetGain = ctx.createGain();
    this.delayWetGain.gain.value = 0;

    // 汇流与 M/S 宽度矩阵
    this.mixBus = ctx.createGain();
    this.msSplitter = ctx.createChannelSplitter(2);
    this.msLtoL = ctx.createGain();
    this.msRtoL = ctx.createGain();
    this.msLtoR = ctx.createGain();
    this.msRtoR = ctx.createGain();
    this.msLtoL.gain.value = 1;
    this.msRtoL.gain.value = 0;
    this.msLtoR.gain.value = 0;
    this.msRtoR.gain.value = 1;
    this.msMerger = ctx.createChannelMerger(2);

    // 可选模拟饱和
    this.saturationBypassGain = ctx.createGain();
    this.saturationWetGain = ctx.createGain();
    this.saturationWetGain.gain.value = 0;
    this.saturationNode = ctx.createWaveShaper();
    this.saturationNode.oversample = '2x';
    this.colorOutBus = ctx.createGain();

    // 可选创作压缩
    this.creativeCompBypassGain = ctx.createGain();
    this.creativeCompWetGain = ctx.createGain();
    this.creativeCompWetGain.gain.value = 0;
    this.creativeCompressor = ctx.createDynamicsCompressor();
    this.creativeCompressor.threshold.value = -14;
    this.creativeCompressor.knee.value = 6;
    this.creativeCompressor.ratio.value = 2.5;
    this.creativeCompressor.attack.value = 0.01;
    this.creativeCompressor.release.value = 0.14;

    this.outputGainNode = ctx.createGain();
    this.fxOutputGain = ctx.createGain();
    this.fxOutputGain.gain.value = 0;

    // 链尾透明安全峰值保护（4x 过采样软天花板 -1.0 dBTP，低于 -1.6 dBFS 严格 1:1 透传，零隐藏补偿与抽吸）
    this.safetyPreScale = ctx.createGain();
    this.safetyPreScale.gain.value = 0.5;
    this.safetyLimiter = ctx.createWaveShaper();
    this.safetyLimiter.curve = SAFETY_CEILING_CURVE;
    this.safetyLimiter.oversample = '4x';

    // 1. 恒等原声真旁路
    this.inputNode.connect(this.bypassGain);
    this.bypassGain.connect(this.outputNode);

    // 2. EQ 串联链
    this.fxInputGain.connect(this.preHeadroomGain);
    let cursor: AudioNode = this.preHeadroomGain;
    for (const eq of this.eqFilters) {
      cursor.connect(eq);
      cursor = eq;
    }
    cursor.connect(this.postEqNode);

    // 3. 干声与四路空间化支路
    this.postEqNode.connect(this.dryDirectGain);
    this.dryDirectGain.connect(this.mixBus);

    this.postEqNode.connect(this.pannerNode);
    this.pannerNode.connect(this.stereoPanGain);
    this.stereoPanGain.connect(this.mixBus);

    this.postEqNode.connect(this.subLowpass);
    this.subLowpass.connect(this.subAnchorGain);
    this.subAnchorGain.connect(this.mixBus);

    this.postEqNode.connect(this.orbitHighpass);
    this.orbitHighpass.connect(this.hrtfMonoPanner);
    this.hrtfMonoPanner.connect(this.hrtfMonoGain);
    this.hrtfMonoGain.connect(this.mixBus);

    this.orbitHighpass.connect(this.hrtfDualSplitter);
    this.hrtfDualSplitter.connect(this.hrtfDualLeftPanner, 0);
    this.hrtfDualSplitter.connect(this.hrtfDualRightPanner, 1);
    this.hrtfDualLeftPanner.connect(this.hrtfDualGain);
    this.hrtfDualRightPanner.connect(this.hrtfDualGain);
    this.hrtfDualGain.connect(this.mixBus);

    // 4. 并行物理混响
    this.postEqNode.connect(this.reverbHighpass);
    this.reverbHighpass.connect(this.convolver);
    this.convolver.connect(this.reverbWetGain);
    this.reverbWetGain.connect(this.mixBus);

    // 5. 并行立体声 / 乒乓延迟
    this.postEqNode.connect(this.delaySendGain);
    this.delaySendGain.connect(this.delaySplitter);
    this.delaySplitter.connect(this.delayNodeL, 0);
    this.delaySplitter.connect(this.delayNodeR, 1);
    this.delayNodeL.connect(this.delayFilterL);
    this.delayNodeR.connect(this.delayFilterR);
    this.delayFilterL.connect(this.delaySelfFbL);
    this.delaySelfFbL.connect(this.delayNodeL);
    this.delayFilterR.connect(this.delaySelfFbR);
    this.delaySelfFbR.connect(this.delayNodeR);
    this.delayFilterL.connect(this.delayCrossFbL2R);
    this.delayCrossFbL2R.connect(this.delayNodeR);
    this.delayFilterR.connect(this.delayCrossFbR2L);
    this.delayCrossFbR2L.connect(this.delayNodeL);
    this.delayFilterL.connect(this.delayMerger, 0, 0);
    this.delayFilterR.connect(this.delayMerger, 0, 1);
    this.delayMerger.connect(this.delayWetGain);
    this.delayWetGain.connect(this.mixBus);

    // 6. M/S 立体声宽度
    this.mixBus.connect(this.msSplitter);
    this.msSplitter.connect(this.msLtoL, 0);
    this.msSplitter.connect(this.msRtoL, 1);
    this.msSplitter.connect(this.msLtoR, 0);
    this.msSplitter.connect(this.msRtoR, 1);
    this.msLtoL.connect(this.msMerger, 0, 0);
    this.msRtoL.connect(this.msMerger, 0, 0);
    this.msLtoR.connect(this.msMerger, 0, 1);
    this.msRtoR.connect(this.msMerger, 0, 1);

    // 7. 可选模拟饱和
    this.msMerger.connect(this.saturationBypassGain);
    this.saturationBypassGain.connect(this.colorOutBus);
    this.msMerger.connect(this.saturationNode);
    this.saturationNode.connect(this.saturationWetGain);
    this.saturationWetGain.connect(this.colorOutBus);

    // 8. 可选创作动态压缩
    this.colorOutBus.connect(this.creativeCompBypassGain);
    this.creativeCompBypassGain.connect(this.outputGainNode);
    this.colorOutBus.connect(this.creativeCompressor);
    this.creativeCompressor.connect(this.creativeCompWetGain);
    this.creativeCompWetGain.connect(this.outputGainNode);

    // 9. 输出增益与安全限幅
    this.outputGainNode.connect(this.fxOutputGain);
    this.fxOutputGain.connect(this.safetyPreScale);
    this.safetyPreScale.connect(this.safetyLimiter);
  }

  public get isBypassed(): boolean {
    return this.isBypassActive;
  }

  public get currentDspSpec(): AudioDspSpec {
    return this.activeSpec;
  }

  private connectFxBranch(): void {
    if (this.fxConnected) return;
    this.inputNode.connect(this.fxInputGain);
    this.safetyLimiter.connect(this.outputNode);
    this.fxConnected = true;
  }

  private disconnectFxBranch(): void {
    if (!this.fxConnected) return;
    try {
      this.inputNode.disconnect(this.fxInputGain);
    } catch {
      // 忽略已断开异常。
    }
    try {
      this.safetyLimiter.disconnect(this.outputNode);
    } catch {
      // 忽略已断开异常。
    }
    this.fxConnected = false;
  }

  private applyStereoWidth(width: number, setParam: (p: AudioParam, v: number) => void): void {
    const w = Math.max(0, Math.min(2, width));
    const same = 0.5 * (1 + w);
    const cross = 0.5 * (1 - w);
    setParam(this.msLtoL.gain, same);
    setParam(this.msRtoR.gain, same);
    setParam(this.msRtoL.gain, cross);
    setParam(this.msLtoR.gain, cross);
  }

  /**
   * 直接按完整开放 `AudioDspSpec` 配置全部处理节点（实时与离线共用同一实现）。
   */
  public applyDspSpec(spec: AudioDspSpec, smooth = true): void {
    this.activeSpec = spec;
    const bypass = isIdentityAudioDsp({ spec });
    const now = this.ctx.currentTime;
    const token = ++this.switchToken;
    clearTimeout(this.bypassCleanupTimer);
    this.bypassCleanupTimer = undefined;

    const setParam = (param: AudioParam, value: number): void => {
      param.cancelScheduledValues(now);
      if (smooth) {
        param.setTargetAtTime(value, now, 0.03);
      } else {
        param.setValueAtTime(value, now);
      }
    };

    const crossfadeSec = 0.025;
    if (bypass) {
      this.isBypassActive = true;
      this.bypassGain.gain.cancelScheduledValues(now);
      this.fxInputGain.gain.cancelScheduledValues(now);
      this.fxOutputGain.gain.cancelScheduledValues(now);
      if (smooth && this.fxConnected) {
        this.bypassGain.gain.setValueAtTime(this.bypassGain.gain.value, now);
        this.bypassGain.gain.linearRampToValueAtTime(1, now + crossfadeSec);
        this.fxOutputGain.gain.setValueAtTime(this.fxOutputGain.gain.value, now);
        this.fxOutputGain.gain.linearRampToValueAtTime(0, now + crossfadeSec);
        this.fxInputGain.gain.setValueAtTime(this.fxInputGain.gain.value, now);
        this.fxInputGain.gain.linearRampToValueAtTime(0, now + crossfadeSec);
        this.bypassCleanupTimer = setTimeout(() => {
          if (this.switchToken !== token || !this.isBypassActive) return;
          this.stopAmbience();
          this.disconnectFxBranch();
        }, 60);
      } else {
        this.bypassGain.gain.setValueAtTime(1, now);
        this.fxInputGain.gain.setValueAtTime(0, now);
        this.fxOutputGain.gain.setValueAtTime(0, now);
        this.stopAmbience();
        this.disconnectFxBranch();
      }
      setParam(this.pannerNode.pan, 0);
      return;
    }

    const wasBypass = this.isBypassActive;
    this.isBypassActive = false;
    this.connectFxBranch();

    // 1. 余量与输出补偿
    const { preHeadroom, makeupLinear } = estimateHeadroomAndMakeup(spec);
    setParam(this.preHeadroomGain.gain, preHeadroom);
    setParam(this.outputGainNode.gain, makeupLinear);

    // 2. 参数均衡器（最多 8 段，按实际奈奎斯特频率截断）
    this.eqIndexById.clear();
    const sr = this.ctx.sampleRate;
    for (let i = 0; i < this.eqFilters.length; i += 1) {
      const node = this.eqFilters[i]!;
      const band = spec.eq[i];
      if (!band || band.enabled === false) {
        node.type = 'peaking';
        setParam(node.frequency, 1000);
        setParam(node.Q, 1);
        setParam(node.gain, 0);
      } else {
        this.eqIndexById.set(band.id, i);
        node.type = band.type;
        setParam(node.frequency, clampNyquist(band.freqHz, sr));
        setParam(node.Q, band.q);
        setParam(node.gain, band.gainDb);
      }
    }

    // 3. 四路空间化路由与直达干声分配
    const dryBase = spec.reverb.enabled ? spec.reverb.dryGain : 1;
    const spatialActive = spec.spatial.mode !== 'off' && (spec.spatial.mode === 'static' || spec.spatial.depth > 0.001);
    const algo = spec.spatial.algorithm;
    const subOn = spatialActive && algo !== 'stereo-pan' && spec.spatial.subAnchorHz > 0;
    const subFreq = subOn ? clampNyquist(spec.spatial.subAnchorHz, sr) : 20;
    setParam(this.subLowpass.frequency, subFreq);
    setParam(this.orbitHighpass.frequency, subFreq);
    this.hrtfMonoPanner.rolloffFactor = spec.spatial.rolloff;
    this.hrtfDualLeftPanner.rolloffFactor = spec.spatial.rolloff;
    this.hrtfDualRightPanner.rolloffFactor = spec.spatial.rolloff;

    if (!spatialActive) {
      setParam(this.dryDirectGain.gain, dryBase);
      setParam(this.stereoPanGain.gain, 0);
      setParam(this.subAnchorGain.gain, 0);
      setParam(this.hrtfMonoGain.gain, 0);
      setParam(this.hrtfDualGain.gain, 0);
      setParam(this.pannerNode.pan, 0);
    } else if (algo === 'stereo-pan') {
      setParam(this.dryDirectGain.gain, 0);
      setParam(this.stereoPanGain.gain, dryBase);
      setParam(this.subAnchorGain.gain, 0);
      setParam(this.hrtfMonoGain.gain, 0);
      setParam(this.hrtfDualGain.gain, 0);
    } else if (algo === 'hrtf-mono') {
      setParam(this.dryDirectGain.gain, 0);
      setParam(this.stereoPanGain.gain, 0);
      setParam(this.subAnchorGain.gain, subOn ? dryBase : 0);
      // 抵消 Chromium KEMAR HRTF 卷积中高频耳廓增益，保证安静段与原曲等响
      setParam(this.hrtfMonoGain.gain, dryBase * 0.62);
      setParam(this.hrtfDualGain.gain, 0);
    } else if (algo === 'hrtf-dual') {
      setParam(this.dryDirectGain.gain, 0);
      setParam(this.stereoPanGain.gain, 0);
      setParam(this.subAnchorGain.gain, subOn ? dryBase : 0);
      setParam(this.hrtfMonoGain.gain, 0);
      // 双声源 HRTF 能量归一化（同时抵消双点源叠加与耳廓共振增益）
      setParam(this.hrtfDualGain.gain, dryBase * 0.54);
    } else {
      // parallel-blend：原声立体声干混 + 双声源 HRTF 并行混合
      const blend = Math.max(0.15, Math.min(0.85, spec.spatial.dryBlend || 0.35));
      setParam(this.dryDirectGain.gain, dryBase * blend);
      setParam(this.stereoPanGain.gain, 0);
      setParam(this.subAnchorGain.gain, subOn ? dryBase * (1 - blend) : 0);
      setParam(this.hrtfMonoGain.gain, 0);
      setParam(this.hrtfDualGain.gain, dryBase * (1 - blend) * 0.58);
    }

    // 4. 并行参数化物理混响
    setParam(this.reverbHighpass.frequency, clampNyquist(spec.reverb.lowCutHz, sr));
    if (spec.reverb.enabled && spec.reverb.wetMix > 0.001) {
      const r = spec.reverb;
      const irKey = `${sr}:${r.decaySec}:${r.preDelayMs}:${r.roomSize}:${r.earlyLevel}:${r.damping}:${r.lowCutHz}:${r.seed}`;
      if (irKey !== this.currentImpulseKey) {
        let ir = this.impulseCache.get(irKey);
        if (!ir) {
          ir = buildParametricImpulseBuffer(this.ctx, r);
          if (this.impulseCache.size >= 8) this.impulseCache.clear();
          this.impulseCache.set(irKey, ir);
        }
        this.convolver.buffer = ir;
        this.currentImpulseKey = irKey;
      }
      setParam(this.reverbWetGain.gain, r.wetMix);
    } else {
      setParam(this.reverbWetGain.gain, 0);
    }

    // 5. 并行立体声 / 乒乓延迟
    if (spec.delay.enabled && spec.delay.wetMix > 0.001) {
      setParam(this.delaySendGain.gain, 1);
      setParam(this.delayWetGain.gain, spec.delay.wetMix);
      setParam(this.delayNodeL.delayTime, spec.delay.timeSec);
      setParam(
        this.delayNodeR.delayTime,
        spec.delay.mode === 'ping-pong'
          ? Math.min(AUDIO_DSP_LIMITS.maxDelayTimeSec, spec.delay.timeSec * 1.5)
          : spec.delay.timeSec
      );
      const df = clampNyquist(spec.delay.filterHz, sr);
      setParam(this.delayFilterL.frequency, df);
      setParam(this.delayFilterR.frequency, df);
      const fb = spec.delay.feedback;
      if (spec.delay.mode === 'ping-pong') {
        setParam(this.delaySelfFbL.gain, 0);
        setParam(this.delaySelfFbR.gain, 0);
        setParam(this.delayCrossFbL2R.gain, fb);
        setParam(this.delayCrossFbR2L.gain, fb);
      } else {
        setParam(this.delaySelfFbL.gain, fb);
        setParam(this.delaySelfFbR.gain, fb);
        setParam(this.delayCrossFbL2R.gain, 0);
        setParam(this.delayCrossFbR2L.gain, 0);
      }
    } else {
      setParam(this.delaySendGain.gain, 0);
      setParam(this.delayWetGain.gain, 0);
      setParam(this.delaySelfFbL.gain, 0);
      setParam(this.delaySelfFbR.gain, 0);
      setParam(this.delayCrossFbL2R.gain, 0);
      setParam(this.delayCrossFbR2L.gain, 0);
    }

    // 6. M/S 宽度与模拟饱和
    this.applyStereoWidth(spec.color.stereoWidth, setParam);
    if (spec.color.saturation > 0.005) {
      this.saturationNode.curve = buildAnalogSaturationCurve(spec.color.saturation);
      setParam(this.saturationBypassGain.gain, 1 - spec.color.saturation * 0.75);
      setParam(this.saturationWetGain.gain, spec.color.saturation * 0.75);
    } else {
      setParam(this.saturationBypassGain.gain, 1);
      setParam(this.saturationWetGain.gain, 0);
    }

    // 7. 可选创作型动态压缩
    if (spec.dynamics.enabled) {
      setParam(this.creativeCompressor.threshold, spec.dynamics.thresholdDb);
      setParam(this.creativeCompressor.ratio, spec.dynamics.ratio);
      setParam(this.creativeCompressor.attack, spec.dynamics.attackMs / 1000);
      setParam(this.creativeCompressor.release, spec.dynamics.releaseMs / 1000);
      setParam(this.creativeCompBypassGain.gain, 0);
      setParam(this.creativeCompWetGain.gain, 1);
    } else {
      setParam(this.creativeCompBypassGain.gain, 1);
      setParam(this.creativeCompWetGain.gain, 0);
    }

    // 8. 旁路 / 效果支路无爆音交叉淡化
    this.bypassGain.gain.cancelScheduledValues(now);
    this.fxInputGain.gain.cancelScheduledValues(now);
    this.fxOutputGain.gain.cancelScheduledValues(now);
    if (smooth && wasBypass) {
      this.bypassGain.gain.setValueAtTime(this.bypassGain.gain.value, now);
      this.bypassGain.gain.linearRampToValueAtTime(0, now + crossfadeSec);
      this.fxInputGain.gain.setValueAtTime(1, now);
      this.fxOutputGain.gain.setValueAtTime(this.fxOutputGain.gain.value, now);
      this.fxOutputGain.gain.linearRampToValueAtTime(1, now + crossfadeSec);
    } else {
      this.bypassGain.gain.setValueAtTime(0, now);
      this.fxInputGain.gain.setValueAtTime(1, now);
      this.fxOutputGain.gain.setValueAtTime(1, now);
    }
  }

  /**
   * 兼容既有调用：将 `AudioFxState` 转换为 `AudioDspSpec` 后执行 `applyDspSpec`。
   */
  public applyState(state: AudioFxState, smooth = true): AudioFxDspParameters {
    const spec = audioFxStateToDspSpec(state);
    this.applyDspSpec(spec, smooth);
    return computeAudioFxDspParameters({ ...state, audioDsp: spec });
  }

  /**
   * 按成片墙钟时间 `outputTimeSec` 统一排程空间轨迹与 LFO 调制（实时播放与离线渲染严格共享同一调度）。
   */
  public scheduleDynamicAutomation(
    spec: AudioDspSpec,
    startOutputTimeSec: number,
    windowDurationSec: number,
    contextStartSec: number,
    stepSec = 1 / 30
  ): void {
    if (this.isBypassActive) return;
    const spatialActive = spec.spatial.mode !== 'off' && (spec.spatial.mode === 'static' || spec.spatial.depth > 0.001);
    const activeMods = spec.modulation.filter((m) => m.enabled !== false && m.depth > 0.001);
    if (!spatialActive && activeMods.length === 0) return;

    const steps = Math.max(1, Math.ceil(windowDurationSec / stepSec));
    const sr = this.ctx.sampleRate;

    const setAt = (param: AudioParam, value: number, at: number, first: boolean): void => {
      if (first) {
        param.cancelScheduledValues(at);
        param.setValueAtTime(value, at);
      } else {
        param.linearRampToValueAtTime(value, at);
      }
    };

    const schedulePannerPos = (
      panner: PannerNode,
      pos: readonly [number, number, number],
      at: number,
      first: boolean
    ): void => {
      if (panner.positionX && panner.positionY && panner.positionZ) {
        setAt(panner.positionX, pos[0], at, first);
        setAt(panner.positionY, pos[1], at, first);
        setAt(panner.positionZ, pos[2], at, first);
      } else if (first) {
        panner.setPosition(pos[0], pos[1], pos[2]);
      }
    };

    for (let i = 0; i <= steps; i += 1) {
      const dt = Math.min(windowDurationSec, i * stepSec);
      const outTime = startOutputTimeSec + dt;
      const at = contextStartSec + dt;
      const first = i === 0;

      if (spatialActive) {
        const pose = evaluateSpatialTrajectory(spec.spatial, outTime);
        if (spec.spatial.algorithm === 'stereo-pan') {
          setAt(this.pannerNode.pan, pose.panScalar, at, first);
        } else if (spec.spatial.algorithm === 'hrtf-mono') {
          schedulePannerPos(this.hrtfMonoPanner, pose.monoPos, at, first);
        } else {
          schedulePannerPos(this.hrtfDualLeftPanner, pose.leftPos, at, first);
          schedulePannerPos(this.hrtfDualRightPanner, pose.rightPos, at, first);
        }
      }

      for (const mod of activeMods) {
        const lfo = evaluateLfoValue(mod, outTime);
        if (mod.target === 'eq.freq' && mod.targetId) {
          const idx = this.eqIndexById.get(mod.targetId);
          const band = idx !== undefined ? spec.eq[idx] : undefined;
          const node = idx !== undefined ? this.eqFilters[idx] : undefined;
          if (band && node) {
            // 按倍频程对称扫描（depth=1 时 ±1.5 八度），自然呈现深海呼吸滤波起伏
            const factor = Math.pow(2, lfo * mod.depth * 1.5);
            setAt(node.frequency, clampNyquist(band.freqHz * factor, sr), at, first);
          }
        } else if (mod.target === 'reverb.wetMix' && spec.reverb.enabled) {
          const nextWet = Math.max(
            0,
            Math.min(AUDIO_DSP_LIMITS.maxReverbWetMix, spec.reverb.wetMix * (1 + lfo * mod.depth * 0.5))
          );
          setAt(this.reverbWetGain.gain, nextWet, at, first);
        } else if (mod.target === 'color.stereoWidth') {
          const nextW = Math.max(0, Math.min(2, spec.color.stereoWidth + lfo * mod.depth * 0.5));
          const same = 0.5 * (1 + nextW);
          const cross = 0.5 * (1 - nextW);
          setAt(this.msLtoL.gain, same, at, first);
          setAt(this.msRtoR.gain, same, at, first);
          setAt(this.msRtoL.gain, cross, at, first);
          setAt(this.msLtoR.gain, cross, at, first);
        }
      }
    }
  }

  /**
   * 按当前 `AudioDspSpec.ambience` 启动确定性程序化环境声层（按成片时间偏移对齐）。
   */
  public syncAmbienceLayers(spec: AudioDspSpec, contextStartSec = 0, outputOffsetSec = 0): void {
    this.stopAmbience();
    if (this.isBypassActive) return;
    const layers = spec.ambience.filter((a) => a.enabled !== false);
    if (!layers.length) return;
    const sr = this.ctx.sampleRate;

    for (const item of layers) {
      const buf = this.getAmbienceBuffer(item);
      const source = this.ctx.createBufferSource();
      source.buffer = buf;
      source.loop = true;

      const lowCut = this.ctx.createBiquadFilter();
      lowCut.type = 'highpass';
      lowCut.frequency.value = clampNyquist(item.lowCutHz, sr);

      const highCut = this.ctx.createBiquadFilter();
      highCut.type = 'lowpass';
      highCut.frequency.value = clampNyquist(item.highCutHz, sr);

      const gain = this.ctx.createGain();
      gain.gain.value = dbToLinear(item.levelDb);

      source.connect(lowCut);
      lowCut.connect(highCut);
      highCut.connect(gain);
      gain.connect(this.mixBus);

      const loopOffset = ((outputOffsetSec % buf.duration) + buf.duration) % buf.duration;
      source.start(contextStartSec, loopOffset);
      this.activeAmbience.push({ source, lowCut, highCut, gain });
    }
  }

  /**
   * 停止全部程序化氛围声层。
   */
  public stopAmbience(): void {
    for (const h of this.activeAmbience) {
      try {
        h.source.stop();
      } catch {
        // 忽略已停止异常。
      }
      try {
        h.source.disconnect();
        h.lowCut.disconnect();
        h.highCut.disconnect();
        h.gain.disconnect();
      } catch {
        // 忽略断开异常。
      }
    }
    this.activeAmbience = [];
  }

  /**
   * 兼容旧方法：启动当前配置中的氛围声层（含黑胶纹理）。
   */
  public ensureVinylNoiseRunning(startAt = 0, outputOffsetSec = 0): void {
    if (this.activeAmbience.length > 0) return;
    this.syncAmbienceLayers(this.activeSpec, startAt, outputOffsetSec);
  }

  /**
   * 兼容旧方法：停止氛围声层。
   */
  public stopVinylNoise(): void {
    this.stopAmbience();
  }

  public dispose(): void {
    this.switchToken += 1;
    clearTimeout(this.bypassCleanupTimer);
    this.bypassCleanupTimer = undefined;
    this.stopAmbience();
    this.disconnectFxBranch();
    this.impulseCache.clear();
    this.ambienceBufferCache.clear();
  }

  private getAmbienceBuffer(item: AudioDspAmbienceItem): AudioBuffer {
    const key = `${this.ctx.sampleRate}:${item.kind}:${item.stereoWidth}:${item.seed}`;
    let buf = this.ambienceBufferCache.get(key);
    if (!buf) {
      buf = buildProceduralAmbienceBuffer(this.ctx, item, 6);
      if (this.ambienceBufferCache.size >= 8) this.ambienceBufferCache.clear();
      this.ambienceBufferCache.set(key, buf);
    }
    return buf;
  }
}
