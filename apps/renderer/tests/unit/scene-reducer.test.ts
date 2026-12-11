import { expect, it } from '@rstest/core';
import { reduceStage, toVisualScene } from '../../src/views/music-visual/domain/scene-reducer';
import { seed } from '../fixtures/music-stage';

it('手动调整与导演提交均投影到同一渲染快照', () => {
  const original = seed();
  const edited = reduceStage(original, { aspectRatio: '9:16', exposure: 18, enableSoundRail: true });
  expect(toVisualScene(edited)).toMatchObject({ aspectRatio: '9:16', exposure: 18, foregroundMode: 'sound-rail' });
  expect(original.aspectRatio).toBe('16:9');
});
