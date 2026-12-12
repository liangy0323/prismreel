import { expect, it } from '@rstest/core';
import { MUSIC_VISUAL_FLAGSHIP_SHADER_IDS, MUSIC_VISUAL_FLAGSHIPS, MUSIC_VISUAL_SHADER_IDS } from '../src';

/**
 * 旗舰条目与原来的八套流派共用持久化白名单，极光只注册一次。
 */
it('五席旗舰与历史水墨标识均可持久化，卡片 ID 唯一', () => {
  expect(MUSIC_VISUAL_FLAGSHIP_SHADER_IDS).toEqual([
    'vinyl-turntable-3d',
    'prism-aurora',
    'prism-wave-3d',
    'jiangnan-rain',
    'cassette-deck-3d',
  ]);
  const ids = MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.map((id) => MUSIC_VISUAL_FLAGSHIPS[id].demoId);
  expect(new Set(ids).size).toBe(5);
  for (const id of [...MUSIC_VISUAL_FLAGSHIP_SHADER_IDS, 'ink-landscape'])
    expect(MUSIC_VISUAL_SHADER_IDS.filter((key) => key === id)).toHaveLength(1);
});
