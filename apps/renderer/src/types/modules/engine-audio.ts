import type { AudioTrimRange, MusicAudioFxPreset } from '@prismreel/shared';

/**
 * 离线 PCM/FFT/节拍分析产出结构（全部使用紧凑 TypedArray，支持零拷贝跨线程 Transfer）
 */
export interface AnalyzedAudioTrack {
  /**
   * 音频精确总时长（秒）
   */
  durationSec: number;

  /**
   * 估算曲目速度（BPM，未检测到明显周期节拍时回退 120）
   */
  bpm: number;

  /**
   * 归一化波形振幅柱数组（每项 0.06~1.0），供波形裁剪弹层绘制
   */
  waveformPeaks: Float32Array;

  /**
   * 特征时间轴帧率（Hz）
   */
  framesPerSec: number;

  /**
   * 时间轴总帧数
   */
  frameCount: number;

  /**
   * 逐帧低频能量轨迹（0~1）
   */
  bassTrack: Float32Array;

  /**
   * 逐帧中频能量轨迹（0~1）
   */
  midTrack: Float32Array;

  /**
   * 逐帧高频能量轨迹（0~1）
   */
  highTrack: Float32Array;

  /**
   * 逐帧频谱通量鼓点瞬态包络（0~1）
   */
  beatTrack: Float32Array;

  /**
   * 逐帧 32 段量化频谱矩阵（长度 `frameCount * 32`，值域 `0~255`）
   */
  spectrumTrack: Uint8Array;
}

/**
 * 按指定时间点查询真实分析音轨的配置项
 */
export interface AnalyzedSampleOptions {
  spatialPanDepth?: number;
  /**
   * 是否开启 8D 环绕方位调制
   */
  enable8D: boolean;

  /**
   * 8D 左右环绕旋转频率（Hz）
   */
  panSpeedHz?: number;

  /**
   * 当前生效的裁剪区间
   */
  trim?: AudioTrimRange | null;

  /**
   * 是否处于播放动态态
   */
  animated?: boolean;
}

/**
 * 渲染线程发往音频分析 Worker 的消息载荷
 */
export interface AudioWorkerAnalyzeRequest {
  requestId: number;
  channelData: Float32Array;
  sampleRate: number;
  barCount?: number;
}

/**
 * 音频分析 Worker 回传给主线程的消息载荷
 */
export interface AudioWorkerAnalyzeResponse {
  requestId: number;
  result?: AnalyzedAudioTrack;
  error?: string;
}

export interface PendingWorkerJob {
  resolve: (result: AnalyzedAudioTrack) => void;
  reject: (error: Error) => void;
}

/**
 * 脉冲响应混响空间类型
 */
export type AudioFxImpulseProfile = 'none' | 'hall' | 'arena' | 'dream' | 'room';

/**
 * 完整的多声场音效运行态配置
 */
export interface AudioFxState {
  /**
   * 生效的声场预设
   */
  preset: MusicAudioFxPreset;

  /**
   * 效果强度（0~1）
   */
  intensity: number;

  /**
   * 播放倍速（仅 slowed-reverb 小于 1，其余恒为 1）
   */
  playbackRate: number;

  /**
   * 8D 环绕左右旋转频率（Hz）
   */
  panSpeedHz: number;

  /**
   * 8D 兼容混响干湿基数（0~1）
   */
  reverbMix: number;
}

/**
 * 由纯函数计算得出的各 Web Audio DSP 节点参数快照（零浏览器依赖，可直接单测）
 */
export interface AudioFxDspParameters {
  impulseProfile: AudioFxImpulseProfile;
  bassFilterType: BiquadFilterType;
  bassFreqHz: number;
  bassGainDb: number;
  midFreqHz: number;
  midQ: number;
  midGainDb: number;
  toneFilterType: BiquadFilterType;
  toneFreqHz: number;
  toneGainDb: number;
  dryGain: number;
  wetGain: number;
  vinylNoiseGain: number;
  spatialPanDepth: number;
  compressorThresholdDb: number;
  compressorRatio: number;
  effectivePlaybackRate: number;
  visualBassBoost: number;
}

/**
 * 离线渲染多声场音轨时的配置参数
 */
export interface OfflineAudioRenderOptions {
  /**
   * 已解码的原始音频缓冲
   */
  sourceBuffer: AudioBuffer;

  /**
   * 裁剪与首尾淡入淡出配置
   */
  trim: AudioTrimRange;

  /**
   * 是否启用一键 8D 环绕声场（旧版兼容字段，当 fxPreset 未指定时用于回退推导）
   */
  enable8D?: boolean;

  /**
   * 当前生效的多维空间/氛围声场预设
   */
  fxPreset?: MusicAudioFxPreset;

  /**
   * 声场效果强度（0~1）
   */
  fxIntensity?: number;

  /**
   * 播放倍速（仅 slowed-reverb 模式下小于 1）
   */
  playbackRate?: number;

  /**
   * 8D 左右环绕旋转频率（Hz）
   */
  panSpeedHz?: number;

  /**
   * 空间混响干湿比（0~1）
   */
  reverbMix?: number;

  /**
   * 目标输出采样率（默认 44100）
   */
  sampleRate?: number;
}

/**
 * 确定性合成音频采样参数
 */
export interface SyntheticAudioOptions {
  /**
   * 是否开启 8D 环绕左右方位扫动
   */
  enable8D: boolean;

  /**
   * 8D 环绕旋转频率（Hz），缺省 0.16Hz
   */
  panSpeedHz?: number;

  /**
   * 音频或预览总时长（秒）
   */
  durationSec?: number;

  /**
   * 可选裁剪区间配置
   */
  trim?: AudioTrimRange | null;

  /**
   * 是否处于播放动态态；静态停留时保留克制饱满的氛围采样
   */
  animated?: boolean;
}

/**
 * 实时多声场更新入参
 */
export interface UpdateAudioFxInput {
  preset?: MusicAudioFxPreset;
  enable8D?: boolean;
  intensity?: number;
  playbackRate?: number;
  panSpeedHz?: number;
  reverbMix?: number;
}
