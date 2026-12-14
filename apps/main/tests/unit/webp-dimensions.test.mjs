import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { parseWebpDimensions } from '../../dist/studios/music-visual/asset-manifest.js';

describe('WebP 容器头尺寸解析（parseWebpDimensions）', () => {
  it('正确解析真实画廊 VP8 / VP8X WebP 图片的宽高', () => {
    const bar = readFileSync(
      new URL('../../../renderer/src/assets/images/gallery/midnight-bar.webp', import.meta.url)
    );
    const barSize = parseWebpDimensions(bar);
    assert.deepEqual(barSize, { width: 2048, height: 1152 });

    const cafe = readFileSync(
      new URL('../../../renderer/src/assets/images/gallery/cafe.webp', import.meta.url)
    );
    const cafeSize = parseWebpDimensions(cafe);
    assert.deepEqual(cafeSize, { width: 1920, height: 1080 });
  });

  it('正确解析 VP8L 无损与 VP8X 扩展 WebP，并拒绝截断或非 WebP 数据', () => {
    const vp8l = new Uint8Array(30);
    vp8l.set(Buffer.from('RIFF\x16\x00\x00\x00WEBPVP8L\x0a\x00\x00\x00'));
    vp8l[20] = 0x2f;
    const packed = (640 - 1) | ((360 - 1) << 14);
    vp8l[21] = packed & 0xff;
    vp8l[22] = (packed >> 8) & 0xff;
    vp8l[23] = (packed >> 16) & 0xff;
    vp8l[24] = (packed >> 24) & 0xff;
    assert.deepEqual(parseWebpDimensions(vp8l), { width: 640, height: 360 });

    const vp8x = new Uint8Array(30);
    vp8x.set(Buffer.from('RIFF\x16\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00'));
    const w = 1280 - 1;
    const h = 720 - 1;
    vp8x[24] = w & 0xff;
    vp8x[25] = (w >> 8) & 0xff;
    vp8x[26] = (w >> 16) & 0xff;
    vp8x[27] = h & 0xff;
    vp8x[28] = (h >> 8) & 0xff;
    vp8x[29] = (h >> 16) & 0xff;
    assert.deepEqual(parseWebpDimensions(vp8x), { width: 1280, height: 720 });

    assert.equal(parseWebpDimensions(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
  });
});
