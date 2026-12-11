import { SANS_FONT_STACK } from './foreground-utils';

/**
 * 绘制左上角可选创作者频道印记或连载集数
 */
export const drawChannelWatermark = (
  ctx: CanvasRenderingContext2D,
  watermark: string,
  w: number,
  h: number,
  unit: number,
  isPortrait: boolean
): void => {
  const label = watermark.trim();
  if (!label) {
    return;
  }

  ctx.save();
  ctx.font = `500 ${Math.round(unit * 0.023)}px ${SANS_FONT_STACK}`;
  ctx.fillStyle = 'rgba(244, 248, 246, 0.68)';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 8;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w * (isPortrait ? 0.062 : 0.044), h * (isPortrait ? 0.118 : 0.066), w * 0.48);
  ctx.restore();
};
