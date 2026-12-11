import { DEFAULT_LYRIC_SCALE, MAX_LYRIC_SCALE, MIN_LYRIC_SCALE } from '@prismreel/shared';
import type { MusicVisualScene } from '@prismreel/shared';
import type { EngineAudioFrame, ShaderTransitionSpec, TextLegibilityProfile } from '@/types';
import { hexToRgb01 } from '../webgl/color';
import { computeTransitionBlend } from '../webgl/post-fx';

export const SERIF_FONT_STACK = '"Noto Serif SC", "Songti SC", "STSong", "PingFang SC", Georgia, serif';

export const SANS_FONT_STACK = '"PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif';

export const MONO_FONT_STACK = '"JetBrains Mono", "Cascadia Mono", Consolas, monospace';

/**
 * 规整歌词字号缩放倍率，统一约束在合法区间 [0.7, 1.6]，缺失或非有限数值时兜底为 1.0
 *
 * @param rawScale 场景中保存的歌词缩放倍率
 */
export const resolveLyricScale = (rawScale?: number): number => {
  if (typeof rawScale !== 'number' || !Number.isFinite(rawScale)) {
    return DEFAULT_LYRIC_SCALE;
  }
  return Math.min(MAX_LYRIC_SCALE, Math.max(MIN_LYRIC_SCALE, rawScale));
};

/**
 * 具备高亮光束、亮色山脊、星环吸积盘或高反差亮斑的着色器护航加权表
 */
export const HIGH_CONTRAST_SHADER_RISK: Readonly<Record<string, number>> = {
  'golden-dusk': 0.34,
  'neon-stage': 0.32,
  'cosmic-nebula': 0.3,
  'ink-landscape': 0.28,
  'sonic-terrain': 0.32,
  'vinyl-orbit': 0.3,
  'spectrum-matrix': 0.3,
  custom: 0.3,
};

/**
 * 计算单个十六进制颜色的相对感知亮度（ITU-R BT.709，范围 0~1）
 */
export const computeHexLuminance = (hex: string, fallback: [number, number, number]): number => {
  const [r, g, b] = hexToRgb01(hex, fallback);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * 按场景色板亮度、着色器高亮特征、实时节拍能量与转场闪白强度，确定性推导前景文字可读性护航配置
 *
 * @param scene 当前生效场景（含分镜覆盖后的着色器与色板）
 * @param audio 当前帧音频能量特征
 * @param transition 可选跨段转场描述符（用于 beat-flash 闪白瞬间瞬时托底）
 */
export const computeTextLegibilityProtection = (
  scene: MusicVisualScene,
  audio: Pick<EngineAudioFrame, 'bass' | 'mid' | 'high' | 'beat'>,
  transition?: ShaderTransitionSpec | null
): TextLegibilityProfile => {
  const bgLuma = computeHexLuminance(scene.palette.bg, [0.04, 0.06, 0.1]);
  const c1Luma = computeHexLuminance(scene.palette.c1, [0.1, 0.2, 0.3]);
  const c2Luma = computeHexLuminance(scene.palette.c2, [0.22, 0.56, 0.54]);
  const c3Luma = computeHexLuminance(scene.palette.c3, [0.06, 0.1, 0.16]);
  const accentLuma = computeHexLuminance(scene.palette.accent, [0.43, 0.9, 0.72]);

  const paletteBrightness = Math.min(
    1,
    bgLuma * 0.26 + Math.max(c1Luma, c2Luma) * 0.38 + c3Luma * 0.12 + accentLuma * 0.24
  );
  const shaderRisk = HIGH_CONTRAST_SHADER_RISK[scene.shaderId] ?? 0.2;
  const bandEnergy = Math.min(1, audio.bass * 0.45 + audio.mid * 0.35 + audio.high * 0.2);
  const beatPressure = Math.min(1, audio.beat * 0.62 + bandEnergy * 0.38);
  const intensityFactor = Math.min(1.25, Math.max(0.75, 0.78 + scene.intensity * 0.26));

  let flashIntensity = 0;
  if (transition && transition.progress > 0 && transition.progress < 1) {
    flashIntensity = computeTransitionBlend(transition.progress, transition.style).flashIntensity;
  }

  const basePressure = Math.min(
    1,
    (paletteBrightness * 0.44 + shaderRisk + beatPressure * 0.22) * intensityFactor + flashIntensity * 0.55
  );

  const [bgR, bgG, bgB] = hexToRgb01(scene.palette.bg, [0.03, 0.05, 0.08]);
  // 衬底采用场景深暗色调与纯夜黑的 25/75 融合，确保羽化边缘自然融入画面、毫无脏块感
  const scrimRgb: [number, number, number] = [
    Math.round(bgR * 255 * 0.22 + 4),
    Math.round(bgG * 255 * 0.22 + 6),
    Math.round(bgB * 255 * 0.22 + 10),
  ];

  return {
    titleScrimAlpha: Math.min(0.68, Math.max(0.24, 0.2 + basePressure * 0.42)),
    lyricScrimAlpha: scene.enableLyricGuard === false ? 0 : Math.min(0.74, Math.max(0.28, 0.24 + basePressure * 0.45)),
    strokeAlpha: Math.min(0.6, Math.max(0.26, 0.22 + basePressure * 0.34)),
    shadowAlpha: Math.min(0.92, Math.max(0.62, 0.58 + basePressure * 0.3)),
    scrimRgb,
  };
};

/**
 * 在指定椭圆区域绘制四段平滑羽化的无边界压暗衬底，保护前景白字不被高能亮边切割
 */
export const drawSoftLegibilityScrim = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number,
  rgb: [number, number, number]
): void => {
  if (rx <= 2 || ry <= 2 || alpha <= 0.01) {
    return;
  }

  const [r, g, b] = rgb;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.42, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.72).toFixed(3)})`);
  grad.addColorStop(0.75, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.24).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

/**
 * 按最大宽度等比收窄字号（替代 Canvas maxWidth 强行横向压扁），确保超长歌名或竖屏长歌词清晰不畸变
 */
export const resolveFitFontSize = (
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  baseSize: number,
  minSize: number,
  fontStack: string,
  maxWidth: number
): number => {
  ctx.font = `${weight} ${baseSize}px ${fontStack}`;
  const measured = ctx.measureText(text).width;
  if (measured <= maxWidth || measured <= 1) {
    return baseSize;
  }
  return Math.max(minSize, Math.floor((baseSize * maxWidth) / measured));
};

/**
 * 将十六进制颜色与指定透明度转换为 Canvas 2D 标准 `rgba(...)` 字符串
 */
export const hexToRgba = (
  hex: string,
  alpha: number,
  fallback: [number, number, number] = [0.43, 0.9, 0.72]
): string => {
  const [r, g, b] = hexToRgb01(hex, fallback);
  const clampedAlpha = Math.min(1, Math.max(0, alpha));
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${clampedAlpha.toFixed(3)})`;
};

/**
 * 将秒数格式化为固定宽度的 `MM:SS` 时间码
 */
export const formatClockTime = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

/**
 * 绘制标准圆角矩形路径（兼容任意 Chromium Canvas 2D 环境）
 */
export const traceRoundedRectPath = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void => {
  const r = Math.min(radius, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

/**
 * 将封面图按等比居中裁切（cover-fit）填满目标矩形区域，杜绝拉伸变形
 */
export const drawCoverImageFit = (
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  x: number,
  y: number,
  w: number,
  h: number
): void => {
  const srcW =
    image instanceof HTMLImageElement
      ? image.naturalWidth || image.width
      : 'width' in image && typeof image.width === 'number'
        ? image.width
        : w;
  const srcH =
    image instanceof HTMLImageElement
      ? image.naturalHeight || image.height
      : 'height' in image && typeof image.height === 'number'
        ? image.height
        : h;

  if (srcW <= 0 || srcH <= 0) {
    return;
  }

  const srcAspect = srcW / srcH;
  const dstAspect = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (srcAspect > dstAspect) {
    sw = srcH * dstAspect;
    sx = (srcW - sw) * 0.5;
  } else if (srcAspect < dstAspect) {
    sh = srcW / dstAspect;
    sy = (srcH - sh) * 0.5;
  }

  ctx.drawImage(image, sx, sy, sw, sh, x, y, w, h);
};

/**
 * 在画布中绘制带平滑圆角端点的单条声场光轨路径
 */
export const traceSoundWavePath = (
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  width: number,
  timeSec: number,
  audio: EngineAudioFrame,
  amplitude: number,
  phaseShift: number,
  invert: boolean
): void => {
  const sampleCount = 48;
  const spectrum = audio.spectrum;
  const specLen = Math.max(1, spectrum.length);

  ctx.beginPath();
  for (let i = 0; i <= sampleCount; i += 1) {
    const u = i / sampleCount;
    const x = centerX - width * 0.5 + u * width;
    // 两端平滑收束至零，中间根据 8D 声像方位产生焦点偏移
    const edgeEnvelope = Math.pow(Math.sin(u * Math.PI), 1.35);
    const panFocus = Math.exp(-Math.pow((u - (0.5 + audio.pan * 0.24)) * 2.4, 2));
    const binIdx = Math.min(specLen - 1, Math.floor(Math.abs(u - 0.5) * 2 * specLen));
    const binEnergy = spectrum[binIdx] ?? 0.24;

    const carrier =
      Math.sin(u * 13.5 + timeSec * 3.4 + phaseShift + audio.pan * 2.2) * 0.68 +
      Math.cos(u * 23.0 - timeSec * 5.2 + phaseShift * 1.4) * 0.32;
    const rawDy =
      carrier * edgeEnvelope * (0.45 + panFocus * 0.65) * (amplitude * (0.35 + binEnergy * 0.95 + audio.bass * 0.45));
    const y = centerY + (invert ? -rawDy : rawDy);

    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
};
