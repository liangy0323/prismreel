import { sourceTimeToOutputTime } from '@prismreel/shared';
import type { AudioTrimRange } from '@prismreel/shared';

import type { AnalyzedAudioTrack, AudioFxState, EngineAudioFrame, UpdateAudioFxInput } from '@/types';

import { analyzeAudioBufferInWorker, disposeAudioAnalysisWorker } from './audio-analyzer-client';
import {
  AudioFxProcessorChain,
  audioFxStateToDspSpec,
  buildSpatialImpulseBuffer,
  computeAudioFxDspParameters,
  resolveAudioFxState,
} from './audio-fx-graph';
import { AUDIO_ANALYSIS_FPS, AUDIO_SPECTRUM_BANDS, sampleAnalyzedAudioFrame } from './pcm-analyzer';
import { resolveEffectiveClipBounds } from './clip-bounds';
import { evaluateSpatialTrajectory } from './spatial-trajectory';

/**
 * 生成确定性立体声厅堂脉冲响应（IR），兼容既有引用并委托给共享多声场脉冲生成器
 */
export const buildProceduralHallImpulse = (ctx: BaseAudioContext): AudioBuffer =>
  buildSpatialImpulseBuffer(ctx, 'hall');

/**
 * 无法离线分析时仅保留真实媒体时长，播放期间使用实时频谱。
 */
const buildUnanalyzedTrack = (durationSec: number): AnalyzedAudioTrack => ({
  durationSec,
  bpm: 0,
  waveformPeaks: new Float32Array(),
  framesPerSec: AUDIO_ANALYSIS_FPS,
  frameCount: 1,
  bassTrack: new Float32Array(1),
  midTrack: new Float32Array(1),
  highTrack: new Float32Array(1),
  beatTrack: new Float32Array(1),
  spectrumTrack: new Uint8Array(AUDIO_SPECTRUM_BANDS),
});

/**
 * 纯 TS Web Audio 实时播放器 + 7 态多维空间声场引擎
 *
 * 与离线导出器共用同一套 `AudioFxProcessorChain` DSP 拓扑：
 * 1. Web Worker 离线 PCM/FFT/节拍/波形分析；
 * 2. 裁剪区间精确循环（`[trimStartSec, trimEndSec]`）与首尾平滑淡入淡出（`fadeInSec / fadeOutSec`）；
 * 3. 原声 / 8D 环绕 / Live 场馆 / 深夜黑胶 Lo-Fi / Slowed + Reverb / 隔壁房间闷响 / 超重低音实时无爆音切换；
 * 4. Slowed 模式下自动按 `playbackRate` 映射播放头时钟，保证歌词、进度条与鼓点零漂移；
 * 5. 特殊封装音频触发 `decodeAudioData` 失败时，自动降级为 `HTMLAudioElement` 接入同一声场图谱，绝不静默失声。
 */
export class WebAudioMusicPlayer {
  private audioCtx: AudioContext | null = null;
  private audioBuffer: AudioBuffer | null = null;
  private analyzedTrack: AnalyzedAudioTrack | null = null;

  private sourceNode: AudioBufferSourceNode | null = null;
  private fallbackMediaEl: HTMLAudioElement | null = null;
  private fallbackMediaSource: MediaElementAudioSourceNode | null = null;
  private fallbackBlobUrl: string | null = null;
  private abortFallbackLoad: (() => void) | null = null;

  private fadeGain: GainNode | null = null;
  private fxChain: AudioFxProcessorChain | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private liveFreqBins: Uint8Array<ArrayBuffer> | null = null;

  private trim: AudioTrimRange = { startSec: 0, endSec: 0, fadeInSec: 2, fadeOutSec: 2 };
  private fxState: AudioFxState = resolveAudioFxState({ preset: '8d-orbit' });
  private volume = 1;
  private isMutedState = false;

  private isPlayingState = false;
  private pausedOffsetSec = 0;
  private startedContextAt = 0;
  private startedOffsetSec = 0;
  private loadGeneration = 0;
  private isDisposed = false;
  private modulation?: ReturnType<typeof setInterval>;
  private playRevision = 0;
  /**
   * 在音频时钟上预排两秒的空间轨迹、LFO 调制与首尾淡入淡出（按成片墙钟时间 `outputTimeSec` 求值）。
   */
  private scheduleEffects(): void {
    clearInterval(this.modulation);
    const ctx = this.audioCtx,
      fxChain = this.fxChain,
      fade = this.fadeGain?.gain;
    if (!ctx || !fxChain || !fade || !this.analyzedTrack || !this.isPlayingState) return;
    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    const spec = audioFxStateToDspSpec(this.fxState);
    const rate = spec.time.playbackRate;
    const span = Math.max(0.001, bounds.trimEndSec - bounds.trimStartSec);
    const outputDuration = span / rate;
    const fi = Math.min(this.trim.fadeInSec, outputDuration * 0.35),
      fo = Math.min(this.trim.fadeOutSec, outputDuration * 0.35);
    const hasSpatialOrMod =
      (spec.spatial.mode !== 'off' && (spec.spatial.mode === 'static' || spec.spatial.depth > 0.001)) ||
      spec.modulation.some((m) => m.enabled !== false && m.depth > 0.001);

    const tick = () => {
      const now = ctx.currentTime;
      const sourceOffset = Math.max(0, this.getCurrentTime() - bounds.trimStartSec);
      const currentOutputSec = sourceOffset / rate;
      fade.cancelScheduledValues(now);
      const windowSec = 2;
      for (let i = 0; i <= 120; i++) {
        const dt = i / 60;
        const outT = (currentOutputSec + dt) % outputDuration;
        const gain = Math.max(
          0.001,
          Math.min(1, fi > 0.05 ? outT / fi : 1, fo > 0.05 ? (outputDuration - outT) / fo : 1)
        );
        if (i === 0) {
          fade.setValueAtTime(gain, now);
        } else {
          fade.linearRampToValueAtTime(gain, now + dt);
        }
      }
      if (hasSpatialOrMod) {
        // 以成片墙钟时间连续调度空间轨迹与 LFO，片段回环时与离线首遍相位口径一致。
        const remaining = Math.max(0.05, outputDuration - currentOutputSec);
        fxChain.scheduleDynamicAutomation(spec, currentOutputSec, Math.min(windowSec, remaining), now, 1 / 30);
      }
    };
    tick();
    if (hasSpatialOrMod || fi || fo) this.modulation = setInterval(tick, 750);
  }

  /**
   * 返回当前实时 `AudioContext` 实际设备采样率（Hz，未初始化时为 null）
   */
  public get sampleRate(): number | null {
    return this.audioCtx?.sampleRate ?? null;
  }

  /**
   * 返回当前是否已成功加载真实音频（支持 PCM 解码态或 HTMLAudioElement 降级态）
   */
  public get hasLoadedTrack(): boolean {
    return this.analyzedTrack !== null && (this.audioBuffer !== null || this.fallbackMediaEl !== null);
  }

  /**
   * 返回当前是否正在播放真实音频
   */
  public get isPlaying(): boolean {
    return this.isPlayingState;
  }

  /**
   * 返回当前是否处于静音态
   */
  public get isMuted(): boolean {
    return this.isMutedState;
  }

  /**
   * 返回最近一次离线分析得到的完整音轨特征对象
   */
  public get track(): AnalyzedAudioTrack | null {
    return this.analyzedTrack;
  }

  /**
   * 返回已解码的原始 AudioBuffer（供离线导出渲染与预览 100% 一致的多声场音轨）
   */
  public get decodedBuffer(): AudioBuffer | null {
    return this.audioBuffer;
  }

  /**
   * 返回当前生效的完整多声场配置快照
   */
  public get audioFxState(): AudioFxState {
    return { ...this.fxState };
  }

  /**
   * 解码音频字节流并在独立 Web Worker 中提取真实波形、FFT 与鼓点时间轴；
   * 若 `decodeAudioData` 无法解码特殊封装格式，自动降级为 `HTMLAudioElement` 接入多声场图谱兜底出声。
   *
   * @returns 仅可调用一次的音轨切换函数，下一次准备或取消会使其失效。
   * @param rawBytes 原始音频文件二进制字节
   * @param mimeType 可选 MIME 类型（用于降级构造 Blob 播放源）
   */
  public async prepareAudioBytes(rawBytes: ArrayBuffer, mimeType = ''): Promise<() => AnalyzedAudioTrack> {
    this.cancelPendingLoad();
    const generation = this.loadGeneration;
    const ctx = this.ensureAudioGraph();
    const decoded = await ctx.decodeAudioData(rawBytes.slice(0)).catch(() => null);
    this.assertCurrentLoad(generation);
    if (!decoded) return this.prepareMediaElement(rawBytes, mimeType, generation);
    const analyzed = await analyzeAudioBufferInWorker(decoded).catch(() => buildUnanalyzedTrack(decoded.duration));
    this.assertCurrentLoad(generation);

    // 调用方完成素材入库后才切换，准备过程始终保留可播放的原音轨。
    return () => {
      this.assertCurrentLoad(generation);
      this.clearTrack();
      this.audioBuffer = decoded;
      this.analyzedTrack = analyzed;
      this.pausedOffsetSec = resolveEffectiveClipBounds(analyzed.durationSec, this.trim).trimStartSec;
      return analyzed;
    };
  }

  private assertCurrentLoad(generation: number): void {
    if (generation !== this.loadGeneration || this.isDisposed) throw new Error('音频加载已取消。');
  }

  /**
   * 取消解码、分析或尚未启用的媒体元素，不中断已载入的音轨。
   */
  public cancelPendingLoad(): void {
    this.loadGeneration++;
    disposeAudioAnalysisWorker();
    this.abortFallbackLoad?.();
  }

  /**
   * 清空当前已载入的真实音频与分析缓存
   */
  public clearTrack(): void {
    this.cancelPendingLoad();
    this.stopSourceNode();
    this.fxChain?.stopVinylNoise();
    this.releaseFallbackMedia();
    this.isPlayingState = false;
    clearInterval(this.modulation);
    this.audioBuffer = null;
    this.analyzedTrack = null;
    this.pausedOffsetSec = 0;
  }

  /**
   * 设置静音开关（平滑过渡，零爆音）
   *
   * @param muted 是否静音
   */
  public setMuted(muted: boolean): void {
    this.isMutedState = muted;
    this.applyMasterGain();
  }

  /**
   * 设置预览主音量（0~1）
   *
   * @param nextVolume 线性音量值（0~1）
   */
  public setVolume(nextVolume: number): void {
    this.volume = Math.min(1, Math.max(0, Number.isFinite(nextVolume) ? nextVolume : 1));
    this.applyMasterGain();
  }

  /**
   * 更新裁剪区间与首尾淡入淡出配置；若正在播放则无缝重对齐循环边界
   *
   * @param nextTrim 最新音频裁剪配置
   */
  public setTrimRange(nextTrim: AudioTrimRange): void {
    const sameRange = this.trim.startSec === nextTrim.startSec && this.trim.endSec === nextTrim.endSec;
    this.trim = { ...nextTrim };
    if (sameRange) {
      this.scheduleEffects();
      return;
    }
    if (!this.analyzedTrack) {
      return;
    }

    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    const current = this.getCurrentTime();
    const clamped = current < bounds.trimStartSec || current >= bounds.trimEndSec ? bounds.trimStartSec : current;

    if (this.isPlayingState) {
      if (this.fallbackMediaEl) {
        this.fallbackMediaEl.currentTime = clamped;
      } else {
        this.startBufferFrom(clamped);
      }
    } else {
      this.pausedOffsetSec = clamped;
      if (this.fallbackMediaEl) {
        this.fallbackMediaEl.currentTime = clamped;
      }
    }
  }

  /**
   * 实时切换或微调多维空间声场音效（平滑渐变无爆音；倍速变化时自动重锚时钟零跳变）
   *
   * @param input 目标声场预设、强度与慢放倍速
   */
  public setAudioFx(input: UpdateAudioFxInput): void {
    const nextState = resolveAudioFxState({
      audioDsp: input.audioDsp,
      preset:
        input.preset ?? (input.enable8D !== undefined ? (input.enable8D ? '8d-orbit' : 'off') : this.fxState.preset),
      intensity: input.intensity ?? this.fxState.intensity,
      playbackRate: input.playbackRate ?? this.fxState.playbackRate,
      panSpeedHz: input.panSpeedHz ?? this.fxState.panSpeedHz,
      reverbMix: input.reverbMix ?? this.fxState.reverbMix,
    });

    const ctx = this.audioCtx;
    const rateChanged = Math.abs(nextState.playbackRate - this.fxState.playbackRate) > 0.0005;

    // 播放中变更倍速前先锚定当前曲目源时刻，避免播放头跳变。
    if (rateChanged && this.isPlayingState && ctx && !this.fallbackMediaEl) {
      const currentSongSec = this.getCurrentTime();
      this.startedContextAt = ctx.currentTime;
      this.startedOffsetSec = currentSongSec;
    }

    this.fxState = nextState;

    if (rateChanged) {
      if (this.sourceNode && ctx) {
        const now = ctx.currentTime;
        this.sourceNode.playbackRate.cancelScheduledValues(now);
        this.sourceNode.playbackRate.setValueAtTime(nextState.playbackRate, now);
      }
      if (this.fallbackMediaEl) {
        this.applyFallbackPlaybackRate(this.fallbackMediaEl, nextState.playbackRate);
      }
    }

    if (this.fxChain) {
      const spec = audioFxStateToDspSpec(nextState);
      this.fxChain.applyDspSpec(spec, true);
      this.scheduleEffects();
      if (this.isPlayingState && spec.ambience.some((a) => a.enabled !== false)) {
        const bounds = this.analyzedTrack
          ? resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim)
          : null;
        const outputSec = bounds
          ? sourceTimeToOutputTime(this.getCurrentTime(), bounds.trimStartSec, spec.time.playbackRate)
          : 0;
        this.fxChain.syncAmbienceLayers(spec, ctx?.currentTime ?? 0, outputSec);
      } else {
        this.fxChain.stopAmbience();
      }
    }
  }

  /**
   * 兼容旧版 8D 开关调用，内部委托给 `setAudioFx`
   */
  public setSpatial8D(enable8D: boolean, panSpeedHz = 0.16, reverbMix = 0.28): void {
    this.setAudioFx({
      preset: enable8D ? '8d-orbit' : 'off',
      panSpeedHz,
      reverbMix,
    });
  }

  /**
   * 启动或恢复真实音频循环播放，并在返回前确认 `AudioContext` 处于 running 态
   *
   * @param fromSec 可选指定起播时刻（原曲秒数）
   */
  public async play(fromSec?: number): Promise<boolean> {
    const generation = this.loadGeneration,
      revision = ++this.playRevision;
    if (!this.hasLoadedTrack || !this.analyzedTrack || this.isDisposed) {
      return false;
    }

    const ctx = this.ensureAudioGraph();
    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }

    if (this.isDisposed || this.loadGeneration !== generation || revision !== this.playRevision || !this.analyzedTrack)
      return false;
    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    const requested = fromSec !== undefined ? fromSec : this.pausedOffsetSec;
    const startSec =
      requested < bounds.trimStartSec || requested >= bounds.trimEndSec - 0.05 ? bounds.trimStartSec : requested;

    if (this.fadeGain) {
      const now = ctx.currentTime;
      const fromStart = Math.max(0, startSec - bounds.trimStartSec);
      const initialFade = this.trim.fadeInSec > 0.05 && fromStart < 0.05 ? 0.15 : 1;
      this.fadeGain.gain.cancelScheduledValues(now);
      this.fadeGain.gain.setValueAtTime(initialFade, now);
    }
    this.applyMasterGain();

    const spec = audioFxStateToDspSpec(this.fxState);
    if (this.fxChain) {
      this.fxChain.applyDspSpec(spec, false);
      if (spec.ambience.some((a) => a.enabled !== false)) {
        const outputOffset = sourceTimeToOutputTime(startSec, bounds.trimStartSec, spec.time.playbackRate);
        this.fxChain.syncAmbienceLayers(spec, ctx.currentTime, outputOffset);
      } else {
        this.fxChain.stopAmbience();
      }
    }

    if (this.fallbackMediaEl) {
      this.applyFallbackPlaybackRate(this.fallbackMediaEl, this.fxState.playbackRate);
      this.fallbackMediaEl.currentTime = startSec;
      try {
        const media = this.fallbackMediaEl;
        await media.play();
        if (this.isDisposed || generation !== this.loadGeneration || revision !== this.playRevision) {
          if (media !== this.fallbackMediaEl || !this.isPlayingState) media.pause();
          return false;
        }
        this.isPlayingState = true;
        this.scheduleEffects();
        return true;
      } catch {
        this.isPlayingState = false;
        clearInterval(this.modulation);
        this.fxChain?.stopVinylNoise();
        return false;
      }
    }

    this.startBufferFrom(startSec);
    this.isPlayingState = true;
    this.scheduleEffects();
    return true;
  }

  /**
   * 暂停真实音频播放并记录精确停顿时刻
   */
  public pause(): void {
    this.playRevision++;
    if (!this.isPlayingState) {
      return;
    }
    this.pausedOffsetSec = this.getCurrentTime();
    this.fxChain?.stopVinylNoise();
    if (this.fallbackMediaEl) {
      this.fallbackMediaEl.pause();
    } else {
      this.stopSourceNode();
    }
    this.isPlayingState = false;
    clearInterval(this.modulation);
  }

  /**
   * 精确跳转到裁剪区间内的任意时刻（原曲秒数）
   *
   * @param targetSec 目标时刻（秒）
   */
  public seek(targetSec: number): number {
    if (!this.analyzedTrack) {
      this.pausedOffsetSec = Math.max(0, targetSec);
      return this.pausedOffsetSec;
    }

    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    const clamped = Math.min(bounds.trimEndSec, Math.max(bounds.trimStartSec, targetSec));
    if (this.fallbackMediaEl) {
      this.fallbackMediaEl.currentTime = clamped;
      this.pausedOffsetSec = clamped;
    } else if (this.isPlayingState) {
      this.startBufferFrom(clamped);
    } else {
      this.pausedOffsetSec = clamped;
    }
    return clamped;
  }

  /**
   * 获取当前播放头对应的原曲精确时刻（秒），自动按播放倍速与裁剪区间循环折叠
   */
  public getCurrentTime(): number {
    if (!this.analyzedTrack) {
      return this.pausedOffsetSec;
    }
    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    if (!this.isPlayingState || !this.audioCtx) {
      return Math.min(bounds.trimEndSec, Math.max(bounds.trimStartSec, this.pausedOffsetSec));
    }

    if (this.fallbackMediaEl) {
      const current = this.fallbackMediaEl.currentTime;
      if (current < bounds.trimStartSec - 0.05 || current >= bounds.trimEndSec) {
        this.fallbackMediaEl.currentTime = bounds.trimStartSec;
        return bounds.trimStartSec;
      }
      return current;
    }

    const clipLen = Math.max(0.001, bounds.trimEndSec - bounds.trimStartSec);
    const elapsedSongSec = Math.max(0, (this.audioCtx.currentTime - this.startedContextAt) * this.fxState.playbackRate);
    const relative = (this.startedOffsetSec - bounds.trimStartSec + elapsedSongSec) % clipLen;
    return bounds.trimStartSec + relative;
  }

  /**
   * 更新实时 8D 方位与裁剪首尾平滑淡入淡出，并返回当前帧音画联动特征
   *
   * @param timeSec 当前原曲渲染时刻（秒）
   * @param animated 是否处于播放动态态
   */
  public sampleFrame(timeSec: number, animated: boolean): EngineAudioFrame | null {
    const track = this.analyzedTrack;
    if (!track) {
      return null;
    }

    const spec = audioFxStateToDspSpec(this.fxState);
    const dspParams = computeAudioFxDspParameters(this.fxState);
    const spatialActive = spec.spatial.mode !== 'off' && (spec.spatial.mode === 'static' || spec.spatial.depth > 0.001);
    const bounds = resolveEffectiveClipBounds(track.durationSec, this.trim);
    const outputTimeSec = sourceTimeToOutputTime(timeSec, bounds.trimStartSec, spec.time.playbackRate);
    const analyzedFrame = sampleAnalyzedAudioFrame(track, timeSec, {
      enable8D: spatialActive,
      spatialPanDepth: dspParams.spatialPanDepth,
      panSpeedHz: 1 / Math.max(1.25, spec.spatial.periodSec),
      trim: this.trim,
      animated,
    });
    if (spatialActive) {
      analyzedFrame.pan = evaluateSpatialTrajectory(spec.spatial, outputTimeSec).panScalar;
    }

    const bassBoost = dspParams.visualBassBoost;
    const applyVisualFx = (frame: EngineAudioFrame): EngineAudioFrame => {
      if (bassBoost <= 1.001) {
        return frame;
      }
      return {
        ...frame,
        bass: Math.min(1, frame.bass * bassBoost),
        beat: Math.min(1, frame.beat * (1 + (bassBoost - 1) * 0.75)),
      };
    };

    if (this.isPlayingState && this.analyser && this.liveFreqBins) {
      // 实时播放时按 55%（降级元素模式 92%）融合实时 AnalyserNode 频谱以提升视觉跟手度；
      // 暂停定位与离线导出均仅采用确定性离线 PCM 分析频谱，确保任意跳转与离线步进严格可复现。
      this.analyser.getByteFrequencyData(this.liveFreqBins);
      const liveBass = (this.liveFreqBins[1]! + this.liveFreqBins[2]! + this.liveFreqBins[3]!) / (3 * 255);
      const liveMid =
        (this.liveFreqBins[8]! + this.liveFreqBins[12]! + this.liveFreqBins[16]! + this.liveFreqBins[22]!) / (4 * 255);
      const liveHigh =
        (this.liveFreqBins[48]! + this.liveFreqBins[72]! + this.liveFreqBins[96]! + this.liveFreqBins[128]!) /
        (4 * 255);

      const isFallbackMode = !this.analyzedTrack?.waveformPeaks.length;
      const liveWeight = isFallbackMode ? 0.92 : 0.55;
      const baseWeight = 1 - liveWeight;

      const blendedSpectrum: number[] = new Array(AUDIO_SPECTRUM_BANDS);
      for (let i = 0; i < AUDIO_SPECTRUM_BANDS; i += 1) {
        const binIndex = Math.min(this.liveFreqBins.length - 1, Math.round(1 + Math.pow(i / 31, 1.55) * 140));
        const liveVal = this.liveFreqBins[binIndex]! / 255;
        blendedSpectrum[i] = Math.max(0.05, analyzedFrame.spectrum[i]! * baseWeight + liveVal * liveWeight);
      }

      return applyVisualFx({
        ...analyzedFrame,
        bass: analyzedFrame.bass * baseWeight + liveBass * liveWeight,
        mid: analyzedFrame.mid * baseWeight + liveMid * liveWeight,
        high: analyzedFrame.high * baseWeight + liveHigh * liveWeight,
        beat: isFallbackMode ? Math.min(1, liveBass * 1.15) : analyzedFrame.beat,
        spectrum: blendedSpectrum,
      });
    }

    return applyVisualFx(analyzedFrame);
  }

  /**
   * 销毁全部 Web Audio 节点并关闭音频上下文，彻底释放硬件与内存资源
   */
  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    this.cancelPendingLoad();
    this.stopSourceNode();
    this.fxChain?.dispose();
    this.fxChain = null;
    this.releaseFallbackMedia();
    this.isPlayingState = false;
    clearInterval(this.modulation);
    this.audioBuffer = null;
    this.analyzedTrack = null;

    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {
        // 已关闭的 AudioContext 忽略重复关闭异常。
      });
      this.audioCtx = null;
    }
    this.fadeGain = null;
    this.masterGain = null;
    this.analyser = null;
    this.liveFreqBins = null;
  }

  /**
   * 降级 HTMLAudioElement 模式下同步播放速率并关闭音高保持，还原真实 Slowed 降调听感
   */
  private applyFallbackPlaybackRate(mediaEl: HTMLAudioElement, rate: number): void {
    const extendedEl = mediaEl as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    if ('preservesPitch' in extendedEl) {
      extendedEl.preservesPitch = false;
    }
    if ('webkitPreservesPitch' in extendedEl) {
      extendedEl.webkitPreservesPitch = false;
    }
    mediaEl.playbackRate = rate;
  }

  /**
   * 当 `decodeAudioData` 不支持某些特殊封装时，降级通过 HTMLAudioElement 接入同一多声场管线
   */
  private async prepareMediaElement(
    rawBytes: ArrayBuffer,
    mimeType: string,
    generation: number
  ): Promise<() => AnalyzedAudioTrack> {
    const ctx = this.ensureAudioGraph();
    const blob = new Blob([rawBytes], { type: mimeType || 'audio/mpeg' });
    const blobUrl = URL.createObjectURL(blob);
    const mediaEl = document.createElement('audio');
    mediaEl.preload = 'auto';
    mediaEl.loop = true;
    mediaEl.src = blobUrl;
    this.applyFallbackPlaybackRate(mediaEl, this.fxState.playbackRate);

    const discard = () => {
      mediaEl.removeAttribute('src');
      mediaEl.load();
      URL.revokeObjectURL(blobUrl);
    };
    await new Promise<void>((resolve, reject) => {
      const cleanup = (): void => {
        clearTimeout(timeout);
        this.abortFallbackLoad = null;
        mediaEl.removeEventListener('loadedmetadata', onLoaded);
        mediaEl.removeEventListener('error', onError);
      };
      const onLoaded = (): void => {
        cleanup();
        resolve();
      };
      const onError = (): void => {
        cleanup();
        discard();
        reject(new Error('浏览器媒体引擎无法解码此音频文件。'));
      };
      this.abortFallbackLoad = onError;
      const timeout = setTimeout(onError, 12000);
      mediaEl.addEventListener('loadedmetadata', onLoaded);
      mediaEl.addEventListener('error', onError);
      mediaEl.load();
    });

    if (generation !== this.loadGeneration || this.isDisposed) {
      discard();
      throw new Error('音频加载已取消。');
    }
    if (!Number.isFinite(mediaEl.duration) || mediaEl.duration <= 0) {
      discard();
      throw new Error('音轨时长无效。');
    }
    this.abortFallbackLoad = () => {
      this.abortFallbackLoad = null;
      discard();
    };
    const track = buildUnanalyzedTrack(mediaEl.duration);
    return () => {
      this.assertCurrentLoad(generation);
      const bounds = resolveEffectiveClipBounds(track.durationSec, this.trim);
      mediaEl.currentTime = bounds.trimStartSec;
      const mediaSource = ctx.createMediaElementSource(mediaEl);
      if (this.analyser) mediaSource.connect(this.analyser);
      this.abortFallbackLoad = null;
      this.clearTrack();
      this.fallbackMediaEl = mediaEl;
      this.fallbackMediaSource = mediaSource;
      this.fallbackBlobUrl = blobUrl;
      this.analyzedTrack = track;
      this.pausedOffsetSec = bounds.trimStartSec;
      return track;
    };
  }

  /**
   * 释放降级态 HTMLAudioElement 与 Blob URL
   */
  private releaseFallbackMedia(): void {
    if (this.fallbackMediaEl) {
      this.fallbackMediaEl.pause();
      this.fallbackMediaEl.removeAttribute('src');
      this.fallbackMediaEl.load();
      this.fallbackMediaEl = null;
    }
    if (this.fallbackMediaSource) {
      try {
        this.fallbackMediaSource.disconnect();
      } catch {
        // 忽略断开异常。
      }
      this.fallbackMediaSource = null;
    }
    if (this.fallbackBlobUrl) {
      URL.revokeObjectURL(this.fallbackBlobUrl);
      this.fallbackBlobUrl = null;
    }
  }

  /**
   * 同步主音量与静音状态到 `masterGain`
   */
  private applyMasterGain(): void {
    const ctx = this.audioCtx;
    if (!ctx || !this.masterGain) {
      return;
    }
    const target = this.isMutedState ? 0 : this.volume;
    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.02);
  }

  /**
   * 懒初始化 Web Audio 多声场处理链与实时分析图谱
   */
  private ensureAudioGraph(): AudioContext {
    if (this.audioCtx) {
      return this.audioCtx;
    }

    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.76;

    const fadeGain = ctx.createGain();
    fadeGain.gain.value = 1;

    const fxChain = new AudioFxProcessorChain(ctx);
    fxChain.applyState(this.fxState, false);

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.isMutedState ? 0 : this.volume;

    // 拓扑：source -> analyser -> fxChain (EQ + 混响 + 8D + 黑胶纹理 + 限幅) -> fadeGain -> masterGain -> destination
    analyser.connect(fxChain.inputNode);
    fxChain.outputNode.connect(fadeGain);
    fadeGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.audioCtx = ctx;
    this.analyser = analyser;
    this.fadeGain = fadeGain;
    this.fxChain = fxChain;
    this.masterGain = masterGain;
    this.liveFreqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    return ctx;
  }

  /**
   * 从指定偏移时刻启动新的 `AudioBufferSourceNode` 并精确锁定裁剪循环区间与当前倍速
   */
  private startBufferFrom(offsetSec: number): void {
    if (!this.audioBuffer || !this.analyzedTrack || !this.audioCtx || !this.analyser) {
      return;
    }
    this.stopSourceNode();

    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    const source = this.audioCtx.createBufferSource();
    source.buffer = this.audioBuffer;
    source.playbackRate.value = this.fxState.playbackRate;
    source.loop = true;
    source.loopStart = bounds.trimStartSec;
    source.loopEnd = Math.min(this.audioBuffer.duration, bounds.trimEndSec);
    source.connect(this.analyser);

    const safeStart = Math.max(bounds.trimStartSec, Math.min(bounds.trimEndSec - 0.001, offsetSec));
    source.start(0, safeStart);

    this.sourceNode = source;
    this.startedContextAt = this.audioCtx.currentTime;
    this.startedOffsetSec = safeStart;
    this.scheduleEffects();
  }

  /**
   * 安全停止并断开当前活动音频源节点
   */
  private stopSourceNode(): void {
    if (!this.sourceNode) {
      return;
    }
    try {
      this.sourceNode.stop();
    } catch {
      // 已自然停止的节点忽略重复 stop。
    }
    try {
      this.sourceNode.disconnect();
    } catch {
      // 忽略断开异常。
    }
    this.sourceNode = null;
  }
}
