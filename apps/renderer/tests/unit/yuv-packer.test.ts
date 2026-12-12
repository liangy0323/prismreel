import { expect, it } from '@rstest/core';
import { computeYuv420PackDimensions } from '../../src/engine/export/yuv-packer';
import { resolveExportDimensions } from '../../src/engine/render-dimensions';

it('打包 I420 三平面的 RGBA 读回总字节数与 FFmpeg 原始帧大小一致', () => {
  for (const ratio of ['16:9', '9:16', '1:1'] as const) {
    for (const resolution of ['720p', '1080p'] as const) {
      const { width, height } = resolveExportDimensions(ratio, resolution);
      const dims = computeYuv420PackDimensions(width, height);
      expect(dims?.byteLength).toBe(width * height * 1.5);
      expect(dims!.packWidth * dims!.packHeight * 4).toBe(dims!.byteLength);
    }
  }
});

it('未对齐尺寸和非法尺寸返回 RGBA 回退信号', () => {
  for (const pair of [
    [1278, 720],
    [1280, 718],
    [1279, 719],
    [0, 0],
    [Number.NaN, 720],
  ]) {
    expect(computeYuv420PackDimensions(pair[0]!, pair[1]!)).toBeNull();
  }
});
