import { expect, it } from '@rstest/core';
import { encodePcmChannelsToWav, renderOfflineMusicAudioWav } from '../../src/engine/audio/offline-audio-renderer';

it('编码左右声道交错 16-bit PCM，RIFF 尺寸包含标准 44 字节 WAV 头', () => {
  const bytes = encodePcmChannelsToWav(new Float32Array([-1, 0]), new Float32Array([0.5, 1]), 8000);
  const view = new DataView(bytes.buffer);
  const tag = (start: number, size: number) => String.fromCharCode(...bytes.slice(start, start + size));
  expect(tag(0, 4)).toBe('RIFF');
  expect(tag(8, 4)).toBe('WAVE');
  expect(tag(36, 4)).toBe('data');
  expect(view.getUint32(4, true)).toBe(bytes.byteLength - 8);
  expect(view.getUint16(22, true)).toBe(2);
  expect(view.getUint32(24, true)).toBe(8000);
  expect(Array.from({ length: 4 }, (_, index) => view.getInt16(44 + index * 2, true))).toEqual([
    -32768, 16384, 0, 32767,
  ]);
});

it('长音轨超过 160 MiB 时在申请离线缓冲前拒绝', async () => {
  await expect(
    renderOfflineMusicAudioWav({
      sourceBuffer: { duration: 1200 } as AudioBuffer,
      fxPreset: 'off',
      trim: { startSec: 0, endSec: 1200, fadeInSec: 0, fadeOutSec: 0 },
    })
  ).rejects.toThrow('160 MiB');
});
