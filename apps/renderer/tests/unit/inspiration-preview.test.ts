import { afterEach, expect, it, rs } from '@rstest/core';
import { DEFAULT_MUSIC_VISUAL_SCENE } from '@prismreel/shared';
import { createSilentAudioFrame } from '../../src/engine/audio/silent-frame';
import { playInspirationPreview } from '../../src/engine/inspiration-preview';
import type { WebGLShaderRenderer } from '../../src/engine/webgl/shader-renderer';

afterEach(() => {
  rs.unstubAllGlobals();
});

it('无音轨时保留裁剪时钟，预览和导出不生成模拟鼓点或声像', () => {
  const frame = createSilentAudioFrame(180, { startSec: 7, endSec: 25, fadeInSec: 0, fadeOutSec: 0 });
  expect(frame).toMatchObject({
    durationSec: 180,
    trimStartSec: 7,
    trimEndSec: 25,
    beat: 0,
    bass: 0,
    mid: 0,
    high: 0,
    pan: 0,
  });
  expect(frame.spectrum).toEqual(Array(32).fill(0));
});

it('首帧不受场景加载耗时影响，换场后取消后续绘制', () => {
  const request = rs.fn<(draw: FrameRequestCallback) => number>().mockReturnValueOnce(8).mockReturnValue(9);
  const cancel = rs.fn();
  rs.stubGlobal('requestAnimationFrame', request);
  rs.stubGlobal('cancelAnimationFrame', cancel);
  const renderFrame = rs.fn<WebGLShaderRenderer['renderFrame']>().mockReturnValue(true);
  const ready = rs.fn();
  const failed = rs.fn();
  const stop = playInspirationPreview({ renderFrame }, DEFAULT_MUSIC_VISUAL_SCENE, ready, failed);
  request.mock.calls[0]![0](58000);
  request.mock.calls[1]![0](58250);
  expect(renderFrame.mock.calls.map((call) => call[1])).toEqual([3, 3.25]);
  for (const [, , audio] of renderFrame.mock.calls) {
    expect(audio).toMatchObject({ beat: 0, bass: 0, mid: 0, high: 0, pan: 0 });
    expect(audio.spectrum).toEqual(Array(32).fill(0));
  }
  expect(ready).toHaveBeenCalledTimes(1);
  expect(failed).not.toHaveBeenCalled();
  stop();
  expect(cancel).toHaveBeenCalledWith(9);
});

it('绘制失败时切回封面，不再请求下一帧', () => {
  const request = rs.fn<(draw: FrameRequestCallback) => number>().mockReturnValue(1);
  rs.stubGlobal('requestAnimationFrame', request);
  const ready = rs.fn();
  const failed = rs.fn();
  playInspirationPreview({ renderFrame: () => false }, DEFAULT_MUSIC_VISUAL_SCENE, ready, failed);
  request.mock.calls[0]![0](200);
  expect(failed).toHaveBeenCalledTimes(1);
  expect(ready).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
});
