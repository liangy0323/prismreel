import type { EngineAudioFrame } from '@/types';
import { SANS_FONT_STACK } from './foreground-utils';

/**
 * 绘制顶部 8D 空间声像实时游标轨（L —●— R），让观众“看见”8D 声场流动
 */
export const drawSpatialPanRail = (
  ctx: CanvasRenderingContext2D,
  centerX: number,
  h: number,
  unit: number,
  audio: EngineAudioFrame,
  accent: string,
  isPortrait: boolean
): void => {
  ctx.save();
  const trackWidth = unit * (isPortrait ? 0.28 : 0.22);
  const trackY = h * (isPortrait ? 0.154 : 0.066);
  const leftX = centerX - trackWidth * 0.5;
  const rightX = centerX + trackWidth * 0.5;
  const clampedPan = Math.min(1, Math.max(-1, audio.pan));
  const dotX = centerX + clampedPan * (trackWidth * 0.45);

  // 轨道底线
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(leftX, trackY);
  ctx.lineTo(rightX, trackY);
  ctx.stroke();

  // 中心基准微刻度
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(centerX, trackY - 3.5);
  ctx.lineTo(centerX, trackY + 3.5);
  ctx.stroke();

  // 声像游标光点
  const dotRadius = 3.8 + audio.beat * 2.2;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 12;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(dotX, trackY, dotRadius, 0, Math.PI * 2);
  ctx.fill();

  // 中心高光核
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.beginPath();
  ctx.arc(dotX, trackY, dotRadius * 0.42, 0, Math.PI * 2);
  ctx.fill();

  // 左右声道标识
  const fontSize = Math.round(unit * 0.017);
  ctx.font = `600 ${fontSize}px ${SANS_FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = clampedPan < -0.25 ? accent : 'rgba(236, 244, 240, 0.52)';
  ctx.textAlign = 'right';
  ctx.fillText('L', leftX - 9, trackY);

  ctx.fillStyle = clampedPan > 0.25 ? accent : 'rgba(236, 244, 240, 0.52)';
  ctx.textAlign = 'left';
  ctx.fillText('R', rightX + 9, trackY);
  ctx.restore();
};
