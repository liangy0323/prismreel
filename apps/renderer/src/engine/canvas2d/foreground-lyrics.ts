import type { MusicVisualScene } from '@prismreel/shared';
import type { EngineAudioFrame, ForegroundOverlayContext, TextLegibilityProfile } from '@/types';
import { resolveLyricTimelineState } from '../lyrics/lrc-parser';
import {
  SERIF_FONT_STACK,
  resolveLyricScale,
  drawSoftLegibilityScrim,
  resolveFitFontSize,
  hexToRgba,
} from './foreground-utils';
import { drawLiquidGlowText } from './foreground-liquid-glow-text';
import { drawEditorialKineticLyrics } from './foreground-editorial-kinetic-lyrics';

/**
 * 绘制单语同步动态歌词（升级景深离焦逐字流光 / 电影单行扫色 / AE 级杂志潮流爆发排版 + 自适应局部可读衬底）
 */
export const drawLyrics = (
  ctx: CanvasRenderingContext2D,
  scene: MusicVisualScene,
  overlay: ForegroundOverlayContext,
  timeSec: number,
  audio: EngineAudioFrame,
  centerX: number,
  w: number,
  h: number,
  unit: number,
  accent: string,
  isPortrait: boolean,
  legibility: TextLegibilityProfile
): void => {
  const timeline = resolveLyricTimelineState(overlay.lyrics, timeSec, scene.lyricOffsetSec);
  if (timeline.activeIndex < 0) {
    return;
  }

  const lyricScale = resolveLyricScale(scene.lyricScale);
  const minScaleFactor = Math.min(1.15, lyricScale);
  const translation = overlay.lyrics[timeline.activeIndex]?.translation;
  const baseY = translation ? h * (isPortrait ? 0.64 : 0.665) : isPortrait ? h * 0.695 : h * 0.72;
  const baseFontSize = Math.round(unit * (isPortrait ? 0.037 : 0.034) * lyricScale);
  const minFontSize = Math.round(unit * (isPortrait ? 0.026 : 0.024) * minScaleFactor);
  const isDouyinPortrait = isPortrait && scene.safeAreaPreset === 'douyin';
  const maxLineW = w * (isDouyinPortrait ? 0.68 : isPortrait ? 0.74 : 0.72);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (translation && scene.lyricStyle !== 'editorial-kinetic') {
    ctx.save();
    const size = resolveFitFontSize(
      ctx,
      translation,
      500,
      Math.min(baseFontSize * 0.78, h * 0.031),
      8,
      SERIF_FONT_STACK,
      maxLineW
    );
    ctx.font = '500 ' + size + 'px ' + SERIF_FONT_STACK;
    ctx.fillStyle = '#e9f2f1';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = unit * 0.009;
    ctx.globalAlpha = Math.min(1, Math.max(0, timeline.transitionProgress));
    ctx.fillText(translation, centerX, baseY + Math.min(h * 0.075, baseFontSize * 0.85 + size * 0.75), maxLineW);
    ctx.restore();
  }

  if (scene.lyricStyle === 'editorial-kinetic') {
    drawEditorialKineticLyrics(
      ctx,
      scene,
      overlay,
      timeline,
      audio,
      centerX,
      w,
      h,
      unit,
      accent,
      isPortrait,
      legibility
    );
    ctx.restore();
    return;
  }

  if (scene.lyricStyle === 'cinema-line') {
    const activeText = overlay.lyrics[timeline.activeIndex]?.text ?? '';
    if (activeText) {
      const entryAlpha = 0.25 + timeline.transitionProgress * 0.75;
      const entryLift = (1 - timeline.transitionProgress) * 7;
      const y = baseY + entryLift;
      const fitSize = resolveFitFontSize(ctx, activeText, 600, baseFontSize, minFontSize, SERIF_FONT_STACK, maxLineW);
      ctx.font = `600 ${fitSize}px ${SERIF_FONT_STACK}`;
      const measuredW = Math.min(maxLineW, ctx.measureText(activeText).width);

      // 电影单行局部柔和衬底（随入场淡入与背景亮度平滑护航）
      drawSoftLegibilityScrim(
        ctx,
        centerX,
        y + fitSize * 0.16,
        Math.min(w * 0.48, Math.max(unit * 0.28, measuredW * 0.72 + unit * 0.13)),
        Math.max(fitSize * 2.1, unit * 0.095),
        legibility.lyricScrimAlpha * entryAlpha,
        legibility.scrimRgb
      );

      const drawnW = drawLiquidGlowText(
        ctx,
        activeText,
        centerX,
        y,
        maxLineW,
        fitSize,
        timeline.lineProgress,
        accent,
        audio,
        entryAlpha,
        legibility
      );

      // 电影单行下方克制的流光进度细丝
      const guideW = Math.min(maxLineW * 0.48, Math.max(unit * 0.14, drawnW * 0.42));
      const guideY = y + fitSize * 0.88;
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.14 * entryAlpha).toFixed(3)})`;
      ctx.fillRect(centerX - guideW * 0.5, guideY, guideW, 1.5);
      ctx.fillStyle = hexToRgba(accent, 0.86 * entryAlpha);
      ctx.fillRect(centerX - guideW * 0.5, guideY, guideW * timeline.lineProgress, 1.5);
    }
    ctx.restore();
    return;
  }

  // focus-depth：AE 级真实景深离焦虚化 + 当前句逐字/智能流光扫色 + 局部柔和护航衬底
  const lineStep = Math.min(baseFontSize * 1.62, h * (isPortrait ? 0.068 : 0.092));
  const startIdx = Math.max(0, timeline.activeIndex - 2);
  const endIdx = Math.min(overlay.lyrics.length - 1, timeline.activeIndex + 2);

  const activeSample = overlay.lyrics[timeline.activeIndex]?.text ?? '';
  ctx.font = `600 ${baseFontSize}px ${SERIF_FONT_STACK}`;
  const activeW = Math.min(maxLineW, ctx.measureText(activeSample).width);
  drawSoftLegibilityScrim(
    ctx,
    centerX,
    baseY,
    Math.min(w * 0.48, Math.max(unit * 0.34, activeW * 0.72 + unit * 0.15)),
    lineStep * 1.95,
    legibility.lyricScrimAlpha,
    legibility.scrimRgb
  );

  for (let i = startIdx; i <= endIdx; i += 1) {
    const delta = i - timeline.displayIndex;
    const absDelta = Math.abs(delta);
    if (absDelta > 1.58) {
      continue;
    }

    const y = baseY + delta * lineStep + (translation && delta > 0 ? h * 0.05 : 0);
    if (y > h * (isPortrait ? 0.77 : 0.82)) continue;
    const depth = Math.min(1, absDelta);
    const isFocused = absDelta < 0.34;
    const alpha = Math.max(0, (1 - depth * 0.68) * (1 - Math.max(0, absDelta - 1) * 1.8));
    const beatPulse = isFocused ? 1 + audio.beat * 0.022 : 1;
    const scale = (1 - depth * 0.17) * beatPulse;
    const lineText = overlay.lyrics[i]!.text;
    const fitSize = resolveFitFontSize(
      ctx,
      lineText,
      isFocused ? 600 : 400,
      baseFontSize,
      minFontSize,
      SERIF_FONT_STACK,
      maxLineW
    );

    ctx.save();
    ctx.translate(centerX, y);
    ctx.scale(scale, scale);

    if (isFocused) {
      ctx.font = `600 ${fitSize}px ${SERIF_FONT_STACK}`;
      const sweep = i === timeline.activeIndex ? timeline.lineProgress : delta < 0 ? 1 : 0;
      drawLiquidGlowText(ctx, lineText, 0, 0, maxLineW, fitSize, sweep, accent, audio, alpha, legibility);
    } else {
      // 上下非活跃句叠加真实光学景深离焦虚化（随距离平滑递进，上限 3.4px 保性能）
      const blurPx = Math.min(3.4, Math.max(0, (absDelta - 0.3) * 2.15));
      if (blurPx > 0.2) {
        ctx.filter = `blur(${blurPx.toFixed(2)}px)`;
      }
      ctx.font = `400 ${fitSize}px ${SERIF_FONT_STACK}`;
      ctx.shadowColor = `rgba(0, 0, 0, ${(legibility.shadowAlpha * 0.65).toFixed(3)})`;
      ctx.shadowBlur = 8;
      const dimFactor = delta < 0 ? 0.84 : 0.94;
      ctx.fillStyle = `rgba(236, 245, 241, ${(alpha * dimFactor).toFixed(3)})`;
      ctx.fillText(lineText, 0, 0, maxLineW);
      ctx.filter = 'none';
    }

    ctx.restore();
  }

  ctx.restore();
};
