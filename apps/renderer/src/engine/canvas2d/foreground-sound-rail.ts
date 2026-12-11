import type { EngineAudioFrame } from '@/types';
import { hexToRgba, traceSoundWavePath } from './foreground-utils';

/**
 * 绘制跟随 32 段频谱与 8D 方位流动的双层声场光轨
 */
export const drawSoundRail = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  unit: number,
  effectiveTime: number,
  audio: EngineAudioFrame,
  intensity: number,
  accent: string
): void => {
  ctx.save();
  const scaledAmp = unit * 0.072 * Math.max(0.35, intensity);

  // 极细声场基准轴与两端标定点
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - width * 0.5, cy);
  ctx.lineTo(cx + width * 0.5, cy);
  ctx.stroke();

  ctx.fillStyle = hexToRgba(accent, 0.75);
  ctx.beginPath();
  ctx.arc(cx - width * 0.5, cy, 2.2, 0, Math.PI * 2);
  ctx.arc(cx + width * 0.5, cy, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // 副层反向谐波丝带（低透明柔光，增加立体声场厚度）
  traceSoundWavePath(ctx, cx, cy, width, effectiveTime, audio, scaledAmp * 0.62, 1.35, true);
  ctx.strokeStyle = 'rgba(240, 248, 255, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 主层高能声浪光轨（主题强调色外发光）
  traceSoundWavePath(ctx, cx, cy, width, effectiveTime, audio, scaledAmp, 0, false);
  ctx.shadowColor = accent;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.stroke();

  // 主层内芯白热细丝
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();
};
