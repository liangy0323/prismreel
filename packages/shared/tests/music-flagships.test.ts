import { expect, it } from '@rstest/core';
import { MUSIC_VISUAL_FLAGSHIP_SHADER_IDS, MUSIC_VISUAL_FLAGSHIPS, MUSIC_VISUAL_SHADER_IDS } from '../src';

/**
 * 旗舰条目与原来的八套流派共用持久化白名单，极光只注册一次。
 */
it('旗舰舞台的卡片 ID 唯一，仍可持久化已下架的旧工程', () => {
  expect(MUSIC_VISUAL_FLAGSHIP_SHADER_IDS).toEqual([
    'vinyl-turntable-3d',
    'starry-piano-3d',
    'dj-stage-3d',
    'jiangnan-rain',
    'prism-aurora',
    'coastal-sunset',
    'ragdoll-piano',
    'rain-alley',
    'streetlamp-snow',
    'jellyfish-3d',
    'bamboo-rain',
  ]);
  const ids = MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.map((id) => MUSIC_VISUAL_FLAGSHIPS[id].demoId);
  expect(new Set(ids).size).toBe(MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.length);
  for (const id of [
    ...MUSIC_VISUAL_FLAGSHIP_SHADER_IDS,
    'summer-train',
    'cassette-deck-3d',
    'ink-landscape',
    'prism-wave-3d',
    'moon-tide',
  ])
    expect(MUSIC_VISUAL_SHADER_IDS.filter((key) => key === id)).toHaveLength(1);
});
