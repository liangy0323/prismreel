import { expect, it } from '@rstest/core';
import { MUSIC_VISUAL_FLAGSHIPS, MUSIC_VISUAL_FLAGSHIP_SHADER_IDS } from '@prismreel/shared';

import { createInspirationStage } from '../../src/data/music-inspirations';
import { createMusicToolExecutor } from '../../src/views/music-visual/domain/music-tool-executor';
import { toVisualScene } from '../../src/views/music-visual/domain/scene-reducer';

it('每席灵感的卡片、色板和导演工具选择映射到同一个旗舰', async () => {
  const initial = createInspirationStage('demo-silk-aurora', '极光');
  for (const shaderId of MUSIC_VISUAL_FLAGSHIP_SHADER_IDS) {
    const info = MUSIC_VISUAL_FLAGSHIPS[shaderId];
    const stage = createInspirationStage(info.demoId, info.label);
    expect(toVisualScene(stage).shaderId).toBe(shaderId);
    expect(stage.palette).toEqual(info.palette);
    expect(Object.values(stage.palette).every((hex) => /^#[a-f\d]{6}$/i.test(hex))).toBe(true);
    const executor = createMusicToolExecutor({
      base: initial,
      images: [],
      context: {},
      compile: { shader: () => ({ ok: true }), scene: async () => ({ ok: true }) },
      signal: new AbortController().signal,
    });
    const [result] = await executor.execute([
      { callId: crypto.randomUUID(), tool: 'set_builtin_stage', args: { shaderId } },
    ]);
    expect(result?.ok).toBe(true);
    expect(executor.draft.shaderId).toBe(stage.shaderId);
    expect(executor.draft.palette).toEqual(stage.palette);
  }
  expect(() => createInspirationStage('missing', '未知')).toThrow();
});

it('新旗舰舞台取代旧灵感，已保存的存量舞台仍可按原编号渲染且不向导演开放废弃编号', async () => {
  const stage = createInspirationStage('demo-starry-piano', '星空钢琴');
  expect(stage.shaderId).toBe('starry-piano-3d');
  expect(createInspirationStage('demo-coastal-sunset', '海边落日').shaderId).toBe('coastal-sunset');
  expect(createInspirationStage('demo-streetlamp-snow', '路灯初雪').shaderId).toBe('streetlamp-snow');
  expect(createInspirationStage('demo-jellyfish-3d', '蓝光水母馆').shaderId).toBe('jellyfish-3d');
  expect(createInspirationStage('demo-bamboo-rain', '竹影素伞').shaderId).toBe('bamboo-rain');
  for (const shaderId of ['summer-train', 'prism-wave-3d', 'moon-tide'] as const) {
    expect(() => createInspirationStage(MUSIC_VISUAL_FLAGSHIPS[shaderId].demoId, '旧场景')).toThrow();
    expect(toVisualScene({ ...stage, shaderId }).shaderId).toBe(shaderId);
    const executor = createMusicToolExecutor({
      base: stage,
      images: [],
      context: {},
      compile: { shader: () => ({ ok: true }), scene: async () => ({ ok: true }) },
      signal: new AbortController().signal,
    });
    const [result] = await executor.execute([
      { callId: crypto.randomUUID(), tool: 'set_builtin_stage', args: { shaderId } },
    ]);
    expect(result?.ok).toBe(false);
    expect(executor.draft.shaderId).toBe(stage.shaderId);
  }
});
