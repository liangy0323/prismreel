import type { AudioDspSpec, AudioTrimRange, MusicAudioFxPreset } from '@prismreel/shared';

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
  /**
   * 左右声像摆动幅度
   */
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
  /**
   * 分析任务标识，用于匹配异步回传
   */
  requestId: number;
  /**
   * 按声道拆分的采样数据
   */
  channelData: Float32Array;
  /**
   * 每秒采样次数
   */
  sampleRate: number;
  /**
   * 波形摘要的柱数
   */
  barCount?: number;
}

/**
 * 音频分析 Worker 回传给主线程的消息载荷
 */
export interface AudioWorkerAnalyzeResponse {
  /**
   * 分析任务标识，用于匹配异步回传
   */
  requestId: number;
  /**
   * 成功时返回的分析结果
   */
  result?: AnalyzedAudioTrack;
  /**
   * 分析失败时的可读原因
   */
  error?: string;
}

/**
 * 等待音频分析线程响应的异步任务。
 */
export interface PendingWorkerJob {
  /**
   * 将音频分析结果交给等待方
   */
  resolve: (result: AnalyzedAudioTrack) => void;
  /**
   * 通知等待方音频分析失败
   */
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

  /**
   * 开放式可组合声学 DSP 完整展开配置（存在时为运行时唯一真相源）
   */
  audioDsp?: AudioDspSpec;
}

/**
 * 由纯函数计算得出的各 Web Audio DSP 节点参数快照（零浏览器依赖，可直接单测）
 */
export interface AudioFxDspParameters {
  /**
   * 是否处于恒等原声真旁路状态（为 true 时完全绕过滤波器、混响、声像与限幅器）
   */
  bypass: boolean;
  /**
   * 效果支路前置动态余量增益（线性倍率，避免高响度母带进入 EQ/混响后提前削波）
   */
  preHeadroomGain: number;
  /**
   * 混响发送端高通低切频率（Hz，过滤低频防止混响浑浊）
   */
  reverbLowCutHz: number;
  /**
   * 混响脉冲响应预设
   */
  impulseProfile: AudioFxImpulseProfile;
  /**
   * 低频滤波器模式
   */
  bassFilterType: BiquadFilterType;
  /**
   * 低频滤波频率，单位赫兹
   */
  bassFreqHz: number;
  /**
   * 低频增益，单位分贝
   */
  bassGainDb: number;
  /**
   * 中频中心频率，单位赫兹
   */
  midFreqHz: number;
  /**
   * 中频滤波品质因数
   */
  midQ: number;
  /**
   * 中频增益，单位分贝
   */
  midGainDb: number;
  /**
   * 音色滤波器模式
   */
  toneFilterType: BiquadFilterType;
  /**
   * 音色滤波频率，单位赫兹
   */
  toneFreqHz: number;
  /**
   * 音色增益，单位分贝
   */
  toneGainDb: number;
  /**
   * 原声通路增益
   */
  dryGain: number;
  /**
   * 混响通路增益
   */
  wetGain: number;
  /**
   * 黑胶底噪增益
   */
  vinylNoiseGain: number;
  /**
   * 左右声像摆动幅度
   */
  spatialPanDepth: number;
  /**
   * 压缩器触发阈值，单位分贝
   */
  compressorThresholdDb: number;
  /**
   * 超过阈值后的压缩比
   */
  compressorRatio: number;
  /**
   * 叠加预设后的实际播放倍率
   */
  effectivePlaybackRate: number;
  /**
   * 驱动画面时使用的低频补偿量
   */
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
   * 开放式可组合声学 DSP 完整展开配置（存在时优先于旧版预设字段）
   */
  audioDsp?: AudioDspSpec;

  /**
   * 目标输出采样率（默认 48000）
   */
  sampleRate?: number;

  /**
   * 目标输出 PCM 位深（默认 24-bit）
   */
  bitsPerSample?: 16 | 24;
}

/**
 * 实时多声场更新入参
 */
export interface UpdateAudioFxInput {
  /**
   * 生效的效果预设
   */
  preset?: MusicAudioFxPreset;
  /**
   * 是否开启环绕声像
   */
  enable8D?: boolean;
  /**
   * 本次更新的音效强度
   */
  intensity?: number;
  /**
   * 目标播放倍率
   */
  playbackRate?: number;
  /**
   * 声像摆动频率，单位赫兹
   */
  panSpeedHz?: number;
  /**
   * 混响与干声混合比例
   */
  reverbMix?: number;
  /**
   * 开放式可组合声学 DSP 完整展开配置
   */
  audioDsp?: AudioDspSpec;
}

/**
 * 在指定成片墙钟时刻计算出的确定性 3D / 8D 空间坐标与声像标量
 */
export interface SpatialPoseSample {
  /**
   * 归一化左右声像标量（-1 最左，0 居中，+1 最右），同时驱动 StereoPanner 与画面光向游标
   */
  panScalar: number;

  /**
   * 单声源 HRTF 3D 位置 [x, y, z]（Listener 位于原点，朝向 -z）
   */
  monoPos: readonly [number, number, number];

  /**
   * 双声源立体声 HRTF 左声道虚拟位置 [x, y, z]
   */
  leftPos: readonly [number, number, number];

  /**
   * 双声源立体声 HRTF 右声道虚拟位置 [x, y, z]
   */
  rightPos: readonly [number, number, number];
}

/**
 * 音频处理图中单条运行态程序化环境氛围层节点句柄
 */
export interface ActiveAmbienceHandle {
  /**
   * 确定性循环噪声源节点
   */
  source: AudioBufferSourceNode;

  /**
   * 低切高通滤波器
   */
  lowCut: BiquadFilterNode;

  /**
   * 高切低通滤波器
   */
  highCut: BiquadFilterNode;

  /**
   * 该层输出声级增益节点
   */
  gain: GainNode;
}
