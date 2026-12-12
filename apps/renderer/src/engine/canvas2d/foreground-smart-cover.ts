import type { MusicVisualScene } from '@prismreel/shared';
import type { EngineAudioFrame, ForegroundOverlayContext } from '@/types';
import { drawCoverFloatingCard } from './foreground-cover-floating-card';
import { drawCoverVinylSleeve } from './foreground-cover-vinyl-sleeve';
import { drawCoverCornerBadge } from './foreground-cover-corner-badge';

/**
 * 按用户开启的智能封面配置与 AI 择位坐标，确定性绘制 4 种电影级封面融合形态
 */
export const drawSmartCover = (
  ctx: CanvasRenderingContext2D,
  scene: MusicVisualScene,
  overlay: ForegroundOverlayContext,
  timeSec: number,
  audio: EngineAudioFrame,
  w: number,
  h: number,
  unit: number,
  accent: string,
  isPortrait: boolean
): void => {
  const cover = scene.cover;
  const coverImg = overlay.coverImage;
  if (!cover?.enabled || !coverImg) {
    return;
  }

  const scale = Math.min(1.35, Math.max(0.65, cover.placement.scale || 1));
  const rawCx = w * Math.min(0.92, Math.max(0.08, cover.placement.xRatio));
  const rawCy = h * Math.min(0.88, Math.max(0.1, cover.placement.yRatio));

  if (cover.style === 'corner-badge') {
    drawCoverCornerBadge(
      ctx,
      coverImg,
      overlay,
      audio,
      rawCx,
      rawCy,
      w,
      h,
      unit,
      accent,
      isPortrait,
      scale,
      scene.foreground?.title !== false
    );
    return;
  }

  if (cover.style === 'vinyl-sleeve') {
    drawCoverVinylSleeve(ctx, coverImg, scene, timeSec, audio, rawCx, rawCy, w, h, unit, accent, isPortrait, scale);
    return;
  }

  drawCoverFloatingCard(ctx, coverImg, timeSec, audio, rawCx, rawCy, w, h, unit, accent, isPortrait, scale);
};
