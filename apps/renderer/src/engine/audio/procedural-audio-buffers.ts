import type { AudioDspAmbienceItem, AudioDspReverbConfig } from '@prismreel/shared';

/**
 * 线性同余确定性伪随机数生成器，保证实时预览与离线导出拥有逐样本一致的脉冲与氛围层。
 */
const createSeededPrng = (seed: number): (() => number) => {
  let state = Math.floor(Math.abs(seed)) % 2147483647;
  if (state <= 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state / 2147483647) * 2 - 1;
  };
};

const EARLY_TAP_MS_L = [5.3, 11.7, 17.9, 24.1, 31.3, 41.9] as const;
const EARLY_TAP_MS_R = [7.1, 13.9, 19.7, 27.7, 35.9, 46.7] as const;

/**
 * 生成确定性参数化物理空间混响脉冲响应（IR）：
 * 1. 12 组质数毫秒间隔非对称早期反射群（决定真实房间大小与立体声包裹感）；
 * 2. 随时间递增空气高频阻尼的双声道去相关漫反射尾音（消除廉价白噪音尾气）；
 * 3. 内置一阶高通低切与统一 RMS 能量标定（配合 `convolver.normalize = false` 使干湿比精准可控）。
 */
export const buildParametricImpulseBuffer = (ctx: BaseAudioContext, reverb: AudioDspReverbConfig): AudioBuffer => {
  const sampleRate = ctx.sampleRate;
  const decaySec = Math.max(0.2, Math.min(8, reverb.decaySec));
  const preDelaySamples = Math.floor(sampleRate * (Math.max(0, reverb.preDelayMs) / 1000));
  const length = Math.max(64, Math.floor(sampleRate * (decaySec + reverb.preDelayMs / 1000 + 0.05)));
  const impulse = ctx.createBuffer(2, length, sampleRate);
  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);

  const randL = createSeededPrng(reverb.seed);
  const randR = createSeededPrng(reverb.seed + 5993);

  // 1. 早期反射群（0 ~ ~65ms 按房间尺寸缩放）
  const roomScale = 0.45 + reverb.roomSize * 0.95;
  const earlyAmp = reverb.earlyLevel * 0.65;
  for (let i = 0; i < EARLY_TAP_MS_L.length; i += 1) {
    const idxL = preDelaySamples + Math.floor((EARLY_TAP_MS_L[i]! * roomScale * sampleRate) / 1000);
    const idxR = preDelaySamples + Math.floor((EARLY_TAP_MS_R[i]! * roomScale * sampleRate) / 1000);
    const atten = Math.pow(0.82, i) * earlyAmp;
    const sign = i % 2 === 0 ? 1 : -1;
    if (idxL < length) left[idxL] = (left[idxL] ?? 0) + atten * sign;
    if (idxR < length) right[idxR] = (right[idxR] ?? 0) - atten * sign;
    // 轻微跨声道墙面反射，增强立体空间凝聚度
    const crossL = idxR + Math.floor(sampleRate * 0.0023);
    const crossR = idxL + Math.floor(sampleRate * 0.0029);
    if (crossL < length) left[crossL] = (left[crossL] ?? 0) + atten * 0.28;
    if (crossR < length) right[crossR] = (right[crossR] ?? 0) + atten * 0.28;
  }

  // 2. 频变衰减漫反射尾音（空气高频随时间逐步吸收）
  const tailStart = preDelaySamples + Math.floor(sampleRate * (0.012 + reverb.roomSize * 0.014));
  const tailLen = Math.max(1, length - tailStart);
  const dampMinAlpha = Math.max(0.04, 0.48 * (1 - reverb.damping * 0.85));
  const dampMaxAlpha = Math.min(0.92, 0.9 - reverb.damping * 0.35);

  const hpRc = 1 / (2 * Math.PI * Math.max(40, reverb.lowCutHz));
  const hpDt = 1 / sampleRate;
  const hpAlpha = hpRc / (hpRc + hpDt);

  let lpL = 0;
  let lpR = 0;
  let prevInL = 0;
  let prevInR = 0;
  let hpOutL = 0;
  let hpOutR = 0;

  for (let i = tailStart; i < length; i += 1) {
    const progress = (i - tailStart) / tailLen;
    // RT60 指数衰减（-60dB ≈ exp(-6.91)）+ 尾端柔化防截断咔嗒声
    const fadeTail = progress > 0.92 ? Math.max(0, (1 - progress) / 0.08) : 1;
    const env = Math.exp(-6.91 * progress) * Math.min(1, (i - tailStart) / Math.max(1, sampleRate * 0.018)) * fadeTail;
    const alpha = dampMaxAlpha + (dampMinAlpha - dampMaxAlpha) * Math.pow(progress, 0.7);

    lpL += alpha * (randL() - lpL);
    lpR += alpha * (randR() - lpR);

    hpOutL = hpAlpha * (hpOutL + lpL - prevInL);
    hpOutR = hpAlpha * (hpOutR + lpR - prevInR);
    prevInL = lpL;
    prevInR = lpR;

    left[i] = (left[i] ?? 0) + hpOutL * env;
    right[i] = (right[i] ?? 0) + hpOutR * env;
  }

  // 3. 统一双声道总能量标定（配合 convolver.normalize = false）
  let energyL = 0;
  let energyR = 0;
  for (let i = 0; i < length; i += 1) {
    energyL += left[i]! * left[i]!;
    energyR += right[i]! * right[i]!;
  }
  const targetEnergy = 0.62;
  const scaleL = energyL > 1e-9 ? Math.sqrt(targetEnergy / energyL) : 1;
  const scaleR = energyR > 1e-9 ? Math.sqrt(targetEnergy / energyR) : 1;
  for (let i = 0; i < length; i += 1) {
    left[i] = left[i]! * scaleL;
    right[i] = right[i]! * scaleR;
  }

  return impulse;
};

/**
 * 为指定参数化氛围声层生成确定性立体声循环缓冲（实时与离线按成片时间偏移对齐）。
 */
export const buildProceduralAmbienceBuffer = (
  ctx: BaseAudioContext,
  item: AudioDspAmbienceItem,
  durationSec = 6
): AudioBuffer => {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(128, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  const randL = createSeededPrng(item.seed);
  const randR = createSeededPrng(item.seed + 3209);
  const width = Math.max(0, Math.min(1.5, item.stereoWidth));

  let stateL = 0;
  let stateR = 0;
  let pinkL = 0;
  let pinkR = 0;
  let dropEnvL = 0;
  let dropEnvR = 0;

  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    const rawL = randL();
    const rawR = randR();
    let outL: number;
    let outR: number;

    if (item.kind === 'vinyl-crackle') {
      stateL = stateL * 0.88 + rawL * 0.12;
      stateR = stateR * 0.88 + rawR * 0.12;
      const pL = randL();
      const pR = randR();
      const popL = pL > 0.99965 ? (pL - 0.99965) * 1400 : 0;
      const popR = pR > 0.99965 ? (pR - 0.99965) * 1400 : 0;
      outL = stateL * 0.38 + popL;
      outR = stateR * 0.38 + popR;
    } else if (item.kind === 'rain-window') {
      // 细雨底噪 + 立体声随机雨滴窗面轻敲
      pinkL = pinkL * 0.93 + rawL * 0.07;
      pinkR = pinkR * 0.93 + rawR * 0.07;
      stateL = stateL * 0.58 + rawL * 0.42;
      stateR = stateR * 0.58 + rawR * 0.42;
      if (randL() > 0.9992) dropEnvL = 0.55;
      if (randR() > 0.9992) dropEnvR = 0.55;
      dropEnvL *= 0.985;
      dropEnvR *= 0.985;
      outL = pinkL * 0.55 + stateL * 0.14 + rawL * dropEnvL * 0.45;
      outR = pinkR * 0.55 + stateR * 0.14 + rawR * dropEnvR * 0.45;
    } else if (item.kind === 'tape-hiss') {
      stateL = stateL * 0.35 + rawL * 0.65;
      stateR = stateR * 0.35 + rawR * 0.65;
      outL = stateL * 0.42;
      outR = stateR * 0.42;
    } else if (item.kind === 'ocean-air') {
      pinkL = pinkL * 0.96 + rawL * 0.04;
      pinkR = pinkR * 0.96 + rawR * 0.04;
      const swell = 0.55 + 0.45 * Math.sin((t / durationSec) * Math.PI * 2);
      outL = pinkL * 0.9 * swell;
      outR = pinkR * 0.9 * swell;
    } else {
      // warm-room
      pinkL = pinkL * 0.95 + rawL * 0.05;
      pinkR = pinkR * 0.95 + rawR * 0.05;
      outL = pinkL * 0.45;
      outR = pinkR * 0.45;
    }

    // M/S 宽度塑形
    const mid = 0.5 * (outL + outR);
    const side = 0.5 * (outL - outR) * width;
    left[i] = Math.max(-0.9, Math.min(0.9, mid + side));
    right[i] = Math.max(-0.9, Math.min(0.9, mid - side));
  }

  // 循环首尾 32ms 交叉淡化，保证无缝循环无爆音
  const fadeN = Math.min(Math.floor(sampleRate * 0.032), Math.floor(length / 4));
  for (let i = 0; i < fadeN; i += 1) {
    const k = i / fadeN;
    left[i] = left[i]! * k + left[length - fadeN + i]! * (1 - k);
    right[i] = right[i]! * k + right[length - fadeN + i]! * (1 - k);
  }

  return buffer;
};

/**
 * 构建平滑模拟软饱和 WaveShaper 曲线（`amount` 范围 0~1）。
 */
export const buildAnalogSaturationCurve = (amount: number): Float32Array<ArrayBuffer> => {
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const drive = 1 + Math.max(0, Math.min(1, amount)) * 5.5;
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = norm > 1e-6 ? Math.tanh(x * drive) / norm : x;
  }
  return curve;
};

/**
 * 构建零延迟、零隐藏补偿增益的透明安全峰值保护曲线（配合前置 0.5 缩放将 [-2, +2] 映射到 WaveShaper 域）。
 *
 * - 信号绝对值 `<= kneeStart`（默认 `0.83`，约 `-1.6 dBFS`）时保持严格 1:1 线性透传；
 * - 超出拐点后平滑渐近至 `ceiling`（默认 `0.891`，约 `-1.0 dBTP`），配合 4x 过采样抑制采样间过冲。
 */
export const buildSafetyCeilingCurve = (kneeStart = 0.83, ceiling = 0.891): Float32Array<ArrayBuffer> => {
  const n = 4097;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const headroom = Math.max(1e-4, ceiling - kneeStart);
  for (let i = 0; i < n; i += 1) {
    // 域 [-1, 1] 对应前置 0.5 缩放后的真实电平 [-2, +2]
    const v = ((i * 2) / (n - 1) - 1) * 2;
    const abs = Math.abs(v);
    if (abs <= kneeStart) {
      curve[i] = v;
    } else {
      const shaped = kneeStart + headroom * Math.tanh((abs - kneeStart) / headroom);
      curve[i] = v < 0 ? -shaped : shaped;
    }
  }
  return curve;
};
