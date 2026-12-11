import type { MusicVisualScene } from '@prismreel/shared';
import type { EngineAudioFrame } from '@/types';
import { drawVinylDisc } from './foreground-vinyl-disc';
import { drawSoundRail } from './foreground-sound-rail';

/**
 * 按当前前景主体模式绘制视觉主体，并返回下方曲目主标题的推荐基线 Y 坐标
 */
export const drawForegroundSubject = (
  ctx: CanvasRenderingContext2D,
  scene: MusicVisualScene,
  timeSec: number,
  audio: EngineAudioFrame,
  centerX: number,
  w: number,
  h: number,
  unit: number,
  accent: string,
  isPortrait: boolean,
  isSquare: boolean,
  hasVisibleLyrics: boolean,
  coverImage: CanvasImageSource | null
): number => {
  if (scene.foregroundMode === 'vinyl-disc') {
    const discY = isPortrait ? h * 0.295 : isSquare ? h * 0.275 : hasVisibleLyrics ? h * 0.262 : h * 0.305;
    const radius = unit * (isPortrait ? 0.168 : hasVisibleLyrics ? 0.134 : 0.145);
    drawVinylDisc(ctx, centerX, discY, radius, timeSec * scene.speed, audio, scene, accent, coverImage);
    return discY + radius + unit * (isPortrait ? 0.078 : 0.064);
  }

  if (scene.foregroundMode === 'sound-rail') {
    const railY = isPortrait ? h * 0.315 : h * 0.31;
    const railWidth = w * (isPortrait ? 0.62 : 0.46);
    drawSoundRail(ctx, centerX, railY, railWidth, unit, timeSec * scene.speed, audio, scene.intensity, accent);
    return railY + unit * (isPortrait ? 0.145 : 0.135);
  }

  // minimal-cinema：纯净电影构图，有歌词时略微上提主标题，留足下半画幅景深呼吸感
  if (hasVisibleLyrics) {
    return isPortrait ? h * 0.39 : h * 0.385;
  }
  return isPortrait ? h * 0.45 : h * 0.445;
};
