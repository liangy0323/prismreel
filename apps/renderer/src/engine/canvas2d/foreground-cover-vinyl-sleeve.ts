import type { MusicVisualScene } from '@prismreel/shared';
import type { EngineAudioFrame } from '@/types';
import { hexToRgba, traceRoundedRectPath, drawCoverImageFit } from './foreground-utils';

/**
 * 绘制真封面黑胶封套（方正实体唱片封套 + 右侧抽拉出的旋转黑胶圆盘与封面中心盘贴）
 */
export const drawCoverVinylSleeve = (
  ctx: CanvasRenderingContext2D,
  coverImg: CanvasImageSource,
  scene: MusicVisualScene,
  timeSec: number,
  audio: EngineAudioFrame,
  rawCx: number,
  rawCy: number,
  w: number,
  h: number,
  unit: number,
  accent: string,
  isPortrait: boolean,
  scale: number
): void => {
  const sleeveSize = unit * (isPortrait ? 0.225 : 0.245) * scale;
  const discR = sleeveSize * 0.46;
  const totalHalfW = sleeveSize * 0.5 + discR * 0.65;
  const halfH = sleeveSize * 0.5;
  const pad = Math.max(16, unit * 0.042);
  const cx = Math.min(w - totalHalfW - pad, Math.max(totalHalfW + pad, rawCx));
  const cy = Math.min(h - halfH - pad, Math.max(halfH + pad, rawCy));

  ctx.save();
  ctx.translate(cx, cy + Math.sin(timeSec * 0.9) * 1.8);

  // 1. 右侧抽拉旋转黑胶圆盘
  const discX = sleeveSize * 0.36;
  ctx.save();
  ctx.translate(discX, 0);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  const discGrad = ctx.createRadialGradient(-discR * 0.2, -discR * 0.2, discR * 0.1, 0, 0, discR);
  discGrad.addColorStop(0, '#1c2026');
  discGrad.addColorStop(0.6, '#0c0e12');
  discGrad.addColorStop(1, '#050608');
  ctx.fillStyle = discGrad;
  ctx.beginPath();
  ctx.arc(0, 0, discR, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;

  ctx.rotate(timeSec * scene.speed * 0.62);
  for (let g = 0.46; g <= 0.92; g += 0.09) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.075)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, 0, discR * g, 0, Math.PI * 2);
    ctx.stroke();
  }

  const labelR = discR * 0.36;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, labelR, 0, Math.PI * 2);
  ctx.clip();
  drawCoverImageFit(ctx, coverImg, -labelR, -labelR, labelR * 2, labelR * 2);
  ctx.restore();

  ctx.fillStyle = '#08090c';
  ctx.beginPath();
  ctx.arc(0, 0, discR * 0.085, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. 左侧实体唱片封套底卡
  const sleeveX = -sleeveSize * 0.62;
  const sleeveY = -sleeveSize * 0.5;
  const radius = sleeveSize * 0.045;

  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 10;
  traceRoundedRectPath(ctx, sleeveX, sleeveY, sleeveSize, sleeveSize, radius);
  ctx.fillStyle = '#0e1116';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  ctx.save();
  traceRoundedRectPath(ctx, sleeveX, sleeveY, sleeveSize, sleeveSize, radius);
  ctx.clip();
  drawCoverImageFit(ctx, coverImg, sleeveX, sleeveY, sleeveSize, sleeveSize);

  // 左侧书脊装帧折痕微光
  const spine = ctx.createLinearGradient(sleeveX, 0, sleeveX + sleeveSize * 0.09, 0);
  spine.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
  spine.addColorStop(0.45, 'rgba(0, 0, 0, 0.22)');
  spine.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = spine;
  ctx.fillRect(sleeveX, sleeveY, sleeveSize * 0.1, sleeveSize);
  ctx.restore();

  traceRoundedRectPath(ctx, sleeveX, sleeveY, sleeveSize, sleeveSize, radius);
  ctx.strokeStyle = hexToRgba(accent, 0.34);
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.restore();
};
