import type { EngineAudioFrame, TextLegibilityProfile } from '@/types';
import { hexToRgba } from './foreground-utils';

/**
 * 渲染逐字/智能流光扫色单行歌词（轻暗边护航 + 底层霜白未唱态 + 渐变裁切流光已唱层 + 主题色扫光前沿）
 *
 * @returns 实际绘制宽度（逻辑像素），供伴随装饰细线精确对齐
 */
export const drawLiquidGlowText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  fontSize: number,
  sweepProgress: number,
  accent: string,
  audio: EngineAudioFrame,
  alpha: number,
  legibility: TextLegibilityProfile
): number => {
  const measuredW = ctx.measureText(text).width;
  const drawnW = Math.max(1, Math.min(measuredW, maxWidth));
  const clampedAlpha = Math.min(1, Math.max(0, alpha));
  const progress = Math.min(1, Math.max(0, sweepProgress));

  let textLeft = x - drawnW * 0.5;
  if (ctx.textAlign === 'left' || ctx.textAlign === 'start') {
    textLeft = x;
  } else if (ctx.textAlign === 'right' || ctx.textAlign === 'end') {
    textLeft = x - drawnW;
  }

  // 1. 未唱底层：极细暗边护航 + 清晰霜白 + 电影压暗阴影，确保亮景下整句在扫色前就清晰可读
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.8, fontSize * 0.095);
  ctx.strokeStyle = `rgba(4, 7, 12, ${(legibility.strokeAlpha * clampedAlpha).toFixed(3)})`;
  ctx.strokeText(text, x, y, maxWidth);

  ctx.shadowColor = `rgba(0, 0, 0, ${(legibility.shadowAlpha * clampedAlpha).toFixed(3)})`;
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = `rgba(238, 247, 243, ${(0.52 * clampedAlpha).toFixed(3)})`;
  ctx.fillText(text, x, y, maxWidth);
  ctx.restore();

  if (progress <= 0.002) {
    return drawnW;
  }

  // 2. 流光已唱层：水平渐变羽化扫色 + 扫光前沿主题强调色辉光
  ctx.save();
  const feather = Math.min(0.16, Math.max(0.06, (fontSize * 0.95) / drawnW));
  const grad = ctx.createLinearGradient(textLeft, 0, textLeft + drawnW, 0);
  const solidEnd = Math.max(0, Math.min(1, progress - feather));
  const tipPos = Math.max(solidEnd, Math.min(1, progress));
  const fadeEnd = Math.min(1, progress + feather * 0.72);

  grad.addColorStop(0, `rgba(255, 255, 255, ${clampedAlpha.toFixed(3)})`);
  if (solidEnd > 0.001) {
    grad.addColorStop(solidEnd, `rgba(255, 255, 255, ${clampedAlpha.toFixed(3)})`);
  }
  if (progress < 0.995) {
    grad.addColorStop(tipPos, hexToRgba(accent, clampedAlpha));
    if (fadeEnd > tipPos + 0.001) {
      grad.addColorStop(fadeEnd, 'rgba(255, 255, 255, 0)');
    }
    if (fadeEnd < 0.999) {
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    }
  } else {
    grad.addColorStop(1, `rgba(255, 255, 255, ${clampedAlpha.toFixed(3)})`);
  }

  ctx.shadowColor = hexToRgba(accent, (0.58 + audio.beat * 0.24) * clampedAlpha);
  ctx.shadowBlur = 12 + audio.beat * 8;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = grad;
  ctx.fillText(text, x, y, maxWidth);
  ctx.restore();

  return drawnW;
};
