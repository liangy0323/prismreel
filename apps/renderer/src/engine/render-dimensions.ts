import type { AspectRatio, ExportResolutionPreset } from '@prismreel/shared';

import type { ExportCanvasDimensions, StageRenderResolution } from '@/types';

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

/**
 * 根据画幅比例与分辨率档位计算像素级对齐的导出双层尺寸
 *
 * @param aspectRatio 当前场景画幅比例
 * @param resolution 导出分辨率档位（720p 或 1080p）
 */
export const resolveExportDimensions = (
  aspectRatio: AspectRatio,
  resolution: ExportResolutionPreset = '1080p'
): ExportCanvasDimensions => {
  const is720p = resolution === '720p';

  if (aspectRatio === '9:16') {
    const width = is720p ? 720 : 1080;
    const height = is720p ? 1280 : 1920;
    return {
      width,
      height,
      logicalWidth: 540,
      logicalHeight: 960,
      pixelRatio: width / 540,
    };
  }

  if (aspectRatio === '1:1') {
    const size = is720p ? 720 : 1080;
    return {
      width: size,
      height: size,
      logicalWidth: 720,
      logicalHeight: 720,
      pixelRatio: size / 720,
    };
  }

  const width = is720p ? 1280 : 1920;
  const height = is720p ? 720 : 1080;
  return {
    width,
    height,
    logicalWidth: 960,
    logicalHeight: 540,
    pixelRatio: width / 960,
  };
};
