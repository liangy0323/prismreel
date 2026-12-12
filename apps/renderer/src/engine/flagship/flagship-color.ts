import type { Color } from 'three';
/**
 * 以定稿材质为中心平滑映射主题色偏移，将每个通道限定在显示色域内。
 */
export const tintFlagshipColor = (target: Color, original: Color, baseline: Color): void => {
  for (const k of ['r', 'g', 'b'] as const) {
    const delta = target[k] - baseline[k];
    target[k] = Math.max(0, Math.min(1, original[k] + delta * (delta > 0 ? 1 - original[k] : original[k])));
  }
};
