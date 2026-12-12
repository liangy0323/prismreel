import type { MusicVisualScene } from '@prismreel/shared';
import type { EngineAudioFrame, ForegroundOverlayContext, LyricTimelineState, TextLegibilityProfile } from '@/types';
import { splitEditorialPhrases } from '../lyrics/lrc-parser';
import {
  SERIF_FONT_STACK,
  SANS_FONT_STACK,
  resolveLyricScale,
  drawSoftLegibilityScrim,
  resolveFitFontSize,
  hexToRgba,
} from './foreground-utils';
import { drawLiquidGlowText } from './foreground-liquid-glow-text';

/**
 * 绘制 AE 级「杂志潮流爆发排版（editorial-kinetic）」：
 * 上层细体节奏铺垫 + 编号微标 + 核心爆发衬线大字（强拍张力放大与流光扫色）+ 柔和下句预告 + 局部护航衬底
 */
export const drawEditorialKineticLyrics = (
  ctx: CanvasRenderingContext2D,
  scene: MusicVisualScene,
  overlay: ForegroundOverlayContext,
  timeline: LyricTimelineState,
  audio: EngineAudioFrame,
  centerX: number,
  w: number,
  h: number,
  unit: number,
  accent: string,
  isPortrait: boolean,
  legibility: TextLegibilityProfile
): void => {
  const activeLine = overlay.lyrics[timeline.activeIndex];
  if (!activeLine?.text) {
    return;
  }

  const phrases = splitEditorialPhrases(activeLine.text);
  const hasLead = phrases.lead.length > 0;
  const leadChars = [...phrases.lead].length;
  const heroChars = Math.max(1, [...phrases.hero].length);
  const leadWeight = hasLead ? leadChars / (leadChars + heroChars) : 0;

  const leadSweep = hasLead ? Math.min(1, Math.max(0, timeline.lineProgress / Math.max(0.15, leadWeight))) : 1;
  const heroSweep = hasLead
    ? Math.min(1, Math.max(0, (timeline.lineProgress - leadWeight) / Math.max(0.15, 1 - leadWeight)))
    : timeline.lineProgress;

  const entry = timeline.transitionProgress;
  const isEven = timeline.activeIndex % 2 === 0;
  const isDouyinPortrait = isPortrait && scene.safeAreaPreset === 'douyin';
  const maxLineW = w * (isDouyinPortrait ? 0.68 : isPortrait ? 0.72 : 0.74);
  const baseY = isPortrait ? h * 0.675 : h * 0.7;
  const sideShift = isPortrait ? 0 : (isEven ? -1 : 1) * w * 0.032;
  const entrySlideX = isPortrait ? 0 : (1 - entry) * (isEven ? -26 : 26);
  const entryLiftY = (1 - entry) * 14;
  const entryAlpha = Math.min(1, 0.18 + entry * 0.82);
  const anchorX = centerX + sideShift;

  // 预估核心爆发大字尺寸，用于先铺一层覆盖整组杂志排版的柔和椭圆衬底
  const lyricScale = resolveLyricScale(scene.lyricScale);
  const minScaleFactor = Math.min(1.15, lyricScale);
  const verticalSpread = Math.min(1.32, Math.max(0.82, 0.52 + lyricScale * 0.48));
  const baseHeroSize = Math.round(unit * (isPortrait ? 0.056 : 0.055) * lyricScale);
  const heroFontSize = resolveFitFontSize(
    ctx,
    phrases.hero,
    700,
    baseHeroSize,
    Math.round(unit * 0.03 * minScaleFactor),
    SERIF_FONT_STACK,
    maxLineW
  );
  ctx.font = `700 ${heroFontSize}px ${SERIF_FONT_STACK}`;
  const heroEstW = Math.min(maxLineW, ctx.measureText(phrases.hero).width);
  drawSoftLegibilityScrim(
    ctx,
    anchorX,
    baseY,
    Math.min(w * 0.48, Math.max(unit * 0.34, heroEstW * 0.74 + unit * 0.15)),
    unit * (isPortrait ? 0.165 : 0.16) * verticalSpread,
    legibility.lyricScrimAlpha * Math.min(1, entryAlpha + 0.18),
    legibility.scrimRgb
  );

  // 1. 上层：杂志编号微标（01 //）与铺垫短语
  const baseLeadFontSize = Math.round(unit * (isPortrait ? 0.025 : 0.024) * lyricScale);
  const leadFontSize = hasLead
    ? resolveFitFontSize(
        ctx,
        phrases.lead,
        500,
        baseLeadFontSize,
        Math.round(unit * 0.019 * minScaleFactor),
        SANS_FONT_STACK,
        maxLineW * 0.84
      )
    : baseLeadFontSize;
  const leadY = baseY - unit * (isPortrait ? 0.068 : 0.066) * verticalSpread + entryLiftY * 0.65;
  const indexTag = `${String(timeline.activeIndex + 1).padStart(2, '0')} //`;

  ctx.save();
  ctx.translate(anchorX - entrySlideX * 0.45, leadY);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (hasLead) {
    ctx.font = `500 ${leadFontSize}px ${SANS_FONT_STACK}`;
    const leadDrawnW = drawLiquidGlowText(
      ctx,
      phrases.lead,
      0,
      0,
      maxLineW * 0.86,
      leadFontSize,
      leadSweep,
      accent,
      audio,
      entryAlpha * 0.92,
      legibility
    );

    // 左侧紧贴杂志序号角标
    const tagSize = Math.round(unit * 0.017 * Math.min(1.3, Math.max(0.8, lyricScale)));
    ctx.font = `600 ${tagSize}px ${SANS_FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.shadowColor = `rgba(0, 0, 0, ${(legibility.shadowAlpha * entryAlpha).toFixed(3)})`;
    ctx.shadowBlur = 8;
    ctx.fillStyle = hexToRgba(accent, 0.92 * entryAlpha);
    ctx.fillText(indexTag, -leadDrawnW * 0.5 - 10, 0);
  } else {
    const tagSize = Math.round(unit * 0.018 * Math.min(1.3, Math.max(0.8, lyricScale)));
    ctx.font = `600 ${tagSize}px ${SANS_FONT_STACK}`;
    ctx.shadowColor = `rgba(0, 0, 0, ${(legibility.shadowAlpha * entryAlpha).toFixed(3)})`;
    ctx.shadowBlur = 8;
    ctx.fillStyle = hexToRgba(accent, 0.9 * entryAlpha);
    ctx.fillText(`${indexTag} LYRIC`, 0, 0);
  }
  ctx.restore();

  // 2. 主层：超大高对比衬线爆发大字（按实际宽度自适配字号，杜绝横压畸变与越界）
  const dropTension = 1 + audio.beat * 0.048 * Math.min(1.3, 0.6 + scene.intensity * 0.4);
  const kineticSkew = (1 - entry) * (isEven ? -0.1 : 0.1);
  const heroY = baseY + (hasLead ? unit * 0.008 : 0) + entryLiftY;

  ctx.save();
  ctx.translate(anchorX + entrySlideX, heroY);
  ctx.scale(dropTension, dropTension);
  if (Math.abs(kineticSkew) > 0.002) {
    ctx.transform(1, 0, kineticSkew, 1, 0, 0);
  }
  ctx.font = `700 ${heroFontSize}px ${SERIF_FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const heroDrawnW = drawLiquidGlowText(
    ctx,
    phrases.hero,
    0,
    0,
    maxLineW,
    heroFontSize,
    heroSweep,
    accent,
    audio,
    entryAlpha,
    legibility
  );

  // 核心大字下方潮流强调横杠（随流光进度与鼓点伸展）
  const barY = heroFontSize * 0.72;
  const barTotalW = Math.min(maxLineW * 0.75, Math.max(unit * 0.16, heroDrawnW * 0.64));
  ctx.fillStyle = `rgba(255, 255, 255, ${(0.16 * entryAlpha).toFixed(3)})`;
  ctx.fillRect(-barTotalW * 0.5, barY, barTotalW, 2.2);
  ctx.fillStyle = hexToRgba(accent, 0.94 * entryAlpha);
  ctx.fillRect(-barTotalW * 0.5, barY, barTotalW * Math.max(0.08, heroSweep), 2.2);
  ctx.restore();

  // 3. 底层：极克制的下一句虚化节奏预告，衔接整曲呼吸律动
  const nextLine = overlay.lyrics[timeline.activeIndex]?.translation
    ? { text: overlay.lyrics[timeline.activeIndex]?.translation }
    : overlay.lyrics[timeline.activeIndex + 1];
  if (nextLine?.text) {
    const nextY = Math.min(
      h * (isPortrait ? 0.76 : 0.81),
      heroY + unit * (isPortrait ? 0.078 : 0.082) * verticalSpread
    );
    ctx.save();
    ctx.filter = 'blur(1.2px)';
    ctx.font = `400 ${Math.round(unit * (isPortrait ? 0.022 : 0.021) * lyricScale)}px ${SANS_FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = `rgba(0, 0, 0, ${(legibility.shadowAlpha * 0.6 * entryAlpha).toFixed(3)})`;
    ctx.shadowBlur = 8;
    ctx.fillStyle = `rgba(232, 242, 238, ${((overlay.lyrics[timeline.activeIndex]?.translation ? 0.9 : 0.34) * entryAlpha).toFixed(3)})`;
    ctx.fillText(nextLine.text, anchorX, nextY, maxLineW * 0.84);
    ctx.filter = 'none';
    ctx.restore();
  }
};
