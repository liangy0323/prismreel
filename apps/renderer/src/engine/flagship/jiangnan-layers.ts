import type { JiangnanPaintLayers, LanternLightPoint } from '@/types';
/**
 * 烟雨江南 — 确定性江南水乡建筑、半月石拱桥、乌篷小舟与水墨垂柳高精度画层生成器（纯 TS，零外部图片）
 *
 * 约定统一水岸地平线位于画布高度 `JIANGNAN_WATERLINE_TOP_RATIO = 0.58`（Canvas 2D 自顶向下，对应 WebGL UV.y = 0.42）：
 * - `farTown`：层叠青黛淡墨远山、轻笼薄雾的五层江南古塔与疏朗远岸飞檐剪影（桥洞后方保留空灵烟水留白）；
 * - `mainScene`：左岸阶梯粉墙黛瓦马头墙与绿竹、标志性半月青石拱桥（含放射拱券石、桥头石灯与油纸伞行者）、
 *   开阔水面上的乌篷船与船头渔灯、右岸错落双层临水古茶楼（雨渍粉墙、暖琥珀雕花格扇窗、朱红纸灯笼、茶楼匾额、河埠石阶）；
 * - `willow`：前景自然收锋的水墨苍柳枝干与双景深柔垂烟柳叶幕（独立成层供 WebGL2 实时微风轻摇）。
 */

/**
 * 烟雨江南各离屏画层共用的绘制宽度，单位为像素。
 */
export const JIANGNAN_LAYER_W = 1600;
/**
 * 烟雨江南各离屏画层共用的绘制高度，单位为像素。
 */
export const JIANGNAN_LAYER_H = 900;

/**
 * 水岸线相对画布顶部的比例（Canvas 2D 坐标系），对应 GLSL uv.y = 1 - 0.58 = 0.42
 */
export const JIANGNAN_WATERLINE_TOP_RATIO = 0.58;

/**
 * 与绘制的灯笼、暖窗与船头渔灯一一对应的精确光源表（供 WebGL2 渲染体积雾光晕、斜雨暖光反光与水面倒影）
 */
export const JIANGNAN_LANTERN_LIGHTS: readonly LanternLightPoint[] = [
  // 0: 右岸茶楼二楼左檐朱红纸灯笼
  { x: 0.674, y: 1 - 0.362, radius: 0.135, intensity: 1.05, color: [1.0, 0.46, 0.16] },
  // 1: 右岸茶楼二楼右檐朱红纸灯笼
  { x: 0.902, y: 1 - 0.358, radius: 0.13, intensity: 0.98, color: [1.0, 0.44, 0.15] },
  // 2: 右岸茶楼二楼中央暖琥珀雕花大窗
  { x: 0.79, y: 1 - 0.386, radius: 0.185, intensity: 0.85, color: [1.0, 0.66, 0.26] },
  // 3: 右岸茶楼一楼临水红灯与暖光茶室敞窗
  { x: 0.722, y: 1 - 0.495, radius: 0.155, intensity: 0.96, color: [1.0, 0.55, 0.2] },
  // 4: 开阔河面乌篷船船头渔灯（与船篷拉开清晰间距，水面倒影极富诗意）
  { x: 0.542, y: 1 - 0.542, radius: 0.115, intensity: 1.05, color: [1.0, 0.56, 0.2] },
  // 5: 青石拱桥左桥头石灯笼
  { x: 0.206, y: 1 - 0.495, radius: 0.11, intensity: 0.78, color: [1.0, 0.6, 0.24] },
  // 6: 左岸临水粉墙民居暖窗与檐灯
  { x: 0.098, y: 1 - 0.452, radius: 0.13, intensity: 0.84, color: [1.0, 0.58, 0.22] },
];

const hash1 = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
};

const createCanvas = (): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } => {
  const canvas = document.createElement('canvas');
  canvas.width = JIANGNAN_LAYER_W;
  canvas.height = JIANGNAN_LAYER_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('[PrismReel Engine] 无法创建烟雨江南画层 2D 上下文');
  }
  return { canvas, ctx };
};

/**
 * 绘制雨浸质感的江南粉墙（青黛暮色灰白粉墙 + 岁月水渍 + 雨水纵痕 + 深重屋檐投射阴影）
 */
const paintWeatheredPlasterWall = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bright = 1,
  seed = 1
): void => {
  ctx.save();
  const topR = Math.round(86 * bright);
  const topG = Math.round(110 * bright);
  const topB = Math.round(116 * bright);
  const midR = Math.round(62 * bright);
  const midG = Math.round(84 * bright);
  const midB = Math.round(90 * bright);
  const botR = Math.round(30 * bright);
  const botG = Math.round(45 * bright);
  const botB = Math.round(50 * bright);

  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, `rgb(${topR}, ${topG}, ${topB})`);
  grad.addColorStop(0.55, `rgb(${midR}, ${midG}, ${midB})`);
  grad.addColorStop(1, `rgb(${botR}, ${botG}, ${botB})`);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // 岁月斑驳湿润洇痕
  const stainCount = Math.max(10, Math.round((w * h) / 1800));
  for (let i = 0; i < stainCount; i += 1) {
    const sx = x + hash1(seed * 13.7 + i * 3.1) * w;
    const sy = y + hash1(seed * 19.3 + i * 5.7) * h;
    const sr = 12 + hash1(seed * 7.1 + i * 11.3) * 32;
    const dark = hash1(seed * 23.9 + i * 2.7) > 0.35;
    const rg = ctx.createRadialGradient(sx, sy, 1, sx, sy, sr);
    if (dark) {
      rg.addColorStop(0, 'rgba(10, 20, 24, 0.15)');
      rg.addColorStop(1, 'rgba(10, 20, 24, 0)');
    } else {
      rg.addColorStop(0, 'rgba(150, 184, 190, 0.10)');
      rg.addColorStop(1, 'rgba(150, 184, 190, 0)');
    }
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // 檐口渗落的雨水灰渍条纹
  const streakCount = Math.max(7, Math.round(w / 12));
  for (let i = 0; i < streakCount; i += 1) {
    const lx = x + hash1(seed * 41.1 + i * 6.3) * w;
    const len = h * (0.25 + hash1(seed * 53.7 + i * 9.1) * 0.68);
    const sg = ctx.createLinearGradient(lx, y, lx, y + len);
    sg.addColorStop(0, 'rgba(8, 16, 20, 0.34)');
    sg.addColorStop(1, 'rgba(8, 16, 20, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(lx, y, 2 + hash1(seed + i) * 3.2, len);
  }

  // 深重厚实的顶部飞檐落影
  const eaveShadow = ctx.createLinearGradient(0, y, 0, y + Math.min(38, h * 0.38));
  eaveShadow.addColorStop(0, 'rgba(5, 11, 14, 0.78)');
  eaveShadow.addColorStop(1, 'rgba(5, 11, 14, 0)');
  ctx.fillStyle = eaveShadow;
  ctx.fillRect(x, y, w, Math.min(38, h * 0.38));

  ctx.restore();
};

/**
 * 在雨湿粉墙与木檐上叠加温润琥珀暖光漫反射回光
 */
const paintWarmWallSpill = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  alpha = 0.36
): void => {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const g = ctx.createRadialGradient(cx, cy, radius * 0.06, cx, cy, radius);
  g.addColorStop(0, `rgba(255, 168, 72, ${alpha.toFixed(3)})`);
  g.addColorStop(0.45, `rgba(222, 102, 34, ${(alpha * 0.45).toFixed(3)})`);
  g.addColorStop(1, 'rgba(190, 72, 22, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

/**
 * 绘制传统江南歇山飞檐黛瓦屋顶（举折反曲、湿润筒瓦银光、翘角吻兽与深墨檐底）
 */
const paintJiangnanRoof = (
  ctx: CanvasRenderingContext2D,
  centerX: number,
  eaveY: number,
  width: number,
  height: number,
  upturn: number,
  detail = 1
): void => {
  const halfW = width * 0.5;
  const ridgeHalfW = width * 0.3;
  const ridgeY = eaveY - height;

  ctx.save();
  // 檐底椽木托影
  ctx.fillStyle = `rgba(6, 12, 15, ${(0.92 * detail).toFixed(3)})`;
  ctx.beginPath();
  ctx.moveTo(centerX - halfW * 0.88, eaveY + 3);
  ctx.lineTo(centerX + halfW * 0.88, eaveY + 3);
  ctx.lineTo(centerX + halfW * 0.8, eaveY + 12);
  ctx.lineTo(centerX - halfW * 0.8, eaveY + 12);
  ctx.closePath();
  ctx.fill();

  // 深黛湿瓦渐变（顶承雨夜冷天光，底沉浓墨）
  const roofGrad = ctx.createLinearGradient(0, ridgeY, 0, eaveY + 8);
  const topR = Math.round(30 + (1 - detail) * 28);
  const topG = Math.round(48 + (1 - detail) * 32);
  const topB = Math.round(56 + (1 - detail) * 34);
  const midR = Math.round(15 + (1 - detail) * 20);
  const midG = Math.round(26 + (1 - detail) * 24);
  const midB = Math.round(32 + (1 - detail) * 26);
  const botR = Math.round(7 + (1 - detail) * 14);
  const botG = Math.round(13 + (1 - detail) * 18);
  const botB = Math.round(17 + (1 - detail) * 20);
  roofGrad.addColorStop(0, `rgb(${topR}, ${topG}, ${topB})`);
  roofGrad.addColorStop(0.52, `rgb(${midR}, ${midG}, ${midB})`);
  roofGrad.addColorStop(1, `rgb(${botR}, ${botG}, ${botB})`);

  ctx.fillStyle = roofGrad;
  ctx.beginPath();
  ctx.moveTo(centerX - halfW - upturn * 0.92, eaveY - upturn);
  ctx.quadraticCurveTo(centerX - halfW * 0.56, eaveY - height * 0.22, centerX - ridgeHalfW, ridgeY);
  ctx.quadraticCurveTo(centerX, ridgeY + height * 0.09, centerX + ridgeHalfW, ridgeY);
  ctx.quadraticCurveTo(centerX + halfW * 0.56, eaveY - height * 0.22, centerX + halfW + upturn * 0.92, eaveY - upturn);
  ctx.quadraticCurveTo(centerX + halfW * 0.9, eaveY + 7, centerX + halfW * 0.72, eaveY + 5);
  ctx.lineTo(centerX - halfW * 0.72, eaveY + 5);
  ctx.quadraticCurveTo(centerX - halfW * 0.9, eaveY + 7, centerX - halfW - upturn * 0.92, eaveY - upturn);
  ctx.closePath();
  ctx.fill();

  // 湿润筒瓦细密垄线与滴水瓦当
  if (detail > 0.5) {
    const tileStep = Math.max(5.5, width / 44);
    for (let x = centerX - halfW * 0.82; x <= centerX + halfW * 0.82; x += tileStep) {
      const ratio = (x - centerX) / halfW;
      const topX = centerX + ratio * ridgeHalfW * 1.12;
      ctx.strokeStyle = `rgba(155, 198, 206, ${(0.12 * detail).toFixed(3)})`;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(topX, ridgeY + 3);
      ctx.quadraticCurveTo((topX + x) * 0.5, (ridgeY + eaveY) * 0.56, x, eaveY + 3);
      ctx.stroke();

      ctx.fillStyle = 'rgba(6, 12, 15, 0.88)';
      ctx.beginPath();
      ctx.arc(x, eaveY + 5.5, 2.2, 0, Math.PI);
      ctx.fill();
    }
  }

  // 正脊双端翘尾吻兽
  if (detail > 0.65) {
    ctx.strokeStyle = `rgba(168, 206, 214, ${(0.34 * detail).toFixed(3)})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(centerX - ridgeHalfW - 6, ridgeY - 6);
    ctx.quadraticCurveTo(centerX - ridgeHalfW, ridgeY + 2, centerX - ridgeHalfW + 10, ridgeY + 1);
    ctx.moveTo(centerX + ridgeHalfW + 6, ridgeY - 6);
    ctx.quadraticCurveTo(centerX + ridgeHalfW, ridgeY + 2, centerX + ridgeHalfW - 10, ridgeY + 1);
    ctx.stroke();
  }

  // 雨湿屋脊银青勾边
  ctx.strokeStyle = `rgba(174, 212, 218, ${(0.36 * detail).toFixed(3)})`;
  ctx.lineWidth = detail > 0.6 ? 2.0 : 1.2;
  ctx.beginPath();
  ctx.moveTo(centerX - halfW - upturn * 0.92, eaveY - upturn);
  ctx.quadraticCurveTo(centerX - halfW * 0.56, eaveY - height * 0.22, centerX - ridgeHalfW, ridgeY);
  ctx.quadraticCurveTo(centerX, ridgeY + height * 0.09, centerX + ridgeHalfW, ridgeY);
  ctx.quadraticCurveTo(centerX + halfW * 0.56, eaveY - height * 0.22, centerX + halfW + upturn * 0.92, eaveY - upturn);
  ctx.stroke();

  ctx.restore();
};

/**
 * 绘制中式暖琥珀雕花隔扇木窗（深邃浓郁烛火琥珀层次 + 室内朦胧屏风柱影 + 精致步步锦窗棂，绝不惨白过曝）
 */
const paintGlowingLatticeWindow = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cols: number,
  rows: number,
  warmth = 1,
  archedTop = false
): void => {
  ctx.save();
  // 深黑漆实木窗框与外槛
  ctx.fillStyle = '#0a1013';
  ctx.fillRect(x - 5, y - 5, w + 10, h + 10);
  ctx.fillStyle = '#142024';
  ctx.fillRect(x - 7, y + h + 3, w + 14, 5);

  // 浓郁温润的烛火琥珀橙金渐变（拒绝高光惨白，保留饱满国风暖橙韵味）
  const winGrad = ctx.createRadialGradient(
    x + w * 0.5,
    y + h * 0.64,
    2,
    x + w * 0.5,
    y + h * 0.5,
    Math.max(w, h) * 0.8
  );
  winGrad.addColorStop(0, `rgba(255, 214, 126, ${(0.96 * warmth).toFixed(3)})`);
  winGrad.addColorStop(0.46, `rgba(232, 134, 46, ${(0.92 * warmth).toFixed(3)})`);
  winGrad.addColorStop(0.84, `rgba(156, 62, 18, ${(0.88 * warmth).toFixed(3)})`);
  winGrad.addColorStop(1, `rgba(92, 32, 10, ${(0.86 * warmth).toFixed(3)})`);
  ctx.fillStyle = winGrad;
  ctx.fillRect(x, y, w, h);

  // 室内温暖剪影层次（隐约门柱、茶案与垂帘，让窗户拥有“屋里有人”的电影景深）
  ctx.fillStyle = 'rgba(54, 18, 6, 0.28)';
  ctx.fillRect(x, y, w, h * 0.18);
  ctx.fillRect(x + w * 0.16, y + h * 0.52, w * 0.13, h * 0.48);
  ctx.fillRect(x + w * 0.72, y + h * 0.6, w * 0.12, h * 0.4);

  // 窗纸上投下竹影，枝叶与边框在同一画层，水中也能映出细节。
  if (w > 76) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x + w * 0.16, y + h);
    ctx.scale(h / 64, h / 64);
    ctx.strokeStyle = 'rgba(38, 18, 12, 0.62)';
    ctx.fillStyle = 'rgba(42, 21, 14, 0.54)';
    for (let i = 0; i < 3; i++) {
      ctx.rotate(0.38);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(2, -38, -9, -64);
      ctx.stroke();
      for (let n = 1; n <= 8; n++) {
        const side = n % 2 === 0 ? 1 : -1;
        const py = -12 - n * 5;
        const px = -n * n * 0.06;
        const len = side * (10 + hash1(i * 8 + n) * 12);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(px + len * 0.55, py - 14, px + len, py - 6);
        ctx.quadraticCurveTo(px + len * 0.5, py - 10, px, py);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 拱形或中式回纹窗棂
  ctx.strokeStyle = 'rgba(14, 18, 20, 0.94)';
  ctx.lineWidth = 2.4;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  for (let c = 1; c < cols; c += 1) {
    const lx = x + (w * c) / cols;
    ctx.lineWidth = c % 2 === 0 ? 2.6 : 1.5;
    ctx.beginPath();
    ctx.moveTo(lx, y);
    ctx.lineTo(lx, y + h);
    ctx.stroke();
  }
  for (let r = 1; r < rows; r += 1) {
    const ly = y + (h * r) / rows;
    ctx.lineWidth = r === 1 ? 2.4 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x, ly);
    ctx.lineTo(x + w, ly);
    ctx.stroke();
  }

  // 顶排窗格做内嵌回纹，保留中央窗纸的透光面积。
  for (let c = 0; c < cols; c++) {
    const cellW = w / cols;
    const cellH = h / rows;
    if (cellW > 10 && cellH > 9) {
      ctx.strokeRect(x + c * cellW + 3, y + 3, cellW - 6, cellH - 6);
    }
  }

  // 上格传统中式角花或月门弧饰
  ctx.strokeStyle = 'rgba(18, 22, 24, 0.78)';
  ctx.lineWidth = 1.4;
  if (archedTop) {
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.68, Math.min(w, h) * 0.46, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
  } else {
    ctx.strokeRect(x + 5, y + 5, w - 10, h * 0.3);
  }

  ctx.restore();
};

/**
 * 绘制传统江南朱红暖纱纸灯笼（高饱和朱砂红体 + 暖金灯芯 + 黑漆帽盖 + 朱红丝穗）
 */
const paintHangingLantern = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  cordLen: number
): void => {
  ctx.save();
  ctx.strokeStyle = 'rgba(12, 18, 20, 0.94)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x, y - ry - cordLen);
  ctx.lineTo(x, y - ry);
  ctx.stroke();

  // 近场暖橘柔光外晕
  const aura = ctx.createRadialGradient(x, y, rx * 0.2, x, y, ry * 3.0);
  aura.addColorStop(0, 'rgba(255, 160, 68, 0.44)');
  aura.addColorStop(0.45, 'rgba(220, 74, 24, 0.18)');
  aura.addColorStop(1, 'rgba(210, 62, 18, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(x, y, ry * 3.0, 0, Math.PI * 2);
  ctx.fill();

  // 饱满的朱红暖金灯笼本体（中心温黄，灯身艳而不俗的古典朱砂红）
  const bodyGrad = ctx.createRadialGradient(x, y, 1, x, y, ry * 1.15);
  bodyGrad.addColorStop(0, '#ffefb8');
  bodyGrad.addColorStop(0.32, '#ff9836');
  bodyGrad.addColorStop(0.72, '#d8361a');
  bodyGrad.addColorStop(1, '#7c140c');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // 细竹灯骨
  ctx.strokeStyle = 'rgba(68, 12, 6, 0.52)';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.ellipse(x, y, rx * 0.48, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  // 黑漆帽盖与朱红丝穗
  ctx.fillStyle = '#0e1316';
  ctx.fillRect(x - rx * 0.5, y - ry - 3, rx, 4.5);
  ctx.fillRect(x - rx * 0.44, y + ry - 1.5, rx * 0.88, 4);

  ctx.strokeStyle = '#c83418';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(x, y + ry + 2);
  ctx.lineTo(x, y + ry + 15);
  ctx.stroke();
  ctx.restore();
};

/**
 * 绘制烟雨石桥上手撑古典油纸伞的诗意行者剪影（温润朱红/素琥珀油纸伞，水面同步倒映出绝美诗意）
 */
const paintUmbrellaTraveler = (ctx: CanvasRenderingContext2D, footX: number, footY: number): void => {
  ctx.save();
  const h = 50;

  // 1. 古典微透暖光的朱赭/素金油纸伞（在青黛烟雨中极其点睛！）
  const umbX = footX + 3;
  const umbY = footY - h + 3;
  ctx.save();
  ctx.translate(umbX, umbY);
  ctx.rotate(-0.12);
  ctx.scale(1.17, 1.25);

  const umbGrad = ctx.createRadialGradient(0, -3, 2, 0, 0, 23);
  umbGrad.addColorStop(0, '#f2cfa0');
  umbGrad.addColorStop(0.55, '#c6734b');
  umbGrad.addColorStop(1, '#582e26');
  ctx.fillStyle = umbGrad;
  ctx.beginPath();
  ctx.moveTo(-22, 5.5);
  ctx.quadraticCurveTo(0, -14, 22, 5.5);
  ctx.quadraticCurveTo(0, 1.5, -22, 5.5);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(91, 32, 22, 0.68)';
  ctx.lineWidth = 0.7;
  for (let n = -3; n <= 3; n++) {
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.quadraticCurveTo(n * 4, -2, n * 6, 3.7 + n * n * 0.14);
    ctx.stroke();
  }
  ctx.fillStyle = '#452d22';
  ctx.fillRect(-0.8, -6.5, 1.6, 3);

  // 细竹伞沿银青雨光
  ctx.strokeStyle = 'rgba(236, 224, 206, 0.52)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-21, 5);
  ctx.quadraticCurveTo(0, -13.2, 21, 5);
  ctx.stroke();

  // 伞柄
  ctx.strokeStyle = '#10181c';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(-2, 20);
  ctx.stroke();
  ctx.restore();

  // 2. 修长清雅的国风长袍行者剪影
  ctx.fillStyle = '#0b1418';
  ctx.beginPath();
  ctx.arc(footX, footY - h + 11, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(footX - 4.5, footY - h + 15);
  ctx.quadraticCurveTo(footX + 2, footY - h + 14, footX + 5.5, footY - h + 18);
  ctx.quadraticCurveTo(footX + 7, footY - 12, footX + 9, footY);
  ctx.lineTo(footX - 10, footY);
  ctx.quadraticCurveTo(footX - 6.5, footY - 14, footX - 4.5, footY - h + 15);
  ctx.closePath();
  ctx.fill();

  // 执伞的袖口与风吹起的衣带。
  ctx.beginPath();
  ctx.moveTo(footX + 2, footY - 34);
  ctx.lineTo(footX + 10, footY - 31);
  ctx.lineTo(footX + 6, footY - 22);
  ctx.lineTo(footX, footY - 23);
  ctx.fill();
  ctx.fillStyle = '#823e32';
  ctx.beginPath();
  ctx.moveTo(footX + 2, footY - 35);
  ctx.bezierCurveTo(footX - 12, footY - 30, footX - 13, footY - 22, footX - 28, footY - 24);
  ctx.quadraticCurveTo(footX - 18, footY - 16, footX + 2, footY - 32);
  ctx.fill();

  // 右缘一丝极淡暖灯回光
  ctx.strokeStyle = 'rgba(244, 170, 92, 0.34)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(footX + 5, footY - h + 18);
  ctx.quadraticCurveTo(footX + 6.5, footY - 12, footX + 8, footY - 1);
  ctx.stroke();

  ctx.restore();
};

/**
 * 绘制标志性江南半月青石拱桥（略左移至 x=0.352，为右侧乌篷船与远方古塔留出呼吸大气的开阔河面！）
 */
const paintStoneArchBridge = (ctx: CanvasRenderingContext2D, waterY: number): void => {
  const cx = Math.round(JIANGNAN_LAYER_W * 0.352); // 563
  const spanHalf = 248; // [315, 811]
  const archR = 108;
  const crownY = waterY - archR - 27;

  const evalDeckY = (x: number): number => {
    const u = (x - cx) / spanHalf;
    return crownY + u * u * (waterY - 24 - crownY);
  };

  ctx.save();
  // 1. 桥身主体轮廓（中央严格镂空标准半圆桥洞直抵水岸）
  ctx.beginPath();
  ctx.moveTo(cx - spanHalf, waterY + 2);
  ctx.lineTo(cx - spanHalf, waterY - 24);
  ctx.quadraticCurveTo(cx - spanHalf * 0.48, crownY - 6, cx, crownY);
  ctx.quadraticCurveTo(cx + spanHalf * 0.48, crownY - 6, cx + spanHalf, waterY - 24);
  ctx.lineTo(cx + spanHalf, waterY + 2);
  ctx.lineTo(cx + archR, waterY + 2);
  ctx.arc(cx, waterY + 2, archR, 0, Math.PI, true);
  ctx.closePath();

  const stoneGrad = ctx.createLinearGradient(0, crownY, 0, waterY);
  stoneGrad.addColorStop(0, '#364c52');
  stoneGrad.addColorStop(0.5, '#1e3036');
  stoneGrad.addColorStop(1, '#0e191d');
  ctx.fillStyle = stoneGrad;
  ctx.fill();

  // 2. 桥身内部湿润青石砖砌肌理、风化斑驳与近水青苔潮线
  ctx.save();
  ctx.clip();
  for (let row = 0; row < 9; row += 1) {
    const sy = crownY + 12 + row * 16;
    const offset = (row % 2) * 19;
    for (let sx = cx - spanHalf - 20 + offset; sx < cx + spanHalf + 20; sx += 38) {
      const shade = (hash1(row * 31 + sx * 0.13) - 0.5) * 20;
      ctx.fillStyle =
        shade > 0
          ? `rgba(150, 188, 196, ${(shade * 0.006).toFixed(3)})`
          : `rgba(6, 14, 16, ${(-shade * 0.016).toFixed(3)})`;
      ctx.fillRect(sx + 1, sy + 1, 36, 14);
    }
    ctx.strokeStyle = 'rgba(8, 15, 18, 0.52)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - spanHalf, sy);
    ctx.lineTo(cx + spanHalf, sy);
    ctx.stroke();

    for (let sx = cx - spanHalf + offset; sx < cx + spanHalf; sx += 38) {
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, sy + 16);
      ctx.stroke();
    }
  }

  // 固定种子的石面斑驳，仅在建场时绘制，桥洞轮廓由当前裁剪区保护。
  for (let i = 1; i <= 3800; i++) {
    const px = cx + (hash1(i * 2.3) - 0.5) * spanHalf * 2;
    const py = waterY - hash1(i * 3.7) * 148;
    ctx.fillStyle = i % 3 ? 'rgba(9, 23, 22, 0.22)' : 'rgba(176, 201, 190, 0.21)';
    ctx.fillRect(px, py, 0.7 + hash1(i * 5.1) * 3.1, 1.2);
  }

  // 贴水深青苔藓潮线
  const dampGrad = ctx.createLinearGradient(0, waterY - 36, 0, waterY);
  dampGrad.addColorStop(0, 'rgba(6, 16, 16, 0)');
  dampGrad.addColorStop(1, 'rgba(6, 18, 17, 0.74)');
  ctx.fillStyle = dampGrad;
  ctx.fillRect(cx - spanHalf, waterY - 36, spanHalf * 2, 38);

  // 桥右翼承接船灯与右岸茶楼的一缕温柔暖金反光
  paintWarmWallSpill(ctx, cx + archR + 72, waterY - 34, 175, 0.28);
  ctx.restore();

  // 3. 放射状拱券石块精雕
  const voussoirs = 23;
  for (let i = 0; i < voussoirs; i += 1) {
    const a0 = Math.PI + (i / voussoirs) * Math.PI;
    const a1 = Math.PI + ((i + 1) / voussoirs) * Math.PI;
    const am = (a0 + a1) * 0.5;
    const tone = 44 + Math.round(hash1(i * 17.3) * 24);
    ctx.strokeStyle = `rgba(${tone}, ${tone + 18}, ${tone + 24}, 0.78)`;
    ctx.lineWidth = 9.5;
    ctx.beginPath();
    ctx.arc(cx, waterY + 2, archR + 4.8, a0 + 0.008, a1 - 0.008, false);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(8, 15, 18, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a0) * archR, waterY + 2 + Math.sin(a0) * archR);
    ctx.lineTo(cx + Math.cos(a0) * (archR + 11.5), waterY + 2 + Math.sin(a0) * (archR + 11.5));
    ctx.stroke();

    if (am > Math.PI * 1.54) {
      ctx.strokeStyle = 'rgba(248, 166, 78, 0.28)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, waterY + 2, archR + 1, a0, a1, false);
      ctx.stroke();
    }
  }

  // 4. 桥顶石栏扶手与 15 根莲花望柱
  for (const [offsetY, color, lw] of [
    [-22, 'rgba(116, 152, 158, 0.76)', 4.0],
    [-18.5, 'rgba(26, 40, 46, 0.94)', 3.0],
    [-9, 'rgba(34, 50, 56, 0.9)', 2.3],
  ] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let x = cx - spanHalf + 8; x <= cx + spanHalf - 8; x += 6) {
      const y = evalDeckY(x) + offsetY;
      if (x === cx - spanHalf + 8) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const posts = 15;
  for (let i = 0; i < posts; i += 1) {
    const t = i / (posts - 1);
    const px = cx - spanHalf + 15 + t * (spanHalf * 2 - 30);
    const py = evalDeckY(px);
    ctx.fillStyle = '#1c2d33';
    ctx.fillRect(px - 2.8, py - 26, 5.6, 27);
    ctx.fillStyle = '#60828a';
    ctx.beginPath();
    ctx.arc(px, py - 28.5, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. 桥顶右侧手撑油纸伞的诗意剪影
  const travelerX = cx + 52;
  paintUmbrellaTraveler(ctx, travelerX, evalDeckY(travelerX) - 2);

  // 6. 左桥头青石小灯笼（与 JIANGNAN_LANTERN_LIGHTS[5] 对齐：x=0.206, topY=0.495）
  const lampX = JIANGNAN_LAYER_W * 0.206;
  const lampY = JIANGNAN_LAYER_H * 0.495;
  ctx.fillStyle = '#142025';
  ctx.fillRect(lampX - 4.2, lampY + 9, 8.4, waterY - lampY - 7);
  ctx.fillRect(lampX - 10, lampY + 7, 20, 4);
  paintJiangnanRoof(ctx, lampX, lampY - 9, 27, 11, 5, 0.86);
  paintHangingLantern(ctx, lampX, lampY, 6.2, 8.2, 3);

  // 7. 右桥台自然收坡石阶与几丛湿润水岸芦苇（避免桥台右端生硬垂直截断）
  const rPierX = cx + spanHalf;
  ctx.fillStyle = '#17262c';
  ctx.beginPath();
  ctx.moveTo(rPierX - 4, waterY + 2);
  ctx.lineTo(rPierX - 4, waterY - 24);
  ctx.quadraticCurveTo(rPierX + 12, waterY - 14, rPierX + 34, waterY + 2);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(12, 24, 24, 0.88)';
  ctx.lineWidth = 1.6;
  for (let r = 0; r < 7; r += 1) {
    const rx = rPierX + 6 + r * 4.2;
    const rh = 16 + hash1(r * 13.7) * 18;
    const lean = (hash1(r * 7.1) - 0.3) * 10;
    ctx.beginPath();
    ctx.moveTo(rx, waterY + 1);
    ctx.quadraticCurveTo(rx + lean * 0.5, waterY - rh * 0.55, rx + lean, waterY - rh);
    ctx.stroke();
  }

  ctx.restore();
};

/**
 * 绘制开阔河面上的经典江南乌篷船与船头挑灯（造型修长挺拔，灯篷分明，极具国风画卷灵魂）
 */
const paintMooredWupengBoat = (ctx: CanvasRenderingContext2D, waterY: number): void => {
  const bx = 948;
  const by = waterY + 2;
  const bowLampX = JIANGNAN_LAYER_W * 0.542; // 867.2（清晰伸出船艏前方，绝不糊掉船篷！）
  const bowLampY = JIANGNAN_LAYER_H * 0.542; // 487.8

  ctx.save();
  // 1. 细长优雅的江南双翘乌木船壳
  const hullGrad = ctx.createLinearGradient(bx - 92, by - 22, bx + 88, by + 2);
  hullGrad.addColorStop(0, '#223339');
  hullGrad.addColorStop(0.5, '#0e171b');
  hullGrad.addColorStop(1, '#080f12');
  ctx.fillStyle = hullGrad;
  ctx.beginPath();
  ctx.moveTo(bx - 92, by - 22);
  ctx.quadraticCurveTo(bx - 56, by + 2, bx, by + 2);
  ctx.quadraticCurveTo(bx + 54, by + 2, bx + 90, by - 16);
  ctx.quadraticCurveTo(bx + 52, by - 6, bx, by - 7);
  ctx.quadraticCurveTo(bx - 52, by - 7, bx - 92, by - 22);
  ctx.closePath();
  ctx.fill();

  // 船舷细银雨湿亮线
  ctx.strokeStyle = 'rgba(155, 192, 198, 0.34)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(bx - 90, by - 21);
  ctx.quadraticCurveTo(bx - 48, by - 7, bx, by - 7);
  ctx.quadraticCurveTo(bx + 48, by - 7, bx + 88, by - 15);
  ctx.stroke();

  // 2. 经典三节弧拱乌黑竹编船篷
  const awningGrad = ctx.createLinearGradient(0, by - 44, 0, by - 6);
  awningGrad.addColorStop(0, '#364d55');
  awningGrad.addColorStop(0.45, '#17252a');
  awningGrad.addColorStop(1, '#091114');
  ctx.fillStyle = awningGrad;
  ctx.beginPath();
  ctx.ellipse(bx + 6, by - 8, 42, 29, 0, Math.PI, 0, false);
  ctx.closePath();
  ctx.fill();

  // 船篷前舱洞透出温暖微暗烛光
  const cabinGrad = ctx.createRadialGradient(bx - 26, by - 15, 2, bx - 26, by - 15, 18);
  cabinGrad.addColorStop(0, 'rgba(255, 186, 94, 0.72)');
  cabinGrad.addColorStop(0.6, 'rgba(210, 96, 32, 0.34)');
  cabinGrad.addColorStop(1, 'rgba(200, 80, 20, 0)');
  ctx.fillStyle = cabinGrad;
  ctx.beginPath();
  ctx.ellipse(bx - 24, by - 12, 13, 18, -0.15, Math.PI * 0.9, Math.PI * 2.1);
  ctx.fill();

  // 竹编船篷筋骨分节弧线
  ctx.strokeStyle = 'rgba(164, 202, 208, 0.32)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.ellipse(bx + 6, by - 8, 42, 29, 0, Math.PI, 0, false);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(7, 13, 16, 0.8)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(bx - 12, by - 34);
  ctx.lineTo(bx - 12, by - 7);
  ctx.moveTo(bx + 8, by - 36);
  ctx.lineTo(bx + 8, by - 7);
  ctx.moveTo(bx + 26, by - 33);
  ctx.lineTo(bx + 26, by - 7);
  ctx.stroke();

  // 船尾斜倚的细长木摇橹
  ctx.strokeStyle = '#121d21';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(bx + 54, by - 14);
  ctx.lineTo(bx + 94, by - 2);
  ctx.stroke();

  // 3. 船艏向前优雅弯挑的细竹竿 + 清晰悬吊的朱红渔灯
  ctx.strokeStyle = '#101a1e';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(bx - 76, by - 17);
  ctx.quadraticCurveTo(bx - 80, bowLampY - 22, bowLampX, bowLampY - 12);
  ctx.stroke();

  paintHangingLantern(ctx, bowLampX, bowLampY, 6.4, 8.6, 4);
  paintWarmWallSpill(ctx, bowLampX + 24, by - 14, 52, 0.32);

  ctx.restore();
};

/**
 * 绘制右岸双层粉墙黛瓦临水古茶楼（错落马头墙、茶楼匾额、暖琥珀花窗、红灯笼与河埠石阶）
 */
const paintRightWatersideTeahouse = (ctx: CanvasRenderingContext2D, waterY: number): void => {
  const x0 = 1046;
  const w = 442;
  const midFloorY = waterY - 118;
  const upperY = midFloorY - 116;

  ctx.save();
  // 1. 临水青石驳岸与伸入水面的湿润河埠石阶
  const quayGrad = ctx.createLinearGradient(0, waterY - 36, 0, waterY);
  quayGrad.addColorStop(0, '#23343a');
  quayGrad.addColorStop(1, '#0b1417');
  ctx.fillStyle = quayGrad;
  ctx.fillRect(x0 - 24, waterY - 34, w + 140, 38);

  for (let s = 0; s < 4; s += 1) {
    ctx.fillStyle = s % 2 === 0 ? '#2b3e45' : '#19282e';
    ctx.fillRect(x0 - 48 + s * 10, waterY - 7 - s * 7, 44 - s * 8, 7);
    ctx.strokeStyle = 'rgba(148, 188, 194, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0 - 48 + s * 10, waterY - 7 - s * 7);
    ctx.lineTo(x0 - 4 + s * 2, waterY - 7 - s * 7);
    ctx.stroke();
  }

  // 2. 右侧高耸错落的粉墙阶梯马头墙侧翼
  paintWeatheredPlasterWall(ctx, x0 + w - 14, upperY - 70, 134, waterY - (upperY - 70) - 24, 0.88, 31);
  paintWeatheredPlasterWall(ctx, x0 + w + 56, upperY - 104, 80, waterY - (upperY - 104) - 24, 0.78, 37);
  paintJiangnanRoof(ctx, x0 + w + 24, upperY - 68, 98, 16, 8, 0.88);
  paintJiangnanRoof(ctx, x0 + w + 94, upperY - 102, 92, 16, 8, 0.82);

  // 3. 一楼临水深木水阁廊厅
  ctx.fillStyle = '#0e171b';
  ctx.fillRect(x0, midFloorY, w, waterY - midFloorY - 26);

  paintWeatheredPlasterWall(ctx, x0 + 6, midFloorY + 6, 62, waterY - midFloorY - 36, 0.78, 17);
  paintWeatheredPlasterWall(ctx, x0 + w - 68, midFloorY + 6, 62, waterY - midFloorY - 36, 0.72, 19);

  // 一楼临水暖光茶室格扇窗（左大右雅，打破死板对称）
  paintGlowingLatticeWindow(ctx, x0 + 82, midFloorY + 24, 126, 60, 5, 3, 0.96, false);
  paintGlowingLatticeWindow(ctx, x0 + 232, midFloorY + 28, 88, 56, 4, 3, 0.76, true);

  // 一楼木柱、挂落与美人靠护栏
  ctx.fillStyle = '#0a1114';
  for (const px of [x0 + 4, x0 + 70, x0 + 216, x0 + 332, x0 + w - 8]) {
    ctx.fillRect(px, midFloorY, 9, waterY - midFloorY - 14);
  }
  ctx.strokeStyle = 'rgba(12, 18, 22, 0.92)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x0 + 14, midFloorY + 11, w - 28, 10);

  ctx.fillStyle = '#111b20';
  ctx.fillRect(x0 - 8, waterY - 46, w + 18, 5);
  ctx.fillRect(x0 - 6, waterY - 35, w + 14, 4);
  for (let bx = x0; bx < x0 + w; bx += 22) {
    ctx.fillRect(bx, waterY - 46, 3, 16);
  }

  paintWarmWallSpill(ctx, x0 + 145, midFloorY + 54, 128, 0.36);
  paintWarmWallSpill(ctx, x0 + 276, midFloorY + 56, 100, 0.24);

  // 4. 一楼腰檐
  paintJiangnanRoof(ctx, x0 + w * 0.49, midFloorY + 6, w + 104, 46, 24, 0.96);

  // 5. 二楼标志性雨渍粉墙立面
  paintWeatheredPlasterWall(ctx, x0 + 24, upperY, w - 48, 112, 1.0, 23);

  ctx.fillStyle = '#0d1519';
  for (const px of [x0 + 24, x0 + 126, x0 + w - 134, x0 + w - 32]) {
    ctx.fillRect(px, upperY, 9, 112);
  }
  ctx.fillRect(x0 + 18, midFloorY - 24, w - 36, 4.5);
  for (let bx = x0 + 24; bx <= x0 + w - 28; bx += 18) {
    ctx.fillRect(bx, midFloorY - 24, 2.5, 22);
  }

  // 二楼居中阔景雕花暖窗（带月洞内棂与柔和暖琥珀质感）
  const win2Cx = JIANGNAN_LAYER_W * 0.79; // 1264
  const win2Cy = JIANGNAN_LAYER_H * 0.386; // 347.4
  paintGlowingLatticeWindow(ctx, win2Cx - 64, win2Cy - 32, 128, 65, 6, 3, 1.0, true);
  paintGlowingLatticeWindow(ctx, x0 + 46, win2Cy - 23, 62, 52, 3, 3, 0.72, false);
  paintGlowingLatticeWindow(ctx, x0 + w - 108, win2Cy - 23, 62, 52, 3, 3, 0.66, false);

  paintWarmWallSpill(ctx, win2Cx, win2Cy, 152, 0.38);
  paintWarmWallSpill(ctx, JIANGNAN_LAYER_W * 0.674, JIANGNAN_LAYER_H * 0.362, 98, 0.36);
  paintWarmWallSpill(ctx, JIANGNAN_LAYER_W * 0.902, JIANGNAN_LAYER_H * 0.358, 98, 0.32);

  // 二楼檐下黑漆金边古典匾额（极克制精致的建筑细节）
  ctx.fillStyle = '#0c1316';
  ctx.fillRect(win2Cx - 30, upperY + 4, 60, 17);
  ctx.strokeStyle = 'rgba(218, 162, 86, 0.56)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(win2Cx - 28, upperY + 6, 56, 13);

  // 6. 二楼重檐飞檐翘角黛瓦屋顶
  paintJiangnanRoof(ctx, x0 + w * 0.49, upperY + 6, w + 130, 96, 44, 1.0);
  paintJiangnanRoof(ctx, x0 + w * 0.49, upperY - 62, w * 0.54, 36, 16, 0.95);

  // 7. 屋檐下 3 盏饱含朱砂红暖晕的传统纸灯笼（与 JIANGNAN_LANTERN_LIGHTS 精确对齐）
  paintHangingLantern(ctx, JIANGNAN_LAYER_W * 0.674, JIANGNAN_LAYER_H * 0.362, 11, 15, 22);
  paintHangingLantern(ctx, JIANGNAN_LAYER_W * 0.902, JIANGNAN_LAYER_H * 0.358, 11, 15, 19);
  paintHangingLantern(ctx, JIANGNAN_LAYER_W * 0.686, JIANGNAN_LAYER_H * 0.495, 9, 12.5, 18);

  // 8. 临水停泊乌篷船
  paintMooredWupengBoat(ctx, waterY);

  ctx.restore();
};

/**
 * 绘制左岸错落粉墙黛瓦民居与阶梯马头墙（衔接拱桥左桥台）
 */
const paintLeftWatersideHouses = (ctx: CanvasRenderingContext2D, waterY: number): void => {
  ctx.save();
  const quayGrad = ctx.createLinearGradient(0, waterY - 30, 0, waterY);
  quayGrad.addColorStop(0, '#1f3036');
  quayGrad.addColorStop(1, '#0b1417');
  ctx.fillStyle = quayGrad;
  ctx.fillRect(0, waterY - 28, 336, 32);

  paintWeatheredPlasterWall(ctx, 0, waterY - 196, 98, 172, 0.86, 5);
  paintWeatheredPlasterWall(ctx, 88, waterY - 152, 126, 128, 0.94, 9);
  paintWeatheredPlasterWall(ctx, 206, waterY - 108, 108, 84, 0.84, 13);

  paintJiangnanRoof(ctx, 48, waterY - 194, 112, 18, 9, 0.9);
  paintJiangnanRoof(ctx, 150, waterY - 148, 184, 54, 24, 0.95);
  paintJiangnanRoof(ctx, 258, waterY - 104, 146, 38, 17, 0.88);

  ctx.fillStyle = '#0d1519';
  ctx.fillRect(88, waterY - 56, 226, 4.5);
  for (let lx = 94; lx < 310; lx += 20) {
    ctx.fillRect(lx, waterY - 56, 2.5, 28);
  }

  // 与 JIANGNAN_LANTERN_LIGHTS[6] 精确对齐（x=0.098, topY=0.452）
  const winX = JIANGNAN_LAYER_W * 0.098; // 156.8
  const winY = JIANGNAN_LAYER_H * 0.452; // 406.8
  paintGlowingLatticeWindow(ctx, winX - 28, winY - 22, 54, 42, 3, 2, 0.94, false);
  paintGlowingLatticeWindow(ctx, 232, waterY - 82, 36, 28, 2, 2, 0.65, false);
  paintWarmWallSpill(ctx, winX, winY, 96, 0.34);
  paintHangingLantern(ctx, winX + 40, winY - 4, 8.2, 11.2, 16);

  ctx.restore();
};

/**
 * 绘制远景青黛山水重峦、薄雾五层古塔与远岸水乡（桥洞内部特意保留通透空灵的烟水空间，绝不塞入生硬方块）
 */
const paintFarMistyTown = (ctx: CanvasRenderingContext2D, waterY: number): void => {
  ctx.save();
  // 1. 三重舒展大气的江南水墨远山（青黛隐雾，拉出悠远画卷空间感）
  const paintSoftRidge = (
    baseH: number,
    amp1: number,
    amp2: number,
    freq: number,
    phase: number,
    topAlpha: number
  ): void => {
    const g = ctx.createLinearGradient(0, waterY - baseH - amp1 - amp2, 0, waterY);
    g.addColorStop(0, `rgba(26, 49, 56, ${topAlpha.toFixed(3)})`);
    g.addColorStop(0.55, `rgba(22, 42, 48, ${(topAlpha * 0.52).toFixed(3)})`);
    g.addColorStop(1, 'rgba(20, 38, 44, 0.02)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, waterY);
    for (let x = 0; x <= JIANGNAN_LAYER_W; x += 2) {
      const nx = x / JIANGNAN_LAYER_W;
      // 桥洞区域（nx ≈ 0.35）略缓下沉呈优雅山坳，烘托烟波辽阔感
      const valleyDip = 1 - 0.32 * Math.exp(-Math.pow((nx - 0.36) / 0.16, 2));
      const h =
        (baseH +
          amp1 * Math.sin(nx * Math.PI * freq + phase) +
          amp2 * Math.cos(nx * Math.PI * (freq * 2.15) - phase * 0.6) +
          10 * Math.sin(nx * Math.PI * 6.8 + phase) +
          9 * Math.sin(x * 0.037 + phase) +
          3 * Math.sin(x * 0.095 + phase) +
          4 * hash1(x + phase)) *
        valleyDip;
      ctx.lineTo(x, waterY - Math.max(24, h));
    }
    ctx.lineTo(JIANGNAN_LAYER_W, waterY);
    ctx.closePath();
    ctx.fill();
  };

  paintSoftRidge(188, 64, 32, 1.35, 0.5, 0.32);
  paintSoftRidge(124, 48, 24, 1.75, 2.0, 0.44);
  paintSoftRidge(68, 28, 16, 2.4, 3.6, 0.5);

  // 桥洞后方的远岸聚落，亮窗随景深压低对比度。
  ctx.save();
  for (let i = 0; i < 23; i++) {
    const x = 360 + i * 31;
    const y = waterY - 12 - hash1(i * 7.5) * 22;
    const w = 28 + hash1(i + 122) * 22;
    ctx.globalAlpha = 0.22 + hash1(i + 31) * 0.19;
    ctx.fillStyle = '#2a484f';
    ctx.fillRect(x, y, w, waterY - y);
    paintJiangnanRoof(ctx, x + w / 2, y, w + 14, 10, 5, 0.65);
    if (i % 3 === 0) continue;
    ctx.fillStyle = '#f8b060';
    for (let j = 0; j < 3; j++) ctx.fillRect(x + 8 + j * 5, y + 5, 3, 5);
  }
  ctx.restore();

  // 2. 远方薄雾中挺立的江南五层八角古塔（恰好镶嵌在石拱桥与右岸茶楼间的雨雾开阔处 x=914）
  const px = 914;
  const pBaseY = waterY - 40;
  ctx.save();
  ctx.globalAlpha = 0.64;
  const tiers = 5;
  let curY = pBaseY;
  for (let t = 0; t < tiers; t += 1) {
    const frac = t / tiers;
    const tw = 40 * (1 - frac * 0.48);
    const th = 29 * (1 - frac * 0.16);
    ctx.fillStyle = '#1b3138';
    ctx.fillRect(px - tw * 0.5, curY - th, tw, th);
    if (t === 1 || t === 3) {
      ctx.fillStyle = 'rgba(255, 186, 98, 0.72)';
      ctx.fillRect(px - 2.5, curY - th * 0.62, 5, 7);
    }
    paintJiangnanRoof(ctx, px, curY - th + 3, tw + 28 * (1 - frac * 0.35), 11, 7.5, 0.48);
    curY -= th + 5;
  }
  ctx.strokeStyle = 'rgba(24, 44, 50, 0.88)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, curY + 2);
  ctx.lineTo(px, curY - 28);
  ctx.stroke();
  ctx.restore();

  // 3. 远岸低矮朦胧的水乡檐影（严格避开桥洞正中 x=455..670，仅在两侧低垂隐现，保持桥洞空灵纯澈！）
  const townClusters: readonly [number, number, number, number][] = [
    [260, 88, 52, 0.42],
    [360, 84, 42, 0.36],
    [720, 96, 48, 0.42],
    [822, 108, 56, 0.46],
    [945, 118, 62, 0.46],
  ];
  for (const [tx, tw, th, alpha] of townClusters) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#1f353c';
    ctx.fillRect(tx, waterY - th, tw, th);
    paintJiangnanRoof(ctx, tx + tw * 0.5, waterY - th + 4, tw + 24, th * 0.38, 9, 0.36);
    ctx.fillStyle = 'rgba(255, 192, 108, 0.68)';
    ctx.fillRect(tx + tw * 0.32, waterY - th * 0.5, 6, 7);
    ctx.fillRect(tx + tw * 0.62, waterY - th * 0.44, 5.5, 6.5);
    ctx.restore();
  }
  ctx.restore();
};

/**
 * 绘制自然收锋的中国水墨苍劲柳枝（多段平滑变细 + 微妙枝节转折，彻底告别生硬等宽圆弧管！）
 */
const paintTaperedCalligraphicBranch = (
  ctx: CanvasRenderingContext2D,
  pts: readonly [number, number, number][],
  alpha = 0.94
): void => {
  if (pts.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, y0, w0] = pts[i]!;
    const [x1, y1, w1] = pts[i + 1]!;
    const steps = 10;
    for (let s = 0; s < steps; s += 1) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const sx = x0 + (x1 - x0) * t0;
      const sy = y0 + (y1 - y0) * t0;
      const ex = x0 + (x1 - x0) * t1;
      const ey = y0 + (y1 - y0) * t1;
      const w = w0 + (w1 - w0) * ((t0 + t1) * 0.5);

      ctx.strokeStyle = `rgba(7, 14, 16, ${alpha.toFixed(3)})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      // 枝干背脊一丝柔和天光微韵
      if (w > 4.5) {
        ctx.strokeStyle = `rgba(118, 160, 166, ${(0.12 * alpha).toFixed(3)})`;
        ctx.lineWidth = Math.max(1, w * 0.2);
        ctx.beginPath();
        ctx.moveTo(sx, sy - w * 0.34);
        ctx.lineTo(ex, ey - w * 0.34);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
};

/**
 * 绘制前景自然水墨苍柳枝干与飘逸错落的双景深江南烟柳幕布（独立图层供 WebGL2 实时微风轻摇）
 */
const paintForegroundWillowCurtain = (ctx: CanvasRenderingContext2D): void => {
  ctx.save();
  ctx.lineCap = 'round';

  // 1. 左上自然斜出、层层分叉并柔和收尖的苍劲柳枝（带优雅曲折与枝节小叶簇）
  paintTaperedCalligraphicBranch(
    ctx,
    [
      [-24, 16, 20],
      [56, 36, 13.5],
      [148, 42, 8.2],
      [246, 26, 4.4],
      [338, 6, 1.8],
      [398, -6, 0.8],
    ],
    0.95
  );
  paintTaperedCalligraphicBranch(
    ctx,
    [
      [82, 38, 8.0],
      [164, 58, 4.8],
      [256, 62, 2.5],
      [334, 44, 1.2],
      [392, 28, 0.7],
    ],
    0.84
  );
  paintTaperedCalligraphicBranch(
    ctx,
    [
      [-10, 52, 10.5],
      [54, 72, 5.6],
      [126, 86, 2.6],
      [196, 88, 1.1],
    ],
    0.78
  );

  // 2. 右上极轻盈自然探出的柳梢细枝（避免生硬粗黑条）
  paintTaperedCalligraphicBranch(
    ctx,
    [
      [JIANGNAN_LAYER_W + 20, 12, 14],
      [JIANGNAN_LAYER_W - 68, 32, 8.2],
      [JIANGNAN_LAYER_W - 154, 40, 4.2],
      [JIANGNAN_LAYER_W - 236, 26, 1.8],
      [JIANGNAN_LAYER_W - 292, 10, 0.8],
    ],
    0.9
  );
  paintTaperedCalligraphicBranch(
    ctx,
    [
      [JIANGNAN_LAYER_W - 44, 28, 5.6],
      [JIANGNAN_LAYER_W - 118, 58, 2.8],
      [JIANGNAN_LAYER_W - 188, 64, 1.1],
    ],
    0.78
  );

  // 3. 飘逸灵动的垂柳丝与错落嫩青/深墨柳叶（每缕曲度与疏密各异，带轻盈收尾）
  const drawHangingStrand = (
    startX: number,
    startY: number,
    len: number,
    seed: number,
    alpha: number,
    leafScale = 1
  ): void => {
    const sway1 = (hash1(seed * 3.1) - 0.36) * 58;
    const sway2 = sway1 + (hash1(seed * 5.7) - 0.42) * 38;
    ctx.strokeStyle = `rgba(9, 19, 21, ${(alpha * 0.78).toFixed(3)})`;
    ctx.lineWidth = 1.25 * leafScale;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.bezierCurveTo(
      startX + sway1 * 0.4,
      startY + len * 0.34,
      startX + sway1 * 0.9,
      startY + len * 0.68,
      startX + sway2,
      startY + len
    );
    ctx.stroke();

    const leafCount = Math.round(len / 9.5);
    for (let i = 1; i < leafCount; i += 1) {
      const t = i / leafCount;
      const mt = 1 - t;
      const c1x = startX + sway1 * 0.4;
      const c1y = startY + len * 0.34;
      const c2x = startX + sway1 * 0.9;
      const c2y = startY + len * 0.68;
      const ex = startX + sway2;
      const ey = startY + len;
      const lx = mt * mt * mt * startX + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * ex;
      const ly = mt * mt * mt * startY + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * ey;

      // 偶发双叶簇生，模拟真实柳条自然韵律
      const pairCount = hash1(seed * 11 + i * 3.7) > 0.62 ? 2 : 1;
      for (let p = 0; p < pairCount; p += 1) {
        const side = (i + p) % 2 === 0 ? 1 : -1;
        const tipFade = 1 - t * 0.35;
        const leafLen = (11 + hash1(seed * 17 + i * 2.3 + p * 7) * 14) * leafScale * tipFade;
        const leafAng = Math.PI * 0.5 + side * (0.24 + hash1(seed * 29 + i + p * 5) * 0.44);

        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(leafAng);
        const gTone = Math.round(24 + hash1(seed * 7.7 + i + p) * 24);
        const bTone = Math.round(gTone + 2);
        const a = alpha * (0.58 + hash1(seed + i * 5.1 + p) * 0.34) * (1 - t * 0.25);
        ctx.fillStyle = `rgba(11, ${gTone}, ${bTone}, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(leafLen * 0.42, -2.7 * leafScale, leafLen, 0);
        ctx.quadraticCurveTo(leafLen * 0.42, 2.7 * leafScale, 0, 0);
        ctx.fill();
        ctx.restore();
      }
    }
  };

  // 左上双层烟柳幕（16 缕丰盈却轻透，柔美压角绝不遮挡半月拱桥）
  const leftStrands: readonly [number, number, number, number, number][] = [
    [16, 28, 395, 0.94, 1.12],
    [44, 42, 315, 0.88, 1.0],
    [76, 48, 430, 0.95, 1.08],
    [108, 56, 285, 0.84, 0.95],
    [142, 62, 368, 0.9, 1.02],
    [176, 68, 248, 0.78, 0.92],
    [212, 72, 312, 0.84, 0.96],
    [248, 74, 218, 0.72, 0.88],
    [284, 74, 256, 0.74, 0.9],
    [322, 68, 182, 0.64, 0.84],
    [358, 60, 198, 0.62, 0.82],
    [392, 50, 148, 0.54, 0.78],
    [32, 74, 255, 0.66, 0.86],
    [94, 88, 224, 0.64, 0.84],
    [160, 102, 198, 0.58, 0.82],
    [200, 106, 165, 0.52, 0.78],
  ];
  leftStrands.forEach(([sx, sy, len, a, sc], idx) => {
    drawHangingStrand(sx, sy, len, 11.4 + idx * 7.3, a, sc);
  });

  // 右上轻盈点景柳幕（8 缕，优雅压角且避让右岸古茶楼飞檐）
  const rightStrands: readonly [number, number, number, number, number][] = [
    [JIANGNAN_LAYER_W - 18, 22, 295, 0.9, 1.06],
    [JIANGNAN_LAYER_W - 52, 34, 240, 0.84, 0.98],
    [JIANGNAN_LAYER_W - 88, 44, 268, 0.8, 0.95],
    [JIANGNAN_LAYER_W - 126, 52, 204, 0.72, 0.88],
    [JIANGNAN_LAYER_W - 166, 48, 174, 0.64, 0.84],
    [JIANGNAN_LAYER_W - 208, 34, 152, 0.58, 0.8],
    [JIANGNAN_LAYER_W - 36, 42, 192, 0.66, 0.86],
    [JIANGNAN_LAYER_W - 74, 50, 162, 0.6, 0.82],
  ];
  rightStrands.forEach(([sx, sy, len, a, sc], idx) => {
    drawHangingStrand(sx, sy, len, 83.2 + idx * 9.1, a, sc);
  });

  ctx.restore();
};

/**
 * 一次性确定性生成烟雨江南 3 张 1600×900 高精度水乡建筑与垂柳图层
 */
export const createJiangnanPaintLayers = (): JiangnanPaintLayers => {
  const waterY = Math.round(JIANGNAN_LAYER_H * JIANGNAN_WATERLINE_TOP_RATIO);

  const far = createCanvas();
  paintFarMistyTown(far.ctx, waterY);

  const main = createCanvas();
  paintStoneArchBridge(main.ctx, waterY);
  paintLeftWatersideHouses(main.ctx, waterY);
  paintRightWatersideTeahouse(main.ctx, waterY);

  const willow = createCanvas();
  paintForegroundWillowCurtain(willow.ctx);

  return {
    farTown: far.canvas,
    mainScene: main.canvas,
    willow: willow.canvas,
  };
};
