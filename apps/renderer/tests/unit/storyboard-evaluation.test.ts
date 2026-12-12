import { expect, it } from '@rstest/core';
import { DEFAULT_MUSIC_VISUAL_SCENE } from '@prismreel/shared';
import type { MusicVisualScene } from '@prismreel/shared';
import { createStoryboardEvaluator } from '../../src/engine/storyboard/storyboard-engine';

it('同一分镜跨帧复用快照，编辑后保留新色板且不影响在途导出', () => {
  const scene: MusicVisualScene = {
    ...DEFAULT_MUSIC_VISUAL_SCENE,
    storyboard: {
      enabled: true,
      advisor: 'energy-director',
      sections: [
        {
          id: 'intro',
          kind: 'intro',
          label: '前奏',
          startSec: 0,
          endSec: 10,
          avgEnergy: 0.4,
          transition: 'crossfade',
          transitionSec: 0.3,
          scenePatch: { speed: 0.7 },
        },
      ],
    },
  };
  const sample = createStoryboardEvaluator(scene);
  const initial = sample(0).activeScene;
  expect(sample(4).activeScene).toBe(initial);
  const edited = createStoryboardEvaluator({ ...scene, palette: { ...scene.palette, c1: '#aabbcc' } });
  expect(edited(4).activeScene.palette.c1).toBe('#aabbcc');
  expect(initial.palette.c1).toBe(scene.palette.c1);
});
