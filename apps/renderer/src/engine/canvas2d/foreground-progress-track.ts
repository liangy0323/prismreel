import type { EngineAudioFrame } from '@/types';
import { SANS_FONT_STACK, formatClockTime } from './foreground-utils';

/**
 * 绘制底部极细裁剪区间进度条与克制时间码
 */
export const drawProgressTrack = (
  ctx: CanvasRenderingContext2D,
  timeSec: number,
  audio: EngineAudioFrame,
  centerX: number,
  w: number,
  h: number,
  unit: number,
  accent: string,
  isPortrait: boolean,
  rate = 1
): void => {
  const clipSpan = Math.max(0.001, audio.trimEndSec - audio.trimStartSec);
  const elapsedInClip = Math.min(clipSpan, Math.max(0, timeSec - audio.trimStartSec));
  const progress = elapsedInClip / clipSpan;

  const barW = w * (isPortrait ? 0.56 : 0.44);
  const barX = centerX - barW * 0.5;
  const barY = h * (isPortrait ? 0.802 : 0.856);
  const barH = 2.4;

  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(barX, barY, barW, barH);

  ctx.fillStyle = accent;
  ctx.fillRect(barX, barY, barW * progress, barH);

  // 进度前端微光圆点
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(barX + barW * progress, barY + barH * 0.5, 2.5, 0, Math.PI * 2);
  ctx.fill();

  const clockSize = Math.round(unit * 0.017);
  ctx.font = `500 ${clockSize}px ${SANS_FONT_STACK}`;
  ctx.fillStyle = 'rgba(232, 240, 236, 0.54)';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(formatClockTime(elapsedInClip / rate), barX, barY + 8);

  ctx.textAlign = 'right';
  ctx.fillText(formatClockTime(clipSpan / rate), barX + barW, barY + 8);
  ctx.restore();
};
