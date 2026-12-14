import { expect, it } from '@rstest/core';
import { MUSIC_VISUAL_FLAGSHIPS, MUSIC_VISUAL_FLAGSHIP_SHADER_IDS } from '@prismreel/shared';

import { getArtworkPosition } from '../../src/data/music-inspirations';
import { INSPIRATION_DEMO_LIST } from '../../src/data/showcase';
import { getModelBaseUrlError, isCreativeModelReady } from '../../src/utils/modules/model';

it('首页 24 席灵感画廊包含 8 席有效动态舞台与 16 席带示范词的电影原画', () => {
  expect(INSPIRATION_DEMO_LIST).toHaveLength(24);
  const stages = INSPIRATION_DEMO_LIST.filter((item) => item.kind === 'stage');
  const artworks = INSPIRATION_DEMO_LIST.filter((item) => item.kind === 'artwork');
  expect(stages).toHaveLength(8);
  expect(artworks).toHaveLength(16);
  expect(new Set(INSPIRATION_DEMO_LIST.map((item) => item.id)).size).toBe(24);

  const validDemoIds = new Set<string>(MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.map((id) => MUSIC_VISUAL_FLAGSHIPS[id].demoId));
  for (const item of stages) {
    expect(validDemoIds.has(item.id)).toBe(true);
    expect(item.directorNote?.trim().length).toBeGreaterThan(0);
  }
  for (const item of artworks) {
    expect(item.prompt?.trim().length).toBeGreaterThan(0);
    expect(item.artworkFocus?.sourceRatio).toBeCloseTo(16 / 9, 4);
    expect(getArtworkPosition(item, 9 / 16)).toMatch(/^\d+(\.\d+)?% 50%$/);
  }
});

it('创作模型门禁校验合法接口地址与密钥状态', () => {
  expect(getModelBaseUrlError('https://api.deepseek.com/v1')).toBe('');
  expect(getModelBaseUrlError('https://user:pass@api.example.com/v1')).not.toBe('');
  expect(getModelBaseUrlError('https://api.example.com/v1?api_key=abc')).not.toBe('');

  expect(
    isCreativeModelReady({
      id: 'm1',
      name: 'Ollama',
      provider: 'ollama',
      baseUrl: 'http://127.0.0.1:11434/v1',
      modelId: 'qwen2.5:14b',
      hasApiKey: false,
      apiKeyHint: '',
      isDefault: true,
      createdAt: 1,
      updatedAt: 1,
    })
  ).toBe(true);

  expect(
    isCreativeModelReady({
      id: 'm2',
      name: 'DeepSeek',
      provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      modelId: 'deepseek-chat',
      hasApiKey: false,
      apiKeyHint: '',
      isDefault: true,
      createdAt: 1,
      updatedAt: 1,
    })
  ).toBe(false);
});
