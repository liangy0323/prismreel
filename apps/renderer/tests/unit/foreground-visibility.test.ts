import { afterEach, expect, it, rs } from '@rstest/core';
import type { MusicForegroundVisibility } from '@prismreel/shared';
import { createDefaultStageParams } from '../../src/data/music-inspirations';
import { createSilentAudioFrame } from '../../src/engine/audio/silent-frame';
import { ForegroundCanvasRenderer } from '../../src/engine/canvas2d/foreground-renderer';
import { applySectionPatchToScene } from '../../src/engine/storyboard/storyboard-engine';
import { toVisualScene } from '../../src/views/music-visual/domain/scene-reducer';

afterEach(() => {
  rs.unstubAllGlobals();
});

const render = (
  foreground?: MusicForegroundVisibility,
  { hideLyrics = false, hideCover = false, channelWatermark = '', enable8D = false } = {}
) => {
  rs.stubGlobal('HTMLImageElement', class {});
  const text: string[] = [];
  const drawImage = rs.fn();
  const progressBars: number[] = [];
  const gradient = () => ({ addColorStop: rs.fn() });
  const ctx = new Proxy(
    {
      drawImage,
      fillText: (value: string) => text.push(value),
      fillRect: (_x: number, _y: number, w: number, h: number) => {
        if (h === 2.4) progressBars.push(w);
      },
      measureText: () => ({ width: 24 }),
      createLinearGradient: gradient,
      createRadialGradient: gradient,
    },
    { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }
  );
  const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
  const stage = createDefaultStageParams({ title: '歌名', aspectRatio: '16:9' });
  stage.cover.enabled = !hideCover;
  stage.cover.assetId = 'cover';
  stage.cover.style = 'corner-badge';
  if (hideLyrics) stage.lyricStyle = 'hidden';
  stage.channelWatermark = channelWatermark;
  stage.audioFxPreset = enable8D ? '8d-orbit' : 'off';
  stage.foreground = foreground;
  const scene = applySectionPatchToScene(toVisualScene(stage), { speed: 1.3 });
  const audio = createSilentAudioFrame(12);
  const renderer = new ForegroundCanvasRenderer(canvas);
  renderer.renderFrame(
    2,
    audio,
    scene,
    {
      trackTitle: '歌名',
      artist: '歌手',
      coverImage: { width: 200, height: 200 } as HTMLCanvasElement,
      channelWatermark: stage.channelWatermark,
      enable8D,
      lyrics: [{ timeSec: 0, text: '歌词' }],
    },
    1280,
    720
  );
  return { text, drawImage, progressBars, scene, stage };
};

it('历史工程保持原样，关闭进度条会同时移除轨道和两端时间码', () => {
  const original = render();
  expect(original.progressBars).toHaveLength(2);
  expect(original.text).toEqual(expect.arrayContaining(['00:02', '00:12', '歌名', '歌手', '歌词']));
  const hidden = render({ progress: false });
  expect(hidden.progressBars).toHaveLength(0);
  expect(hidden.text).toEqual(original.text.filter((value) => !value.startsWith('00:')));
  expect(hidden.drawImage).toHaveBeenCalled();
});

it('曲名开关同时控制角标文字，歌词显隐复用歌词排版设置', () => {
  const output = render({ title: false }, { hideLyrics: true });
  expect(output.text).toEqual(['00:02', '00:12']);
  expect(output.drawImage).toHaveBeenCalled();
});

it('封面只由原有开关控制，关闭时保留素材且不再为导出解码', () => {
  const output = render({ title: false, progress: false }, { hideLyrics: true, hideCover: true });
  expect(output.scene.cover?.enabled).toBe(false);
  expect(output.stage.cover.assetId).toBe('cover');
  expect(output.drawImage).not.toHaveBeenCalled();
  expect(output.text).toEqual([]);
  expect(output.progressBars).toEqual([]);
});

it('频道文字和 8D 光轨可分别隐藏，不清除频道文字或关闭音效', () => {
  const options = { channelWatermark: '深夜电台', enable8D: true };
  const original = render(undefined, options);
  expect(original.text).toEqual(expect.arrayContaining(['深夜电台', 'L', 'R']));
  const plain = render({ watermark: false }, options);
  expect(plain.text).toEqual(original.text.filter((value) => value !== '深夜电台'));
  expect(plain.stage.channelWatermark).toBe(options.channelWatermark);
  const noRail = render({ spatialRail: false }, options);
  expect(noRail.text).toEqual(original.text.filter((value) => value !== 'L' && value !== 'R'));
  expect(noRail.stage.audioFxPreset).toBe('8d-orbit');
  const inactive = render({ spatialRail: true, watermark: true });
  expect(inactive.text).toEqual(render().text);
});

it('ForegroundCanvasRenderer.hasVisibleContent 准确识别全隐藏帧及分镜覆盖的黑胶与声场光轨', () => {
  const dummyCanvas = { getContext: () => ({}) } as unknown as HTMLCanvasElement;
  const renderer = new ForegroundCanvasRenderer(dummyCanvas);
  const stage = createDefaultStageParams({ title: '测试曲目', aspectRatio: '16:9' });
  stage.cover.enabled = false;
  stage.lyricStyle = 'hidden';
  stage.enableSoundRail = false;
  stage.foreground = { title: false, progress: false, watermark: false, spatialRail: false };

  const baseScene = toVisualScene(stage);
  const emptyOverlay = {
    trackTitle: '测试曲目',
    artist: '歌手',
    channelWatermark: '电台',
    enable8D: false,
    lyrics: [],
  };

  // 全隐藏 + minimal-cinema 确认为空，允许导出跳过前景绘制与纹理上传
  expect(renderer.hasVisibleContent(baseScene, emptyOverlay)).toBe(false);

  // 分镜段落覆盖 foregroundMode 为 vinyl-disc 或 sound-rail 时必须判定为非空，绝不漏绘
  const vinylScene = applySectionPatchToScene(baseScene, { foregroundMode: 'vinyl-disc' });
  const railScene = applySectionPatchToScene(baseScene, { foregroundMode: 'sound-rail' });
  expect(renderer.hasVisibleContent(vinylScene, emptyOverlay)).toBe(true);
  expect(renderer.hasVisibleContent(railScene, emptyOverlay)).toBe(true);

  // 切回 minimal-cinema 且前景全隐藏后应再次判空
  const hiddenAgain = applySectionPatchToScene(baseScene, { foregroundMode: 'minimal-cinema' });
  expect(renderer.hasVisibleContent(hiddenAgain, emptyOverlay)).toBe(false);
});
