import { expect, it } from '@rstest/core';

import {
  applyAudioDspPatch,
  createAudioDspForRecipe,
  createNeutralAudioDsp,
  isIdentityAudioDsp,
  outputTimeToSourceTime,
  resolveAudioTiming,
  resolveEffectiveAudioDsp,
  sourceTimeToOutputTime,
  summarizeActiveAudioModules,
  validateAudioDsp,
} from '../src/index';

it('支持未预设组合与跨轮局部修改（1.15x 加速 + 10s 环绕 + 雨声 + 人声提亮 -> 下轮仅恢复原速与混响减半）', () => {
  const neutral = createNeutralAudioDsp();
  expect(isIdentityAudioDsp({ spec: neutral })).toBe(true);

  const turn1 = applyAudioDspPatch(neutral, {
    preset: '8d-orbit',
    intensity: 0.72,
    playbackRate: 1.15,
    patch: {
      spatial: { periodSec: 10 },
      eq: {
        add: [{ id: 'presence', type: 'peaking', freqHz: 3200, gainDb: 1.8, q: 1.1 }],
      },
      ambience: {
        add: [
          {
            id: 'rain',
            kind: 'rain-window',
            levelDb: -26,
            lowCutHz: 180,
            highCutHz: 9000,
            stereoWidth: 0.9,
            seed: 2026,
          },
        ],
      },
    },
  });

  expect(isIdentityAudioDsp({ spec: turn1 })).toBe(false);
  expect(turn1.customized).toBe(true);
  expect(turn1.time.playbackRate).toBe(1.15);
  expect(turn1.spatial.periodSec).toBe(10);
  expect(turn1.eq.some((b) => b.id === 'presence' && b.gainDb === 1.8)).toBe(true);
  expect(turn1.ambience.some((a) => a.id === 'rain' && a.kind === 'rain-window')).toBe(true);

  // 双时钟验收例：裁剪 30~99s，1.15x -> 成片 60s（6 圈 10s 环绕），源时间 53s 歌词位于成片 20s
  const timing1 = resolveAudioTiming(30, 99, turn1.time.playbackRate);
  expect(timing1.outputDurationSec).toBeCloseTo(60, 6);
  expect(timing1.outputDurationSec / turn1.spatial.periodSec).toBeCloseTo(6, 6);
  expect(sourceTimeToOutputTime(53, 30, turn1.time.playbackRate)).toBeCloseTo(20, 6);
  expect(outputTimeToSourceTime(20, 30, turn1.time.playbackRate)).toBeCloseTo(53, 6);

  // 下一轮仅恢复原速并把混响减半，保留环绕周期、EQ 和雨声
  const prevWet = turn1.reverb.wetMix;
  const turn2 = applyAudioDspPatch(turn1, {
    playbackRate: 1,
    patch: {
      reverb: { wetMix: Math.round((prevWet / 2) * 1000) / 1000 },
      eq: { update: [{ id: 'presence', gainDb: 2.4 }] },
    },
  });

  const timing2 = resolveAudioTiming(30, 99, turn2.time.playbackRate);
  expect(timing2.outputDurationSec).toBeCloseTo(69, 6);
  expect(turn2.spatial.periodSec).toBe(10);
  expect(turn2.reverb.wetMix).toBeCloseTo(prevWet / 2, 3);
  expect(turn2.eq.find((b) => b.id === 'presence')?.gainDb).toBe(2.4);
  expect(turn2.eq.find((b) => b.id === 'presence')?.freqHz).toBe(3200);
  expect(turn2.ambience.find((a) => a.id === 'rain')?.kind).toBe('rain-window');
  expect(summarizeActiveAudioModules(turn2).length).toBeGreaterThanOrEqual(3);
});

it('严格拦截互斥操作、缺失 ID 隐式新增、未知版本与悬空调制引用', () => {
  const base = createAudioDspForRecipe('8d-orbit', 0.7);
  expect(() => applyAudioDspPatch(base, { reset: true, preset: 'concert-hall' })).toThrow(/互斥/);
  expect(() =>
    applyAudioDspPatch(base, {
      patch: { eq: { update: [{ id: 'not-exist', gainDb: 2 }] } },
    })
  ).toThrow(/不存在 ID/);

  const unknownVersion = { ...base, version: 2 };
  expect(validateAudioDsp(unknownVersion).some((i) => i.field === 'version')).toBe(true);

  const danglingMod = {
    ...base,
    modulation: [
      {
        id: 'lfo-1',
        target: 'eq.freq',
        targetId: 'missing-band',
        waveform: 'sine',
        periodSec: 4,
        depth: 0.5,
        phaseRad: 0,
      },
    ],
  };
  expect(validateAudioDsp(danglingMod).some((i) => i.field.includes('targetId'))).toBe(true);

  const badFeedback = { ...base, delay: { ...base.delay, enabled: true, feedback: 0.99 } };
  expect(validateAudioDsp(badFeedback).some((i) => i.field === 'delay.feedback')).toBe(true);
});

it('旧工程缺少 audioDsp 时按历史字段无损推导，且强度缩放保留自定义追加模块', () => {
  const legacy = resolveEffectiveAudioDsp({
    audioFxPreset: 'slowed-reverb',
    audioFxIntensity: 0.72,
    playbackRate: 0.86,
  });
  expect(legacy.recipe).toBe('slowed-reverb');
  expect(legacy.time.playbackRate).toBe(0.86);
  expect(legacy.reverb.enabled).toBe(true);

  const customized = applyAudioDspPatch(legacy, {
    patch: {
      ambience: {
        add: [
          {
            id: 'night-rain',
            kind: 'rain-window',
            levelDb: -28,
            lowCutHz: 150,
            highCutHz: 8500,
            stereoWidth: 0.8,
            seed: 42,
          },
        ],
      },
    },
  });
  const scaled = applyAudioDspPatch(customized, { intensity: 0.4 });
  expect(scaled.intensity).toBe(0.4);
  expect(scaled.ambience.some((a) => a.id === 'night-rain')).toBe(true);
});
