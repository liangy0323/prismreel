import type { EngineAudioFrame, ForegroundOverlayContext } from '@/types';
import { SANS_FONT_STACK, traceRoundedRectPath, drawCoverImageFit } from './foreground-utils';

/**
 * 绘制极简电影唱片徽标（紧凑通透，天然避让星际黑洞或 3D 频谱柱阵等高密度中心主体）
 */
export const drawCoverCornerBadge = (
  ctx: CanvasRenderingContext2D,
  coverImg: CanvasImageSource,
  overlay: ForegroundOverlayContext,
  audio: EngineAudioFrame,
  rawCx: number,
  rawCy: number,
  w: number,
  h: number,
  unit: number,
  accent: string,
  isPortrait: boolean,
  scale: number,
  showTitle = true
): void => {
  const badgeH = unit * (isPortrait ? 0.095 : 0.092) * scale;
  const badgeW = showTitle ? unit * (isPortrait ? 0.44 : 0.345) * scale : badgeH * 1.68;
  const halfW = badgeW * 0.5;
  const halfH = badgeH * 0.5;
  const pad = Math.max(14, unit * 0.036);
  const cx = Math.min(w - halfW - pad, Math.max(halfW + pad, rawCx));
  const cy = Math.min(h - halfH - pad, Math.max(halfH + pad, rawCy));
  const x = cx - halfW;
  const y = cy - halfH;
  const radius = badgeH * 0.24;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  traceRoundedRectPath(ctx, x, y, badgeW, badgeH, radius);
  ctx.fillStyle = 'rgba(10, 14, 22, 0.68)';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  traceRoundedRectPath(ctx, x, y, badgeW, badgeH, radius);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 左侧精致方形缩略封面
  const innerPad = badgeH * 0.13;
  const thumbSize = badgeH - innerPad * 2;
  const thumbX = x + innerPad;
  const thumbY = y + innerPad;

  ctx.save();
  traceRoundedRectPath(ctx, thumbX, thumbY, thumbSize, thumbSize, radius * 0.6);
  ctx.clip();
  drawCoverImageFit(ctx, coverImg, thumbX, thumbY, thumbSize, thumbSize);
  ctx.restore();

  const eqBlockW = badgeH * 0.55;
  // 隐藏曲名时缩短角标，仅保留封面与脉冲柱，避免再次绘制曲目信息。
  if (showTitle) {
    const textX = thumbX + thumbSize + innerPad * 1.15;
    const maxTextW = Math.max(24, x + badgeW - textX - eqBlockW - innerPad);
    const title = overlay.trackTitle.trim() || 'PrismReel';
    const sub = overlay.artist.trim() || 'Now Playing';

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(248, 252, 250, 0.94)';
    ctx.font = `600 ${Math.round(badgeH * 0.255)}px ${SANS_FONT_STACK}`;
    ctx.fillText(title, textX, cy - badgeH * 0.145, maxTextW);

    ctx.fillStyle = 'rgba(218, 232, 226, 0.66)';
    ctx.font = `500 ${Math.round(badgeH * 0.19)}px ${SANS_FONT_STACK}`;
    ctx.fillText(sub, textX, cy + badgeH * 0.165, maxTextW);
  }

  // 右侧 4 根微型实时频谱脉冲柱
  const eqStartX = x + badgeW - innerPad - eqBlockW + 4;
  const barCount = 4;
  const barW = Math.max(2, badgeH * 0.052);
  const barGap = barW * 0.9;
  const maxBarH = badgeH * 0.44;

  ctx.fillStyle = accent;
  for (let i = 0; i < barCount; i += 1) {
    const bin = audio.spectrum[Math.min(audio.spectrum.length - 1, i * 5 + 1)] ?? 0.35;
    const barH = Math.max(badgeH * 0.1, maxBarH * Math.min(1, 0.25 + bin * 0.85));
    const bx = eqStartX + i * (barW + barGap);
    traceRoundedRectPath(ctx, bx, cy - barH * 0.5, barW, barH, barW * 0.5);
    ctx.fill();
  }

  ctx.restore();
};
