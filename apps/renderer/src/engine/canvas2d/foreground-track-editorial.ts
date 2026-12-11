import type { MusicVisualScene } from '@prismreel/shared';
import type { ForegroundOverlayContext, TextLegibilityProfile } from '@/types';
import {
  SERIF_FONT_STACK,
  SANS_FONT_STACK,
  drawSoftLegibilityScrim,
  resolveFitFontSize,
  hexToRgba,
} from './foreground-utils';

/**
 * 绘制电影级曲目主标题、歌手副标题与极细强调分割线（带自适应羽化局部衬底与轻描边护航，亮景不吃字）
 */
export const drawTrackEditorial = (
  ctx: CanvasRenderingContext2D,
  scene: MusicVisualScene,
  overlay: ForegroundOverlayContext,
  centerX: number,
  titleY: number,
  w: number,
  unit: number,
  accent: string,
  isPortrait: boolean,
  legibility: TextLegibilityProfile
): void => {
  const title = overlay.trackTitle.trim() || '未命名音乐视效';
  const artist = overlay.artist.trim();
  const subParts: string[] = [];
  if (artist) {
    subParts.push(artist);
  }
  const fxTag =
    overlay.audioFxLabel !== undefined ? overlay.audioFxLabel.trim() : overlay.enable8D ? '8D 环绕声场' : '';
  if (fxTag) {
    subParts.push(fxTag);
  }
  const subText = subParts.join('  ·  ');
  const isDouyinPortrait = isPortrait && scene.safeAreaPreset === 'douyin';
  const maxTextWidth = w * (isDouyinPortrait ? 0.7 : isPortrait ? 0.76 : 0.76);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // 主标题自适配字号（杜绝长歌名在竖屏横向压扁）
  const baseTitleSize = Math.round(unit * (isPortrait ? 0.066 : 0.064));
  const minTitleSize = Math.round(unit * (isPortrait ? 0.042 : 0.04));
  const titleFontSize = resolveFitFontSize(
    ctx,
    title,
    600,
    baseTitleSize,
    minTitleSize,
    SERIF_FONT_STACK,
    maxTextWidth
  );
  ctx.font = `600 ${titleFontSize}px ${SERIF_FONT_STACK}`;
  const titleW = Math.min(maxTextWidth, ctx.measureText(title).width);

  const subY = titleY + unit * (isPortrait ? 0.062 : 0.058);
  const subFontSize = Math.round(unit * 0.024);
  let subW = 0;
  if (subText) {
    ctx.font = `500 ${subFontSize}px ${SANS_FONT_STACK}`;
    subW = Math.min(maxTextWidth, ctx.measureText(subText).width);
  }

  // 1. 曲目可读区域柔和局部衬底（无边框羽化椭圆，按背景亮度与强拍动态托底）
  const scrimCenterY = subText ? titleY + unit * 0.032 : titleY + unit * 0.008;
  const scrimRx = Math.min(w * 0.48, Math.max(unit * 0.3, Math.max(titleW, subW) * 0.72 + unit * 0.14));
  const scrimRy = unit * (subText ? (isPortrait ? 0.132 : 0.118) : isPortrait ? 0.098 : 0.09);
  drawSoftLegibilityScrim(
    ctx,
    centerX,
    scrimCenterY,
    scrimRx,
    scrimRy,
    legibility.titleScrimAlpha,
    legibility.scrimRgb
  );

  // 2. 主标题（底层轻描边隔离亮边 + 柔和深阴影 + 洁白前景字）
  ctx.font = `600 ${titleFontSize}px ${SERIF_FONT_STACK}`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, titleFontSize * 0.085);
  ctx.strokeStyle = `rgba(4, 7, 12, ${legibility.strokeAlpha.toFixed(3)})`;
  ctx.strokeText(title, centerX, titleY, maxTextWidth);

  ctx.shadowColor = `rgba(0, 0, 0, ${legibility.shadowAlpha.toFixed(3)})`;
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#fafdfc';
  ctx.fillText(title, centerX, titleY, maxTextWidth);

  // 3. 副标题（歌手 + 声场标识）
  if (subText) {
    const fitSubSize = resolveFitFontSize(
      ctx,
      subText,
      500,
      subFontSize,
      Math.round(unit * 0.019),
      SANS_FONT_STACK,
      maxTextWidth
    );
    ctx.font = `500 ${fitSubSize}px ${SANS_FONT_STACK}`;
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = Math.max(1.5, fitSubSize * 0.12);
    ctx.strokeStyle = `rgba(4, 7, 12, ${(legibility.strokeAlpha * 0.9).toFixed(3)})`;
    ctx.strokeText(subText, centerX, subY, maxTextWidth);

    ctx.shadowColor = `rgba(0, 0, 0, ${legibility.shadowAlpha.toFixed(3)})`;
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 1.5;
    ctx.fillStyle = 'rgba(241, 248, 245, 0.88)';
    ctx.fillText(subText, centerX, subY, maxTextWidth);
  }

  // 4. 极细主题强调分割线
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  const ruleW = unit * 0.072;
  const ruleY = subText ? subY + unit * 0.036 : titleY + unit * 0.054;
  ctx.fillStyle = hexToRgba(accent, 0.78);
  ctx.fillRect(centerX - ruleW * 0.5, ruleY, ruleW, 1.8);
  ctx.restore();
};
