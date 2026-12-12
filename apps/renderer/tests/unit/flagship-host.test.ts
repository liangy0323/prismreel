import { expect, it, rs } from '@rstest/core';
import { DEFAULT_MUSIC_VISUAL_SCENE } from '@prismreel/shared';
import { configureFlagshipColorOutput } from '../../src/engine/flagship/three-output';
import { ACESFilmicToneMapping, SRGBColorSpace, type WebGLRenderer } from 'three';
import { FlagshipSceneHost } from '../../src/engine/flagship/flagship-host';
import type { FlagshipConstructor } from '../../src/engine/flagship/flagship-loader';
import type { FlagshipRenderer, FlagshipSceneId } from '../../src/engine/flagship/types';

const audio = { bass: 0.36, mid: 0.28, high: 0.22, beat: 0.2, pan: -0.24 };
const canvas = {} as HTMLCanvasElement;

const makeRenderer = (sceneId: FlagshipSceneId, isSupported = true) => {
  const renderAt = rs.fn<FlagshipRenderer['renderAt']>();
  const dispose = rs.fn();
  class Renderer {
    readonly isSupported = isSupported;
    readonly sceneId = sceneId;
    readonly renderAt = renderAt;
    readonly dispose = dispose;
    readonly captureFrame = () => null;
  }
  return { Renderer, renderAt, dispose };
};

it('预热同一槽位仅实例化一次，帧参数与音轨直通，切换后释放旧资源', async () => {
  const vinyl = makeRenderer('vinyl-turntable-3d');
  const wave = makeRenderer('prism-wave-3d');
  const createCanvas = rs.fn(() => canvas);
  const load = rs.fn(async (id: FlagshipSceneId) => (id === 'vinyl-turntable-3d' ? vinyl.Renderer : wave.Renderer));
  const host = new FlagshipSceneHost(load, createCanvas);
  const scene = { ...DEFAULT_MUSIC_VISUAL_SCENE, shaderId: 'vinyl-turntable-3d' as const, exposure: 4, vignette: 27 };
  const pending = host.prepare(scene.shaderId);
  expect(host.prepare(scene.shaderId)).toBe(pending);
  expect(host.renderAt(scene, 0, audio, 1280, 720)).toBeNull();
  await pending;
  expect(host.renderAt(scene, 0, audio, 1280, 720)).toBe(canvas);
  expect(vinyl.renderAt).toHaveBeenCalledWith(
    0,
    audio,
    {
      intensity: scene.intensity,
      speed: scene.speed,
      exposure: 4,
      vignette: 27,
      palette: scene.palette,
      postFx: { enabled: true, bloom: 0, grain: 0, chromaticOnBeat: 0, cameraPunch: scene.postFx?.cameraPunch },
    },
    1280,
    720
  );
  await host.prepare('prism-wave-3d');
  expect(host.renderAt(scene, 1, audio, 1280, 720)).toBeNull();
  expect(vinyl.dispose).toHaveBeenCalledTimes(1);
  await host.prepare('prism-aurora');
  host.dispose();
  expect(wave.dispose).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(2);
  expect(createCanvas).toHaveBeenCalledTimes(2);
});

it('丢弃异步过期的场景请求和已卸载后的晚到模块', async () => {
  const vinyl = makeRenderer('vinyl-turntable-3d');
  let resolve!: (value: FlagshipConstructor) => void;
  const slow = new Promise<FlagshipConstructor>((done) => {
    resolve = done;
  });
  const createCanvas = rs.fn(() => canvas);
  const host = new FlagshipSceneHost(() => slow, createCanvas);
  const pending = host.prepare('vinyl-turntable-3d');
  await host.prepare('prism-aurora');
  const pendingWave = host.prepare('prism-wave-3d');
  host.dispose();
  resolve(vinyl.Renderer);
  await Promise.all([pending, pendingWave]);
  expect(createCanvas).not.toHaveBeenCalled();
});

it('无法建立上下文时销毁实例，同一场景随后可以重新加载', async () => {
  const failed = makeRenderer('jiangnan-rain', false);
  const valid = makeRenderer('jiangnan-rain');
  const load = rs
    .fn<() => Promise<FlagshipConstructor>>()
    .mockResolvedValueOnce(failed.Renderer)
    .mockResolvedValueOnce(valid.Renderer);
  const host = new FlagshipSceneHost(load, () => canvas);
  await expect(host.prepare('jiangnan-rain')).rejects.toThrow('jiangnan-rain');
  expect(failed.dispose).toHaveBeenCalledTimes(1);
  await host.prepare('jiangnan-rain');
  host.dispose();
  expect(valid.dispose).toHaveBeenCalledTimes(1);
});

it('原型直通与宿主电影后期的颜色域保持同步，手动曝光仅放大一次', async () => {
  const vinyl = makeRenderer('vinyl-turntable-3d');
  const host = new FlagshipSceneHost(
    async () => vinyl.Renderer,
    () => canvas
  );
  const scene = { ...DEFAULT_MUSIC_VISUAL_SCENE, shaderId: 'vinyl-turntable-3d' as const, exposure: 40, vignette: 36 };
  const zero = { preset: 'cinema' as const, bloom: 0, grain: 0, cameraPunch: 0, chromaticOnBeat: 0 };
  await host.prepare(scene.shaderId);
  for (const [postFx, vignette] of [
    [undefined, 36, true],
    [zero, 36, false],
    [{ ...zero, preset: 'clean' }, 36, false],
    [{ ...zero, grain: 0.5 }, 36, true],
    [zero, 28, true],
  ] as const) {
    const frame = { ...scene, postFx, vignette };
    host.renderAt(frame, 0, audio, 480, 270);
    const params = vinyl.renderAt.mock.calls.at(-1)![2];
    expect(params.exposure).toBe(40);
    const renderer = {} as WebGLRenderer;
    configureFlagshipColorOutput(renderer);
    expect(renderer.outputColorSpace).toBe(SRGBColorSpace);
    expect(renderer.toneMapping).toBe(ACESFilmicToneMapping);
  }
  host.dispose();
});
