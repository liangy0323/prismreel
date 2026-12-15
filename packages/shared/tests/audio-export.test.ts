import { expect, it } from '@rstest/core';

import {
  EXPORT_AUDIO_SAMPLE_RATE,
  EXPORT_AUDIO_WAV_BITS_PER_SAMPLE,
  estimateRenderedWavBytes,
  isIdentityAudioDsp,
  resolveAudioExportPlan,
  resolveExportAudioBitrate,
} from '../src/index';

it('isIdentityAudioDsp 严格按有效处理判定，而非仅看预设名', () => {
  expect(isIdentityAudioDsp({ preset: 'off', intensity: 0, playbackRate: 1 })).toBe(true);
  expect(isIdentityAudioDsp({ preset: '8d-orbit', intensity: 0, playbackRate: 1 })).toBe(true);
  expect(isIdentityAudioDsp({ preset: '8d-orbit', intensity: 0.72, playbackRate: 1 })).toBe(false);
  expect(isIdentityAudioDsp({ preset: 'off', intensity: 0, playbackRate: 0.86 })).toBe(false);
  expect(isIdentityAudioDsp({ preset: 'off', intensity: 0, playbackRate: 1, outputGainDb: 1.5 })).toBe(false);
  expect(isIdentityAudioDsp({ preset: 'off', intensity: 0, playbackRate: 1, hasActiveCustomDsp: true })).toBe(false);
});

it('统一估算 48 kHz / 24-bit 立体声 WAV 体积与各画质档位 AAC 码率', () => {
  expect(EXPORT_AUDIO_SAMPLE_RATE).toBe(48_000);
  expect(EXPORT_AUDIO_WAV_BITS_PER_SAMPLE).toBe(24);
  // 1 秒 48 kHz 立体声 24-bit = 44 + 48000 * 2 * 3 = 288044 字节
  expect(estimateRenderedWavBytes(1)).toBe(288_044);
  expect(estimateRenderedWavBytes(1, 48_000, 16)).toBe(192_044);
  expect(resolveExportAudioBitrate('standard')).toBe('256k');
  expect(resolveExportAudioBitrate('high')).toBe('320k');
  expect(resolveExportAudioBitrate('master')).toBe('320k');
});

it('resolveAudioExportPlan 完整覆盖六种音轨导出路由与策略 Y 阻断', () => {
  expect(
    resolveAudioExportPlan({
      hasAudio: false,
      hasDecodedBuffer: false,
      hasSourceAsset: false,
      isIdentity: true,
      outputDurationSec: 10,
    })
  ).toEqual({ kind: 'none' });

  // 原声且具备受控源文件时，即使已有解码缓冲也优先走 source-file 直读，跳过中间 WAV
  expect(
    resolveAudioExportPlan({
      hasAudio: true,
      hasDecodedBuffer: true,
      hasSourceAsset: true,
      isIdentity: true,
      outputDurationSec: 900,
    })
  ).toEqual({ kind: 'source-file' });

  // 原声但仅有内存解码缓冲时，走 rendered-wav 且 bypassDsp=true
  expect(
    resolveAudioExportPlan({
      hasAudio: true,
      hasDecodedBuffer: true,
      hasSourceAsset: false,
      isIdentity: true,
      outputDurationSec: 5,
    })
  ).toEqual({ kind: 'rendered-wav', bypassDsp: true, estimatedWavBytes: 44 + 5 * 48_000 * 6 });

  // 启用声场且具备解码缓冲时走统一离线处理图
  expect(
    resolveAudioExportPlan({
      hasAudio: true,
      hasDecodedBuffer: true,
      hasSourceAsset: true,
      isIdentity: false,
      outputDurationSec: 5,
    })
  ).toEqual({ kind: 'rendered-wav', bypassDsp: false, estimatedWavBytes: 44 + 5 * 48_000 * 6 });

  // 策略 Y：特殊封装未解码出 PCM 却要求声场时显式阻断，绝不用粗滤镜冒充
  const blockedDsp = resolveAudioExportPlan({
    hasAudio: true,
    hasDecodedBuffer: false,
    hasSourceAsset: true,
    isIdentity: false,
    outputDurationSec: 30,
  });
  expect(blockedDsp.kind).toBe('blocked');
  if (blockedDsp.kind === 'blocked') {
    expect(blockedDsp.code).toBe('DSP_REQUIRES_DECODED_PCM');
  }

  // 声明有音轨但来源全部缺失时显式阻断，禁止静默降级为无声
  const missing = resolveAudioExportPlan({
    hasAudio: true,
    hasDecodedBuffer: false,
    hasSourceAsset: false,
    isIdentity: true,
    outputDurationSec: 30,
  });
  expect(missing.kind).toBe('blocked');
  if (missing.kind === 'blocked') {
    expect(missing.code).toBe('AUDIO_MISSING');
  }

  // 超出单次渲染 WAV 上限时在入队前阻断
  const tooLong = resolveAudioExportPlan({
    hasAudio: true,
    hasDecodedBuffer: true,
    hasSourceAsset: true,
    isIdentity: false,
    outputDurationSec: 700,
  });
  expect(tooLong.kind).toBe('blocked');
  if (tooLong.kind === 'blocked') {
    expect(tooLong.code).toBe('WAV_SIZE_LIMIT_EXCEEDED');
  }
});
