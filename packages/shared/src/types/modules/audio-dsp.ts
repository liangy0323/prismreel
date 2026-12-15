import type { MusicAudioFxPreset } from './music-visual';

/**
 * 开放式声学 DSP 协议版本号（目前仅支持版本 1，未知版本必须显式拒绝而非静默覆盖）。
 */
export type AudioDspSpecVersion = 1;

/**
 * 参数均衡器单段滤波器类型。
 */
export type AudioDspEqFilterType = 'lowshelf' | 'highshelf' | 'peaking' | 'lowpass' | 'highpass' | 'bandpass' | 'notch';

/**
 * 单段参数均衡器定义（携带稳定 ID 以支持跨轮局部编辑与并发三向合并）。
 */
export interface AudioDspEqBand {
  /**
   * 频段稳定标识（字母/数字/短横线/下划线，1~40 字符）
   */
  id: string;

  /**
   * 滤波器类型
   */
  type: AudioDspEqFilterType;

  /**
   * 中心/截止频率（Hz，20~20000，运行时按实际奈奎斯特频率再截断）
   */
  freqHz: number;

  /**
   * 增益（dB，-24~+15，仅 shelf/peaking 有效）
   */
  gainDb: number;

  /**
   * 品质因数 Q（0.2~12）
   */
  q: number;

  /**
   * 是否启用该频段（默认 true）
   */
  enabled?: boolean;
}

/**
 * 空间运动轨迹模式。
 */
export type AudioDspSpatialMode = 'off' | 'static' | 'orbit' | 'pendulum' | 'figure8';

/**
 * 空间声像渲染算法（支持四路对照与按场景自由选用）。
 *
 * - `stereo-pan`：经典立体声左右声像 + 并行独立混响
 * - `hrtf-mono`：低频居中锚定 + 单声源 MIT KEMAR HRTF 3D 空间化
 * - `hrtf-dual`：低频居中锚定 + 左右声道按夹角分离的双虚拟声源协同 HRTF（保立体声宽度且具 360° 绕头纵深）
 * - `parallel-blend`：原声立体声干混 + 空间化支路并行混合
 */
export type AudioDspSpatialAlgorithm = 'stereo-pan' | 'hrtf-mono' | 'hrtf-dual' | 'parallel-blend';

/**
 * 3D / 8D 空间化配置（统一以成片墙钟周期 `periodSec` 为唯一时间标准）。
 */
export interface AudioDspSpatialConfig {
  /**
   * 空间轨迹模式
   */
  mode: AudioDspSpatialMode;

  /**
   * 空间声像渲染算法
   */
  algorithm: AudioDspSpatialAlgorithm;

  /**
   * 完成一个空间循环的成片墙钟周期（秒，1.25~60）
   */
  periodSec: number;

  /**
   * 初始相位偏移（弧度，-π~π）
   */
  phaseRad: number;

  /**
   * 定点或起始方位角（度，-180~180，0 为正前，90 为右耳，180 为脑后）
   */
  azimuthDeg: number;

  /**
   * 仰角（度，-60~60）
   */
  elevationDeg: number;

  /**
   * 水平横向轨道半径（0.3~3.0）
   */
  radiusX: number;

  /**
   * 前后纵向轨道半径（0.3~3.0）
   */
  radiusZ: number;

  /**
   * 双声源 HRTF 模式下左右声道分离半角（度，0~90，默认 36°）
   */
  spreadDeg: number;

  /**
   * 空间声像调制深度（0~1）
   */
  depth: number;

  /**
   * 并行原声直混比例（0~1，用于 `parallel-blend` 或保留原曲宽度）
   */
  dryBlend: number;

  /**
   * 低频居中锚定分频点（Hz，0 表示关闭，否则 60~250，默认 120）
   */
  subAnchorHz: number;

  /**
   * HRTF 距离衰减系数（0~1.2）
   */
  rolloff: number;
}

/**
 * 参数化物理空间混响配置（确定性 PRNG 生成，独立并行发送返回，绝不拖入单耳声像）。
 */
export interface AudioDspReverbConfig {
  /**
   * 是否开启物理混响
   */
  enabled: boolean;

  /**
   * 混响湿声返回比例（0~0.85）
   */
  wetMix: number;

  /**
   * 直达干声比例（0~1.2）
   */
  dryGain: number;

  /**
   * 漫反射尾音衰减时长（秒，0.2~8.0）
   */
  decaySec: number;

  /**
   * 预延迟（毫秒，0~120，决定人声字头贴耳清晰度）
   */
  preDelayMs: number;

  /**
   * 空间尺寸（0.1~1.0，决定早期反射抽头几何分布）
   */
  roomSize: number;

  /**
   * 早期反射声级（0~1.0）
   */
  earlyLevel: number;

  /**
   * 空气高频阻尼（0~1.0，值越大尾音越温暖暗沉）
   */
  damping: number;

  /**
   * 混响发送端低切频率（Hz，40~800，防低频浑浊）
   */
  lowCutHz: number;

  /**
   * 确定性脉冲生成随机种子
   */
  seed: number;
}

/**
 * 立体声 / 乒乓延迟配置。
 */
export interface AudioDspDelayConfig {
  /**
   * 是否开启延迟
   */
  enabled: boolean;

  /**
   * 延迟路由模式：普通立体声或左右交替乒乓
   */
  mode: 'stereo' | 'ping-pong';

  /**
   * 单次延迟时间（秒，0.02~1.5）
   */
  timeSec: number;

  /**
   * 反馈比例（0~0.78，严格小于 1 防止能量发散）
   */
  feedback: number;

  /**
   * 反馈环路低通滤波频率（Hz，400~16000）
   */
  filterHz: number;

  /**
   * 延迟湿声返回比例（0~0.65）
   */
  wetMix: number;
}

/**
 * 立体声像宽度、模拟温暖饱和与输出增益配置。
 */
export interface AudioDspColorConfig {
  /**
   * Mid/Side 立体声宽度（0~2.0，1.0 为中性原曲，0 为单声道）
   */
  stereoWidth: number;

  /**
   * 模拟软饱和染色（0~1.0，0 为关闭）
   */
  saturation: number;

  /**
   * 输出增益微调（dB，-12~+9，0 为中性）
   */
  outputGainDb: number;

  /**
   * 是否启用针对空间/分频衰减的可选响度补偿（可显式关闭以保留刻意远近强弱）
   */
  autoMakeup: boolean;
}

/**
 * 可选创作型动态压缩配置（默认关闭，独立于链尾安全峰值保护）。
 */
export interface AudioDspDynamicsConfig {
  /**
   * 是否启用创作型压缩
   */
  enabled: boolean;

  /**
   * 触发阈值（dB，-36~-2）
   */
  thresholdDb: number;

  /**
   * 压缩比（1~12）
   */
  ratio: number;

  /**
   * 启动时间（毫秒，1~100）
   */
  attackMs: number;

  /**
   * 释放时间（毫秒，30~500）
   */
  releaseMs: number;
}

/**
 * 可由确定性 LFO 调制的目标参数路径。
 */
export type AudioDspModulationTarget = 'eq.freq' | 'color.stereoWidth' | 'reverb.wetMix';

/**
 * 确定性时间调制器（LFO，以成片墙钟时间求值）。
 */
export interface AudioDspModulationItem {
  /**
   * 调制器稳定标识
   */
  id: string;

  /**
   * 调制目标参数
   */
  target: AudioDspModulationTarget;

  /**
   * 当 target 为 `eq.freq` 时指向的目标 EQ 频段 ID
   */
  targetId?: string;

  /**
   * 调制波形
   */
  waveform: 'sine' | 'triangle';

  /**
   * 调制周期（秒，0.15~60）
   */
  periodSec: number;

  /**
   * 调制幅度（0~1，按目标参数物理语义映射）
   */
  depth: number;

  /**
   * 初始相位（弧度，-π~π）
   */
  phaseRad: number;

  /**
   * 是否启用（默认 true）
   */
  enabled?: boolean;
}

/**
 * 程序化确定性环境氛围声源类型。
 */
export type AudioDspAmbienceKind = 'vinyl-crackle' | 'rain-window' | 'tape-hiss' | 'ocean-air' | 'warm-room';

/**
 * 单个程序化氛围声层配置（按固定种子与成片时间偏移确定性生成）。
 */
export interface AudioDspAmbienceItem {
  /**
   * 氛围层稳定标识
   */
  id: string;

  /**
   * 氛围声源类型
   */
  kind: AudioDspAmbienceKind;

  /**
   * 叠加声级（dB，-48~-10）
   */
  levelDb: number;

  /**
   * 低切频率（Hz，20~4000）
   */
  lowCutHz: number;

  /**
   * 高切频率（Hz，400~20000）
   */
  highCutHz: number;

  /**
   * 立体声宽度（0~1.5）
   */
  stereoWidth: number;

  /**
   * 确定性生成种子
   */
  seed: number;

  /**
   * 是否启用（默认 true）
   */
  enabled?: boolean;
}

/**
 * 统一展开后的开放式声学 DSP 工程配置（实时预览、离线导出、手调与 AI 导演唯一真相源）。
 */
export interface AudioDspSpec {
  /**
   * 协议版本（固定为 1）
   */
  version: AudioDspSpecVersion;

  /**
   * 起始配方标识；经自由组合/改写后仍可保留来源，配合 customized 展示状态
   */
  recipe: MusicAudioFxPreset | 'custom';

  /**
   * 起始配方简易强度（0~1，供手动单滑块缩放，不影响自由追加的模块）
   */
  intensity: number;

  /**
   * 是否在起始配方基础上做过自定义组合或微调
   */
  customized?: boolean;

  /**
   * 播放时间倍率（0.60~1.50，1 为原速；首版变速联动变调）
   */
  time: {
    /**
     * 播放倍速
     */
    playbackRate: number;
  };

  /**
   * 参数均衡器频段列表（0~8 段）
   */
  eq: AudioDspEqBand[];

  /**
   * 3D / 8D 空间化模块
   */
  spatial: AudioDspSpatialConfig;

  /**
   * 参数化物理混响模块
   */
  reverb: AudioDspReverbConfig;

  /**
   * 立体声 / 乒乓延迟模块
   */
  delay: AudioDspDelayConfig;

  /**
   * 立体声宽度、模拟饱和与输出增益模块
   */
  color: AudioDspColorConfig;

  /**
   * 可选创作型压缩模块
   */
  dynamics: AudioDspDynamicsConfig;

  /**
   * 确定性时间调制器列表（0~2 路）
   */
  modulation: AudioDspModulationItem[];

  /**
   * 程序化环境氛围层列表（0~3 路）
   */
  ambience: AudioDspAmbienceItem[];
}

/**
 * 带稳定 ID 集合的结构化局部增删改补丁。
 */
export interface AudioDspCollectionPatch<T extends { id: string }> {
  /**
   * 新增条目（ID 不得与现有重复）
   */
  add?: T[];

  /**
   * 按 ID 局部更新已有条目（目标 ID 必须存在）
   */
  update?: Array<Partial<T> & { id: string }>;

  /**
   * 按 ID 删除条目（目标 ID 必须存在）
   */
  remove?: string[];

  /**
   * 显式重排顺序（必须包含当前有效集合的精确 ID 列表）
   */
  order?: string[];

  /**
   * 直接整表替换（与 add/update/remove 互斥）
   */
  replace?: T[];
}

/**
 * 针对 `AudioDspSpec` 的局部修改补丁。
 */
export interface AudioDspPatch {
  /**
   * 时间/倍速局部补丁
   */
  time?: Partial<AudioDspSpec['time']>;

  /**
   * EQ 频段集合局部补丁
   */
  eq?: AudioDspCollectionPatch<AudioDspEqBand>;

  /**
   * 空间化模块局部补丁
   */
  spatial?: Partial<AudioDspSpatialConfig>;

  /**
   * 混响模块局部补丁
   */
  reverb?: Partial<AudioDspReverbConfig>;

  /**
   * 延迟模块局部补丁
   */
  delay?: Partial<AudioDspDelayConfig>;

  /**
   * 声像与色彩局部补丁
   */
  color?: Partial<AudioDspColorConfig>;

  /**
   * 可选创作压缩局部补丁
   */
  dynamics?: Partial<AudioDspDynamicsConfig>;

  /**
   * 调制器集合局部补丁
   */
  modulation?: AudioDspCollectionPatch<AudioDspModulationItem>;

  /**
   * 氛围层集合局部补丁
   */
  ambience?: AudioDspCollectionPatch<AudioDspAmbienceItem>;
}

/**
 * `applyAudioDspPatch` 顶层操作载荷（顺序：先 reset 或载入 preset，再应用 patch；reset 与 preset 互斥）。
 */
export interface AudioDspMutationInput {
  /**
   * 是否重置为中性原声（与 preset 互斥）
   */
  reset?: boolean;

  /**
   * 显式载入内置起始配方（与 reset 互斥）
   */
  preset?: MusicAudioFxPreset;

  /**
   * 配方强度（0~1）
   */
  intensity?: number;

  /**
   * 快捷倍速覆盖（0.60~1.50，等价于 patch.time.playbackRate）
   */
  playbackRate?: number;

  /**
   * 局部模块化补丁
   */
  patch?: AudioDspPatch;
}

/**
 * DSP 字段校验问题详情。
 */
export interface AudioDspValidationIssue {
  /**
   * 出错字段路径
   */
  field: string;

  /**
   * 可读错误原因
   */
  message: string;
}

/**
 * 双时钟时间换算结果（恒定倍速下源时间与成片墙钟时间的统一口径）。
 */
export interface AudioTimingSummary {
  /**
   * 裁剪起点（源时间，秒）
   */
  trimStartSec: number;

  /**
   * 裁剪终点（源时间，秒）
   */
  trimEndSec: number;

  /**
   * 源音频有效跨度（秒）
   */
  sourceSpanSec: number;

  /**
   * 实际播放倍速
   */
  playbackRate: number;

  /**
   * 成片输出墙钟时长（秒）
   */
  outputDurationSec: number;
}

/**
 * 判断当前声场配置是否属于恒等原声（零 DSP 处理、原速）的输入描述。
 */
export interface IdentityAudioDspInput {
  /**
   * 展开后的完整开放 DSP 配置（若存在则优先作为唯一依据）
   */
  spec?: AudioDspSpec;

  /**
   * 兼容旧版：当前声场预设标识
   */
  preset?: MusicAudioFxPreset;

  /**
   * 兼容旧版：声场强度（0~1）
   */
  intensity?: number;

  /**
   * 兼容旧版：实际播放倍速（1 表示原速）
   */
  playbackRate?: number;

  /**
   * 兼容旧版：输出增益（dB，0 表示单位增益）
   */
  outputGainDb?: number;

  /**
   * 兼容旧版：是否存在任意已激活的自定义 DSP 模块
   */
  hasActiveCustomDsp?: boolean;
}

/**
 * 导出音轨来源路由决策入参（由校验阶段与导出执行器共用，避免双处分叉）。
 */
export interface AudioExportPlanInput {
  /**
   * 当前工程是否声明包含音轨
   */
  hasAudio: boolean;

  /**
   * 渲染端是否持有可离线处理的解码 PCM 缓冲
   */
  hasDecodedBuffer: boolean;

  /**
   * 主进程受控音轨引用是否可用
   */
  hasSourceAsset: boolean;

  /**
   * 当前生效声场是否为恒等原声（零染色、原速）
   */
  isIdentity: boolean;

  /**
   * 裁剪与变速后计算出的成片输出时长（秒）
   */
  outputDurationSec: number;

  /**
   * 可选渲染 WAV 目标采样率（默认 48,000 Hz）
   */
  sampleRate?: number;

  /**
   * 可选渲染 WAV 位深（默认 24-bit）
   */
  bitsPerSample?: 16 | 24;

  /**
   * 可选单次导出允许的最大 WAV 字节上限
   */
  maxWavBytes?: number;
}

/**
 * 导出音轨阻断原因代码。
 */
export type AudioExportBlockCode = 'AUDIO_MISSING' | 'DSP_REQUIRES_DECODED_PCM' | 'WAV_SIZE_LIMIT_EXCEEDED';

/**
 * 统一的导出音轨决策结果。
 */
export type AudioExportPlan =
  | {
      /**
       * 工程无音轨，输出纯视觉静音 MP4
       */
      kind: 'none';
    }
  | {
      /**
       * 恒等原声直读受控源文件：跳过浏览器重采样与中间 WAV，直接由 FFmpeg 裁剪、淡化并编码 AAC
       */
      kind: 'source-file';
    }
  | {
      /**
       * 由统一离线音频引擎生成 48 kHz / 24-bit WAV 供 FFmpeg 混流
       */
      kind: 'rendered-wav';

      /**
       * 是否绕过声场处理链（仅在缺少源文件而仅有解码缓冲的原声场景为 true）
       */
      bypassDsp: boolean;

      /**
       * 预估中间 WAV 字节数
       */
      estimatedWavBytes: number;
    }
  | {
      /**
       * 无法按当前配置保真导出，必须显式提示用户，绝不静默静音或用粗滤镜冒充
       */
      kind: 'blocked';

      /**
       * 结构化阻断原因代码
       */
      code: AudioExportBlockCode;

      /**
       * 面向用户的可操作中文说明
       */
      reason: string;
    };
