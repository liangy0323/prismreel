import type { AudioDspModulationItem, AudioDspSpatialConfig } from '@prismreel/shared';
import type { SpatialPoseSample } from '@/types';

const DEG_TO_RAD = Math.PI / 180;
const TAU = Math.PI * 2;

const pointOnEllipsoid = (
  azimuthRad: number,
  elevationRad: number,
  radiusX: number,
  radiusZ: number
): readonly [number, number, number] => {
  const cosEl = Math.cos(elevationRad);
  const sinEl = Math.sin(elevationRad);
  const avgR = 0.5 * (radiusX + radiusZ);
  return [Math.sin(azimuthRad) * radiusX * cosEl, sinEl * avgR, -Math.cos(azimuthRad) * radiusZ * cosEl];
};

/**
 * 纯函数：按成片墙钟时间 `outputTimeSec` 计算 3D / 8D 空间轨迹姿态（实时、离线与画面游标唯一数学源）。
 */
export const evaluateSpatialTrajectory = (spatial: AudioDspSpatialConfig, outputTimeSec: number): SpatialPoseSample => {
  const safeTime = Number.isFinite(outputTimeSec) ? Math.max(0, outputTimeSec) : 0;
  const baseAzimuthRad = spatial.azimuthDeg * DEG_TO_RAD;
  const baseElevationRad = spatial.elevationDeg * DEG_TO_RAD;
  const rx = spatial.radiusX;
  const rz = spatial.radiusZ;
  const spreadRad = spatial.spreadDeg * DEG_TO_RAD;

  if (spatial.mode === 'off') {
    const zero: readonly [number, number, number] = [0, 0, -rz];
    return {
      panScalar: 0,
      monoPos: zero,
      leftPos: pointOnEllipsoid(-spreadRad, 0, rx, rz),
      rightPos: pointOnEllipsoid(spreadRad, 0, rx, rz),
    };
  }

  const period = Math.max(1.25, spatial.periodSec);
  const cycle = (safeTime / period) * TAU + spatial.phaseRad;

  let azimuthRad: number;
  let elevationRad = baseElevationRad;
  let panScalar: number;

  if (spatial.mode === 'static') {
    azimuthRad = baseAzimuthRad;
    panScalar = Math.sin(azimuthRad) * spatial.depth;
  } else if (spatial.mode === 'orbit') {
    azimuthRad = baseAzimuthRad + cycle;
    panScalar = Math.sin(azimuthRad) * spatial.depth;
  } else if (spatial.mode === 'pendulum') {
    const swing = Math.sin(cycle) * (Math.PI * 0.5) * spatial.depth;
    azimuthRad = baseAzimuthRad + swing;
    panScalar = Math.sin(cycle) * spatial.depth;
  } else {
    // figure8：水平 8 字巡航 + 轻微纵深与仰角起伏
    azimuthRad = baseAzimuthRad + Math.sin(cycle) * (Math.PI * 0.72) * spatial.depth;
    elevationRad = baseElevationRad + Math.sin(cycle * 2) * (16 * DEG_TO_RAD) * spatial.depth;
    panScalar = Math.sin(cycle) * spatial.depth;
  }

  return {
    panScalar: Math.max(-1, Math.min(1, panScalar)),
    monoPos: pointOnEllipsoid(azimuthRad, elevationRad, rx, rz),
    leftPos: pointOnEllipsoid(azimuthRad - spreadRad, elevationRad, rx, rz),
    rightPos: pointOnEllipsoid(azimuthRad + spreadRad, elevationRad, rx, rz),
  };
};

/**
 * 纯函数：按成片墙钟时间 `outputTimeSec` 计算确定性 LFO 波形值（范围 [-1, 1]）。
 */
export const evaluateLfoValue = (mod: AudioDspModulationItem, outputTimeSec: number): number => {
  if (mod.enabled === false || mod.depth <= 0.001) return 0;
  const period = Math.max(0.15, mod.periodSec);
  const phase = (Math.max(0, outputTimeSec) / period) * TAU + mod.phaseRad;
  if (mod.waveform === 'triangle') {
    const norm = (((phase / TAU) % 1) + 1) % 1;
    return norm < 0.25 ? norm * 4 : norm < 0.75 ? 2 - norm * 4 : norm * 4 - 4;
  }
  return Math.sin(phase);
};
