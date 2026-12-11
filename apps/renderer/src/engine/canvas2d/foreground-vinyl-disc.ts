import type { MusicVisualScene } from '@prismreel/shared';
import type { EngineAudioFrame } from '@/types';
import { hexToRgba, drawCoverImageFit } from './foreground-utils';

/**
 * 绘制拟物旋转黑胶唱片主体（支持 8D 高光偏转、精细纹路与低频节拍呼吸）
 */
export const drawVinylDisc = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  effectiveTime: number,
  audio: EngineAudioFrame,
  scene: MusicVisualScene,
  accent: string,
  coverImage: CanvasImageSource | null = null
): void => {
  ctx.save();
  ctx.translate(cx, cy);

  // 背后氛围光晕（随低频轻柔呼吸）
  const glowScale = 1.46 + audio.bass * 0.14 * scene.intensity;
  const backGlow = ctx.createRadialGradient(0, 0, radius * 0.62, 0, 0, radius * glowScale);
  backGlow.addColorStop(0, hexToRgba(accent, 0.28 + audio.beat * 0.12));
  backGlow.addColorStop(0.65, hexToRgba(scene.palette.c1, 0.12));
  backGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = backGlow;
  ctx.beginPath();
  ctx.arc(0, 0, radius * glowScale, 0, Math.PI * 2);
  ctx.fill();

  // 唱片本体暗色阴影与磨砂黑底盘
  ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 12;
  const discGrad = ctx.createRadialGradient(-radius * 0.25, -radius * 0.25, radius * 0.1, 0, 0, radius);
  discGrad.addColorStop(0, '#181c20');
  discGrad.addColorStop(0.55, '#0c0e11');
  discGrad.addColorStop(1, '#060709');
  ctx.fillStyle = discGrad;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // 随 8D 声像方位偏转的各向异性圆锥高光
  if (typeof ctx.createConicGradient === 'function') {
    const conic = ctx.createConicGradient(-0.78 + audio.pan * 0.42, 0, 0);
    conic.addColorStop(0, 'rgba(255, 255, 255, 0)');
    conic.addColorStop(0.11, 'rgba(255, 255, 255, 0.18)');
    conic.addColorStop(0.22, 'rgba(255, 255, 255, 0)');
    conic.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
    conic.addColorStop(0.61, 'rgba(255, 255, 255, 0.14)');
    conic.addColorStop(0.73, 'rgba(255, 255, 255, 0)');
    conic.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = conic;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // 外圈倒角微光边
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.8, 0, Math.PI * 2);
  ctx.stroke();

  // 确定性角速度旋转（零累加，任意时间点精确对应）
  ctx.rotate(effectiveTime * 0.56);

  // 细密黑胶音轨沟槽
  for (let g = 0.42; g <= 0.93; g += 0.048) {
    ctx.strokeStyle = g > 0.86 ? 'rgba(255, 255, 255, 0.07)' : 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, radius * g, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 唱片旋转视觉参考微弧（确保匀速转动肉眼清晰可感）
  ctx.strokeStyle = hexToRgba(accent, 0.36);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.68, -0.35, 0.35);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.68, Math.PI - 0.35, Math.PI + 0.35);
  ctx.stroke();

  // 中央定制唱片厂牌圆标（开启智能封面时直接印制真实专辑封面盘贴）
  const labelR = radius * 0.34 * (1 + audio.beat * 0.035);
  if (coverImage) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, labelR, 0, Math.PI * 2);
    ctx.clip();
    drawCoverImageFit(ctx, coverImage, -labelR, -labelR, labelR * 2, labelR * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
    ctx.fillRect(-labelR, -labelR, labelR * 2, labelR * 2);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, 0, labelR, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    const labelGrad = ctx.createLinearGradient(-labelR, -labelR, labelR, labelR);
    labelGrad.addColorStop(0, accent);
    labelGrad.addColorStop(0.55, scene.palette.c1 || '#175761');
    labelGrad.addColorStop(1, '#101518');
    ctx.fillStyle = labelGrad;
    ctx.beginPath();
    ctx.arc(0, 0, labelR, 0, Math.PI * 2);
    ctx.fill();

    // 厂牌装饰内环与方位标记点
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, labelR * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.arc(labelR * 0.52, 0, Math.max(1.8, radius * 0.022), 0, Math.PI * 2);
    ctx.fill();
  }

  // 中心金属轴孔
  ctx.fillStyle = '#090b0d';
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.072, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.072, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
};
