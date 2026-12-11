import type { AspectRatio } from '@prismreel/shared';

import type { StageRenderResolution } from '@/types';

/**
 * 按画幅比例推导 WebGL2 背景与 HiDPI 前景的标准预览分辨率
 *
 * @param aspectRatio 当前场景画幅比例
 * @param devicePixelRatio 宿主设备像素比，默认 2
 */
export const resolveStageResolution = (aspectRatio: AspectRatio, devicePixelRatio = 2): StageRenderResolution => {
  const pixelRatio = Math.min(Math.max(Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1, 1), 2);

  if (aspectRatio === '9:16') {
    return {
      bgWidth: 540,
      bgHeight: 960,
      fgWidth: 540,
      fgHeight: 960,
      pixelRatio,
    };
  }

  if (aspectRatio === '1:1') {
    return {
      bgWidth: 720,
      bgHeight: 720,
      fgWidth: 720,
      fgHeight: 720,
      pixelRatio,
    };
  }

  return {
    bgWidth: 960,
    bgHeight: 540,
    fgWidth: 960,
    fgHeight: 540,
    pixelRatio,
  };
};
