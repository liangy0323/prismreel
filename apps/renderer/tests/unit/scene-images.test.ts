import { expect, it } from '@rstest/core';
import { DEFAULT_MUSIC_VISUAL_SCENE, DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prismreel/shared';

import { createSceneImages } from '../../src/views/music-visual/domain/scene-images';
import type { ForegroundOverlayContext, ShaderTransitionSpec } from '../../src/types';

it('双图转场分别绑定前后素材，旧解码结果不会覆盖后一次切换', async () => {
  const scene = (assetId: string) => ({
    ...DEFAULT_MUSIC_VISUAL_SCENE,
    shaderId: 'image-backdrop' as const,
    backgroundImage: {
      ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
      fileName: assetId + '.png',
      width: 320,
      height: 180,
      assetId,
    },
  });
  let ready!: () => void;
  const slow = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const images = createSceneImages(async (id) => {
    if (id === 'old') await slow;
    return { src: id } as HTMLImageElement;
  });
  const stale = images.prepare(scene('old'), null);
  const transition: ShaderTransitionSpec = { progress: 0.5, style: 'crossfade', fromScene: scene('first') };
  const overlay: ForegroundOverlayContext = {
    trackTitle: '',
    artist: '',
    channelWatermark: '',
    enable8D: false,
    lyrics: [],
  };
  await images.prepare(scene('next'), transition);
  ready();
  await stale;
  expect(images.matches(scene('next'), transition)).toBe(true);
  images.bind(overlay, transition);
  expect(transition.fromBackgroundImage).toMatchObject({ src: 'first' });
  expect(overlay.backgroundImage).toMatchObject({ src: 'next' });
  await images.prepare(DEFAULT_MUSIC_VISUAL_SCENE, null);
  images.bind(overlay, null);
  expect(overlay.backgroundImage).toBeNull();
});
