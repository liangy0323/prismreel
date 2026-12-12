import { expect, it } from '@rstest/core';
import { MUSIC_VISUAL_FLAGSHIPS, MUSIC_VISUAL_FLAGSHIP_SHADER_IDS } from '@prismreel/shared';
import { createInspirationStage } from '../../src/data/music-inspirations';
import { reviewStageActions } from '../../src/views/music-visual/domain/action-executor';
import { toVisualScene } from '../../src/views/music-visual/domain/scene-reducer';

it('每席灵感的卡片、色板和导演工具选择映射到同一个旗舰', async () => {
  const initial = createInspirationStage('demo-silk-aurora', '极光');
  for (const shaderId of MUSIC_VISUAL_FLAGSHIP_SHADER_IDS) {
    const info = MUSIC_VISUAL_FLAGSHIPS[shaderId];
    const stage = createInspirationStage(info.demoId, info.label);
    expect(toVisualScene(stage).shaderId).toBe(shaderId);
    expect(stage.palette).toEqual(info.palette);
    expect(Object.values(stage.palette).every((hex) => /^#[a-f\d]{6}$/i.test(hex))).toBe(true);
    const result = await reviewStageActions(
      { replyText: '', actions: [{ tool: 'set_shader', args: { shaderId } }] },
      initial,
      { shader: () => ({ ok: true }), scene: async () => ({ ok: true }) }
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.draft.shaderId).toBe(stage.shaderId);
    expect(result.draft.palette).toEqual(stage.palette);
  }
  expect(() => createInspirationStage('missing', '未知')).toThrow();
});

it('星夜钢琴和夏日列车取代旧灵感，已保存的舞台仍可按原编号渲染', async () => {
  const stage = createInspirationStage('demo-starry-piano', '3D 星夜钢琴');
  expect(stage.shaderId).toBe('starry-piano-3d');
  expect(createInspirationStage('demo-summer-train', '夏日列车').shaderId).toBe('summer-train');
  for (const shaderId of ['prism-wave-3d', 'moon-tide'] as const) {
    expect(() => createInspirationStage(MUSIC_VISUAL_FLAGSHIPS[shaderId].demoId, '旧场景')).toThrow();
    expect(toVisualScene({ ...stage, shaderId }).shaderId).toBe(shaderId);
    const result = await reviewStageActions(
      { replyText: '', actions: [{ tool: 'set_shader', args: { shaderId } }] },
      stage,
      { shader: () => ({ ok: true }), scene: async () => ({ ok: true }) }
    );
    expect(result.diagnostics).toHaveLength(1);
    expect(result.draft.shaderId).toBe(stage.shaderId);
  }
});
