import type { EngineAudioFrame } from '@/types';
import { hexToRgba, traceRoundedRectPath, drawCoverImageFit } from './foreground-utils';

/**
 * 绘制 3D 悬浮玻璃封面卡（带 8D 微透视偏转、鼓点轻呼吸与光学描边高光）
 */
export const drawCoverFloatingCard = (
  ctx: CanvasRenderingContext2D,
  coverImg: CanvasImageSource,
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
  const cardSize = unit * (isPortrait ? 0.245 : 0.27) * scale;
  const half = cardSize * 0.5;
  const pad = Math.max(16, unit * 0.045);
  const cx = Math.min(w - half - pad, Math.max(half + pad, rawCx));
  const cy = Math.min(h - half - pad, Math.max(half + pad, rawCy));
  const radius = cardSize * 0.085;

  ctx.save();
  ctx.translate(cx, cy + Math.sin(timeSec * 1.15) * 2.4);

  // 随 8D 方位与低频鼓点产生克制的 3D 悬浮透视偏转与呼吸缩放
  const beatScale = 1 + audio.beat * 0.022;
  const tiltX = audio.pan * 0.045 + Math.sin(timeSec * 0.7) * 0.012;
  const tiltY = -audio.pan * 0.032 + Math.cos(timeSec * 0.55) * 0.01;
  ctx.scale(beatScale, beatScale);
  ctx.transform(1, tiltY, tiltX, 1, 0, 0);

  // 背后氛围光晕
  const halo = ctx.createRadialGradient(0, 0, half * 0.35, 0, 0, half * 1.55);
  halo.addColorStop(0, hexToRgba(accent, 0.32 + audio.beat * 0.14));
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, half * 1.55, 0, Math.PI * 2);
  ctx.fill();

  // 投影与裁切绘入高清封面
  ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 12;
  traceRoundedRectPath(ctx, -half, -half, cardSize, cardSize, radius);
  ctx.fillStyle = '#0c1017';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.save();
  traceRoundedRectPath(ctx, -half, -half, cardSize, cardSize, radius);
  ctx.clip();
  drawCoverImageFit(ctx, coverImg, -half, -half, cardSize, cardSize);

  // 柔和斜向光学玻璃反光
  const sheen = ctx.createLinearGradient(-half, -half, half * 0.8, half * 0.4);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
  sheen.addColorStop(0.32, 'rgba(255, 255, 255, 0.04)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-half, -half, cardSize, cardSize);
  ctx.restore();

  // 光学玻璃细描边
  traceRoundedRectPath(ctx, -half, -half, cardSize, cardSize, radius);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.restore();
};
