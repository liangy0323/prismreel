import type { MusicVisualScene } from '@prismreel/shared';
import { sampleSyntheticAudioFrame } from './audio/synthetic-audio';
import { resolveStageResolution } from './render-dimensions';
import type { WebGLShaderRenderer } from './webgl/shader-renderer';

/**
 * 播放已准备好的内置舞台。首帧固定在第 3 秒，封面与预览使用同一段合成音频。
 * 切换场景时只停止当前播放循环，画布及渲染器由弹框统一释放。
 */
export const playInspirationPreview = (
  player: Pick<WebGLShaderRenderer, 'renderFrame'>,
  scene: MusicVisualScene,
  onReady: () => void,
  onFailed: () => void
): (() => void) => {
  const { bgWidth, bgHeight } = resolveStageResolution(scene.aspectRatio);
  let start: number | undefined;
  let frame = 0;
  const draw = (now: number) => {
    const first = start === undefined;
    start ??= now;
    const time = (now - start) / 1000 + 3;
    try {
      const audio = sampleSyntheticAudioFrame(time, { durationSec: 180, enable8D: false });
      if (!player.renderFrame(scene, time, audio, bgWidth, bgHeight)) return onFailed();
    } catch {
      onFailed();
      return;
    }
    frame = requestAnimationFrame(draw);
    if (first) onReady();
  };
  frame = requestAnimationFrame(draw);
  return () => cancelAnimationFrame(frame);
};
