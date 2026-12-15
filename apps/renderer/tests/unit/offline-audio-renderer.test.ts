import { expect, it } from '@rstest/core';
import { encodePcmChannelsToWav, renderOfflineMusicAudioWav } from '../../src/engine/audio/offline-audio-renderer';

const readInt24Le = (bytes: Uint8Array, offset: number): number => {
  const raw = bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16);
  return raw >= 0x800000 ? raw - 0x1000000 : raw;
};

it('默认编码左右声道交错 24-bit PCM，清洗非有限数并保持标准 44 字节 RIFF WAV 头', () => {
  const bytes = encodePcmChannelsToWav(
    new Float32Array([-1, Number.NaN, 0]),
    new Float32Array([0.5, Number.POSITIVE_INFINITY, 1]),
    48_000
  );
  const view = new DataView(bytes.buffer);
  const tag = (start: number, size: number) => String.fromCharCode(...bytes.slice(start, start + size));
  expect(tag(0, 4)).toBe('RIFF');
  expect(tag(8, 4)).toBe('WAVE');
  expect(tag(36, 4)).toBe('data');
  expect(view.getUint32(4, true)).toBe(bytes.byteLength - 8);
  expect(view.getUint16(22, true)).toBe(2);
  expect(view.getUint32(24, true)).toBe(48_000);
  expect(view.getUint16(32, true)).toBe(6);
  expect(view.getUint16(34, true)).toBe(24);
  expect(view.getUint32(40, true)).toBe(18);
  expect([
    readInt24Le(bytes, 44),
    readInt24Le(bytes, 47),
    readInt24Le(bytes, 50),
    readInt24Le(bytes, 53),
    readInt24Le(bytes, 56),
    readInt24Le(bytes, 59),
  ]).toEqual([-8388608, 4194304, 0, 0, 0, 8388607]);
});

it('兼容显式编码 16-bit Little-Endian 立体声 PCM WAV', () => {
  const bytes = encodePcmChannelsToWav(new Float32Array([-1, 0]), new Float32Array([0.5, 1]), 8000, 16);
  const view = new DataView(bytes.buffer);
  expect(view.getUint16(32, true)).toBe(4);
  expect(view.getUint16(34, true)).toBe(16);
  expect(Array.from({ length: 4 }, (_, index) => view.getInt16(44 + index * 2, true))).toEqual([
    -32768, 16384, 0, 32767,
  ]);
});

it('长音轨按 48 kHz / 24-bit 超过 160 MiB 时在申请离线缓冲前拒绝', async () => {
  await expect(
    renderOfflineMusicAudioWav({
      sourceBuffer: { duration: 700 } as AudioBuffer,
      fxPreset: '8d-orbit',
      fxIntensity: 0.72,
      trim: { startSec: 0, endSec: 700, fadeInSec: 0, fadeOutSec: 0 },
    })
  ).rejects.toThrow('160 MiB');
});
