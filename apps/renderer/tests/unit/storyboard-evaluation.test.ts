import { expect, it } from '@rstest/core';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, DEFAULT_MUSIC_VISUAL_SCENE } from '@prismreel/shared';
import type { MusicVisualBackgroundImage, MusicVisualScene } from '@prismreel/shared';

import {
  createStoryboardEvaluator,
  evaluateStoryboardAtTime,
  resolveStoryboardTiming,
} from '../../src/engine/storyboard/storyboard-engine';

const img = (assetId: string): MusicVisualBackgroundImage => ({
  ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  assetId,
  fileName: assetId + '.jpg',
  width: 1920,
  height: 1080,
});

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

it('三张图循环轮播（A→B→C→A）：首帧直出、周期回绕与末段到首段无缝转场', () => {
  const scene: MusicVisualScene = {
    ...DEFAULT_MUSIC_VISUAL_SCENE,
    shaderId: 'image-backdrop',
    backgroundImage: img('A'),
    storyboard: {
      enabled: true,
      loop: true,
      mode: 'image-cinema',
      advisor: 'ai-director',
      imageAssets: [img('A'), img('B'), img('C')],
      sections: [
        {
          id: 's1',
          kind: 'verse',
          label: '图1',
          startSec: 0,
          endSec: 4,
          avgEnergy: 0,
          transition: 'crossfade',
          transitionSec: 0.6,
          scenePatch: { shaderId: 'image-backdrop', backgroundImagePatch: { assetId: 'A' } },
        },
        {
          id: 's2',
          kind: 'verse',
          label: '图2',
          startSec: 4,
          endSec: 8,
          avgEnergy: 0,
          transition: 'crossfade',
          transitionSec: 0.6,
          scenePatch: { shaderId: 'image-backdrop', backgroundImagePatch: { assetId: 'B' } },
        },
        {
          id: 's3',
          kind: 'verse',
          label: '图3',
          startSec: 8,
          endSec: 12,
          avgEnergy: 0,
          transition: 'crossfade',
          transitionSec: 0.6,
          scenePatch: { shaderId: 'image-backdrop', backgroundImagePatch: { assetId: 'C' } },
        },
      ],
    },
  };
  const evalAt = createStoryboardEvaluator(scene);

  // 首圈首帧直出：不触发入场转场
  const f0 = evalAt(0);
  expect(f0.activeScene.backgroundImage?.assetId).toBe('A');
  expect(f0.transition).toBeNull();

  // 首圈各段稳定帧
  expect(evalAt(1).activeScene.backgroundImage?.assetId).toBe('A');
  expect(evalAt(5).activeScene.backgroundImage?.assetId).toBe('B');
  expect(evalAt(9).activeScene.backgroundImage?.assetId).toBe('C');

  // 第二圈边界（12.3s）：末段 C → 首段 A 平滑转场！
  const loopEdge = evalAt(12.3);
  expect(loopEdge.activeScene.backgroundImage?.assetId).toBe('A');
  expect(loopEdge.transition?.fromScene.backgroundImage?.assetId).toBe('C');
  expect(loopEdge.transition?.progress).toBeCloseTo(0.5, 2);

  // 多圈之后确定性采样：13s→A、17s→B、21s→C、25s→A
  expect(evalAt(13).activeScene.backgroundImage?.assetId).toBe('A');
  expect(evalAt(17).activeScene.backgroundImage?.assetId).toBe('B');
  expect(evalAt(21).activeScene.backgroundImage?.assetId).toBe('C');
  expect(evalAt(25).activeScene.backgroundImage?.assetId).toBe('A');
  expect(resolveStoryboardTiming(scene.storyboard, 25)).toMatchObject({ activeIndex: 0, cycleIndex: 2 });
});

it('支持 A→B→A 复播、不等时长、非零起点及旧工程无 loop 停留末段兼容', () => {
  const nonLoopScene: MusicVisualScene = {
    ...DEFAULT_MUSIC_VISUAL_SCENE,
    shaderId: 'image-backdrop',
    backgroundImage: img('A'),
    storyboard: {
      enabled: true,
      advisor: 'ai-director',
      imageAssets: [img('A'), img('B')],
      sections: [
        {
          id: 'p1',
          kind: 'intro',
          label: '段1',
          startSec: 10,
          endSec: 13,
          avgEnergy: 0,
          transition: 'crossfade',
          transitionSec: 0.5,
          scenePatch: { shaderId: 'image-backdrop', backgroundImagePatch: { assetId: 'A' } },
        },
        {
          id: 'p2',
          kind: 'verse',
          label: '段2',
          startSec: 13,
          endSec: 18,
          avgEnergy: 0,
          transition: 'beat-flash',
          transitionSec: 0.5,
          scenePatch: { shaderId: 'image-backdrop', backgroundImagePatch: { assetId: 'B' } },
        },
        {
          id: 'p3',
          kind: 'chorus',
          label: '段3',
          startSec: 18,
          endSec: 20,
          avgEnergy: 0,
          transition: 'zoom-cut',
          transitionSec: 0.5,
          scenePatch: { shaderId: 'image-backdrop', backgroundImagePatch: { assetId: 'A' } },
        },
      ],
    },
  };
  // 无 loop 字段：超出 20s 停留于末段 p3（A）
  expect(evaluateStoryboardAtTime(nonLoopScene, 25).activeSection?.id).toBe('p3');
  expect(evaluateStoryboardAtTime(nonLoopScene, 25).activeScene.backgroundImage?.assetId).toBe('A');

  // 开启 loop（非零起点 10s，周期 10s）：24s 对应局部 14s（段2 -> B）
  const loopScene: MusicVisualScene = {
    ...nonLoopScene,
    storyboard: { ...nonLoopScene.storyboard!, loop: true },
  };
  expect(evaluateStoryboardAtTime(loopScene, 24).activeSection?.id).toBe('p2');
  expect(evaluateStoryboardAtTime(loopScene, 24).activeScene.backgroundImage?.assetId).toBe('B');
});

it('支持内置旗舰舞台与受控图片段混编分镜，不因底图存在而强盖内置段', () => {
  const mixed: MusicVisualScene = {
    ...DEFAULT_MUSIC_VISUAL_SCENE,
    shaderId: 'image-backdrop',
    backgroundImage: img('A'),
    storyboard: {
      enabled: true,
      loop: false,
      advisor: 'ai-director',
      imageAssets: [img('A'), img('B')],
      sections: [
        {
          id: 'intro',
          kind: 'intro',
          label: '前奏江南',
          startSec: 0,
          endSec: 10,
          avgEnergy: 0,
          transition: 'crossfade',
          transitionSec: 0.7,
          scenePatch: { shaderId: 'jiangnan-rain' },
        },
        {
          id: 'verse',
          kind: 'verse',
          label: '主歌图A',
          startSec: 10,
          endSec: 20,
          avgEnergy: 0,
          transition: 'crossfade',
          transitionSec: 0.7,
          scenePatch: { shaderId: 'image-backdrop', backgroundImagePatch: { assetId: 'A', fitMode: 'cover' } },
        },
        {
          id: 'chorus',
          kind: 'chorus',
          label: '副歌钢琴',
          startSec: 20,
          endSec: 30,
          avgEnergy: 0,
          transition: 'zoom-cut',
          transitionSec: 0.7,
          scenePatch: { shaderId: 'starry-piano-3d' },
        },
      ],
    },
  };
  const evalAt = createStoryboardEvaluator(mixed);
  expect(evalAt(3).activeScene.shaderId).toBe('jiangnan-rain');
  expect(evalAt(3).activeScene.backgroundImage).toBeUndefined();
  expect(evalAt(15).activeScene.shaderId).toBe('image-backdrop');
  expect(evalAt(15).activeScene.backgroundImage).toMatchObject({ assetId: 'A', fitMode: 'cover' });
  expect(evalAt(25).activeScene.shaderId).toBe('starry-piano-3d');
});
