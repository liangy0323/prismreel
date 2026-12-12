import * as THREE from 'three';

import { hexToRgb01 } from '../webgl/color';
import type { EnginePalette, PbrTextureBundle, VinylGrooveTextureSet } from '@/types';

/**
 * 确定性 2D 整数哈希（用于木纹毛孔、微尘与墙面质感，严禁使用 Math.random）
 */
const hash2 = (x: number, y: number): number => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/**
 * 平滑 2D 值噪声
 */
const valueNoise2 = (x: number, y: number): number => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
};

/**
 * 4 层分形布朗运动（用于胡桃木天然年轮与深色石膏暗房墙面）
 */
const fbm2 = (x: number, y: number): number => {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i += 1) {
    sum += amp * valueNoise2(x * freq, y * freq);
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum;
};

const createCanvas = (width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('[PrismReel Engine] 无法创建 3D 程序化纹理 2D 画布上下文');
  }
  return { canvas, ctx };
};

/**
 * 确定性 2D 整数哈希（支持周期性平铺，彻底消除实木拼接缝）
 */
const hash2Periodic = (x: number, y: number, px: number, py: number): number => {
  const wx = ((x % px) + px) % px;
  const wy = ((y % py) + py) % py;
  return hash2(wx, wy);
};

/**
 * 周期无缝 2D 值噪声（用于大面积胡桃木纹零接缝平铺）
 */
const valueNoisePeriodic = (x: number, y: number, px: number, py: number): number => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2Periodic(ix, iy, px, py);
  const b = hash2Periodic(ix + 1, iy, px, py);
  const c = hash2Periodic(ix, iy + 1, px, py);
  const d = hash2Periodic(ix + 1, iy + 1, px, py);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
};

/**
 * 周期无缝 4 层 FBM（保证北美黑胡桃木实木机身零拼缝）
 */
const fbmPeriodic = (u: number, v: number, basePx: number, basePy: number): number => {
  let sum = 0;
  let amp = 0.5;
  let mul = 1;
  for (let i = 0; i < 4; i += 1) {
    const px = basePx * mul;
    const py = basePy * mul;
    sum += amp * valueNoisePeriodic(u * px, v * py, px, py);
    mul *= 2;
    amp *= 0.5;
  }
  return sum;
};

/**
 * 生成北美黑胡桃木实木机身 PBR 贴图组（周期无缝平铺 + 温润栗棕金琥珀天然心材色阶）
 */
export const createWalnutWoodMaps = (): PbrTextureBundle => {
  const size = 512;
  const albedo = createCanvas(size, size);
  const rough = createCanvas(size, size);
  const bump = createCanvas(size, size);

  const aData = albedo.ctx.createImageData(size, size);
  const rData = rough.ctx.createImageData(size, size);
  const bData = bump.ctx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    const ny = y / size;
    for (let x = 0; x < size; x += 1) {
      const nx = x / size;
      const idx = (y * size + x) * 4;

      // 周期无缝沿 X 轴延展的细腻北美黑胡桃木直纹与微弧导管
      const warp = fbmPeriodic(nx, ny, 2, 5) * 1.45 + valueNoisePeriodic(nx * 10, ny * 26, 10, 26) * 0.22;
      const ringPhase = ny * 22.0 + warp * 1.85;
      const ring = 0.5 + 0.5 * Math.sin(ringPhase * Math.PI * 2);
      const sharpRing = Math.pow(ring, 0.85);
      const broadGrain = 0.5 + 0.5 * Math.sin((ny * 6.0 + warp * 0.9) * Math.PI * 2);

      // 细腻顺纹木纤维与微量开放导管毛孔
      const streak = valueNoisePeriodic(nx * 36, ny * 200, 36, 200);
      const poreNoise = hash2Periodic(x, Math.floor(y * 0.7), size, size);
      const poreMask = streak < 0.24 && poreNoise > 0.66 ? 1 : 0;

      const tone = 0.34 + sharpRing * 0.32 + broadGrain * 0.16 + (streak - 0.5) * 0.14 - poreMask * 0.22;
      const t = Math.min(1, Math.max(0.1, tone));

      // 低饱和高级烟熏黑胡桃木底色（在暖钨丝聚光灯下呈现深沉温润实木，绝不偏橘红）
      const r = Math.round(44 + t * 72);
      const g = Math.round(35 + t * 57);
      const b = Math.round(28 + t * 44);

      aData.data[idx] = r;
      aData.data[idx + 1] = g;
      aData.data[idx + 2] = b;
      aData.data[idx + 3] = 255;

      // 哑光木蜡油半润质感
      const roughVal = Math.round(Math.min(228, Math.max(92, 112 + (1 - t) * 48 + poreMask * 48)));
      rData.data[idx] = roughVal;
      rData.data[idx + 1] = roughVal;
      rData.data[idx + 2] = roughVal;
      rData.data[idx + 3] = 255;

      const bumpVal = Math.round(
        Math.min(255, Math.max(0, 134 + (streak - 0.5) * 44 + sharpRing * 16 - poreMask * 78))
      );
      bData.data[idx] = bumpVal;
      bData.data[idx + 1] = bumpVal;
      bData.data[idx + 2] = bumpVal;
      bData.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aData, 0, 0);
  rough.ctx.putImageData(rData, 0, 0);
  bump.ctx.putImageData(bData, 0, 0);

  const map = new THREE.CanvasTexture(albedo.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rough.canvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bump.canvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, roughnessMap, bumpMap };
};

/**
 * 生成 180g 黑胶唱片同心微沟槽 PBR 贴图组（含精确径向切线 anisotropyMap，呈现真实黑胶“光蝶”折光）
 */
export const createVinylGrooveMaps = (): VinylGrooveTextureSet => {
  const size = 1024;
  const half = size * 0.5;
  const albedo = createCanvas(size, size);
  const rough = createCanvas(size, size);
  const bump = createCanvas(size, size);
  const aniso = createCanvas(size, size);

  const aData = albedo.ctx.createImageData(size, size);
  const rData = rough.ctx.createImageData(size, size);
  const bData = bump.ctx.createImageData(size, size);
  const nData = aniso.ctx.createImageData(size, size);

  // 真实 12 寸 LP 的 4 首音轨间隙（更平滑的反光亮带）
  const trackGaps = [0.51, 0.64, 0.77, 0.89];

  for (let y = 0; y < size; y += 1) {
    const dy = (y + 0.5 - half) / half;
    for (let x = 0; x < size; x += 1) {
      const dx = (x + 0.5 - half) / half;
      const idx = (y * size + x) * 4;
      const r = Math.hypot(dx, dy);

      // 环形切线方向（用于 Three.js MeshPhysicalMaterial.anisotropyMap，沿沟槽切向拉丝反光）
      const invR = r > 1e-4 ? 1 / r : 0;
      const tx = -dy * invR;
      // 纹理上传时纵轴翻转，方向向量也要转回唱片的局部坐标。
      const ty = -dx * invR;
      const isGrooveArea = r > 0.35 && r < 0.975;
      const isRunOut = r > 0.35 && r < 0.435;

      let gapFactor = 0;
      for (const gap of trackGaps) {
        const d = Math.abs(r - gap);
        if (d < 0.011) {
          gapFactor = Math.max(gapFactor, 1 - d / 0.011);
        }
      }

      // 高密度同心音槽 + 曲目能量起伏调制（真实黑胶在强副歌段沟槽更宽更有层次）
      const songMod = 0.5 + 0.5 * Math.sin(r * 58.0 + Math.cos(r * 19.0) * 1.8);
      const fineGroove = 0.5 + 0.5 * Math.sin(r * 660.0);
      const ultraGroove = 0.5 + 0.5 * Math.sin(r * 1380.0 + 0.7);
      const microNoise = hash2(x, y) * 0.06;

      let grooveDepth = 0;
      if (isGrooveArea) {
        if (isRunOut) {
          // 唱片内圈静音滑出区：镜面更光滑，仅有稀疏单圈导槽
          grooveDepth = Math.pow(Math.max(0, Math.sin(r * 165.0)), 6.0) * 0.25;
        } else {
          const baseG = (fineGroove * 0.65 + ultraGroove * 0.35) * (0.48 + songMod * 0.52);
          grooveDepth = baseG * (1 - gapFactor * 0.85);
        }
      }

      // 深邃黑胶基底，不同曲目环带带极细腻灰黑明暗层差
      const bandShift = isGrooveArea && !isRunOut ? (songMod - 0.5) * 9 - gapFactor * 5 : -2;
      const baseVal = Math.round(Math.min(36, Math.max(8, 15 + bandShift + grooveDepth * 8 + microNoise * 12)));
      aData.data[idx] = baseVal;
      aData.data[idx + 1] = baseVal;
      aData.data[idx + 2] = Math.round(baseVal * 1.04);
      aData.data[idx + 3] = 255;

      // 粗糙度贴图：音轨间隙和内圈最光滑（镜面感），音槽区保持细腻丝绸反光
      const roughRaw = isRunOut
        ? 40 + grooveDepth * 26
        : isGrooveArea
          ? 64 + (1 - gapFactor) * 44 + grooveDepth * 28 - songMod * 12
          : 54;
      const roughVal = Math.round(Math.min(200, Math.max(28, roughRaw)));
      rData.data[idx] = roughVal;
      rData.data[idx + 1] = roughVal;
      rData.data[idx + 2] = roughVal;
      rData.data[idx + 3] = 255;

      const bumpVal = Math.round(Math.min(255, Math.max(0, 110 + grooveDepth * 138)));
      bData.data[idx] = bumpVal;
      bData.data[idx + 1] = bumpVal;
      bData.data[idx + 2] = bumpVal;
      bData.data[idx + 3] = 255;

      // Three.js anisotropyMap 编码：R/G = 切线二维方向映射到 [0,255]，B = 各向异性强度
      const anisoStrength = isRunOut ? 0.35 : isGrooveArea ? 0.96 - gapFactor * 0.45 : 0.12;
      nData.data[idx] = Math.round((tx * 0.5 + 0.5) * 255);
      nData.data[idx + 1] = Math.round((ty * 0.5 + 0.5) * 255);
      nData.data[idx + 2] = Math.round(anisoStrength * 255);
      nData.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aData, 0, 0);
  rough.ctx.putImageData(rData, 0, 0);
  bump.ctx.putImageData(bData, 0, 0);
  aniso.ctx.putImageData(nData, 0, 0);

  const map = new THREE.CanvasTexture(albedo.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rough.canvas);
  roughnessMap.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bump.canvas);
  bumpMap.anisotropy = 8;

  const anisotropyMap = new THREE.CanvasTexture(aniso.canvas);
  anisotropyMap.anisotropy = 8;

  return { map, roughnessMap, bumpMap, anisotropyMap };
};

/**
 * 生成黑胶中心厂牌贴图（默认复刻封面同款温润复古古铜棕极简环纹，且自动联动色板染色）
 */
export const createVinylLabelTexture = (palette: EnginePalette): THREE.CanvasTexture => {
  const size = 512;
  const half = size * 0.5;
  const { canvas, ctx } = createCanvas(size, size);

  const [c1r, c1g, c1b] = hexToRgb01(palette.c1, [0.43, 0.29, 0.17]);
  const [c2r, c2g, c2b] = hexToRgb01(palette.c2, [0.91, 0.68, 0.3]);

  // 低饱和烟熏古铜深褐纸标（在暖光下呈现封面同款温润深古铜，绝不发橘）
  const baseR = Math.round((c1r * 0.34 + 0.19) * 255);
  const baseG = Math.round((c1g * 0.36 + 0.165) * 255);
  const baseB = Math.round((c1b * 0.38 + 0.145) * 255);

  const grad = ctx.createRadialGradient(half, half, 12, half, half, half);
  grad.addColorStop(0, `rgb(${Math.min(255, baseR + 22)}, ${Math.min(255, baseG + 18)}, ${Math.min(255, baseB + 14)})`);
  grad.addColorStop(0.55, `rgb(${baseR}, ${baseG}, ${baseB})`);
  grad.addColorStop(1, `rgb(${Math.max(12, baseR - 26)}, ${Math.max(10, baseG - 22)}, ${Math.max(8, baseB - 18)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // 极细腻同心纸纹与压印凹环
  for (let r = 24; r < half - 6; r += 3) {
    const alpha = (hash2(r, 17) - 0.5) * 0.045;
    ctx.strokeStyle = alpha > 0 ? `rgba(255, 236, 210, ${alpha.toFixed(3)})` : `rgba(0, 0, 0, ${(-alpha).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(half, half, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 经典复古黑胶标签压印微细双金线（极克制低对比，确保旋转高级感）
  const hiR = Math.round((c2r * 0.75 + 0.22) * 255);
  const hiG = Math.round((c2g * 0.75 + 0.2) * 255);
  const hiB = Math.round((c2b * 0.72 + 0.18) * 255);
  ctx.strokeStyle = `rgba(${hiR}, ${hiG}, ${hiB}, 0.22)`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.86, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.26)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.34, 0, Math.PI * 2);
  ctx.stroke();

  // 局部烫金随唱片转动，纯色中心保留主轴投影。
  ctx.save();
  ctx.translate(half, half);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = `rgb(${hiR}, ${hiG}, ${hiB})`;
  ctx.textAlign = 'center';
  ctx.font = 'bold 36px Georgia, serif';
  ctx.fillText('PRISM', 0, -125);
  ctx.font = '16px Georgia, serif';
  ctx.fillText('S T E R E O', 0, 130);
  ctx.fillText('SIDE A', -148, 6);
  ctx.fillText('33 ⅓', 148, 6);
  for (let i = 0; i < 96; i++) {
    ctx.rotate(Math.PI / 48);
    ctx.fillRect(-1, 225, 2, i % 8 === 0 ? 14 : 6);
  }
  ctx.restore();

  // 中心微暗主轴孔阴影环
  const holeGrad = ctx.createRadialGradient(half, half, 4, half, half, 24);
  holeGrad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  holeGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = holeGrad;
  ctx.beginPath();
  ctx.arc(half, half, 24, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
};

/**
 * 生成 CNC 车削水平拉丝铝合金贴图（用于厚重转盘外缘与旋钮顶面）
 */
export const createBrushedAluminumMaps = (): PbrTextureBundle => {
  const size = 512;
  const albedo = createCanvas(size, size);
  const rough = createCanvas(size, size);
  const bump = createCanvas(size, size);

  const aData = albedo.ctx.createImageData(size, size);
  const rData = rough.ctx.createImageData(size, size);
  const bData = bump.ctx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    const rowStreak = hash2(3, y);
    const fineBand = 0.5 + 0.5 * Math.sin(y * 1.45) * 0.5 + (rowStreak - 0.5) * 0.7;
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const micro = (hash2(x, y) - 0.5) * 10;
      const val = Math.round(Math.min(238, Math.max(150, 198 + (fineBand - 0.5) * 34 + micro)));

      aData.data[idx] = val;
      aData.data[idx + 1] = val;
      aData.data[idx + 2] = Math.min(242, val + 3);
      aData.data[idx + 3] = 255;

      const rVal = Math.round(Math.min(130, Math.max(46, 78 + (1 - fineBand) * 34 + micro * 0.5)));
      rData.data[idx] = rVal;
      rData.data[idx + 1] = rVal;
      rData.data[idx + 2] = rVal;
      rData.data[idx + 3] = 255;

      const bVal = Math.round(Math.min(255, Math.max(0, 128 + (fineBand - 0.5) * 84 + micro)));
      bData.data[idx] = bVal;
      bData.data[idx + 1] = bVal;
      bData.data[idx + 2] = bVal;
      bData.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aData, 0, 0);
  rough.ctx.putImageData(rData, 0, 0);
  bump.ctx.putImageData(bData, 0, 0);

  const map = new THREE.CanvasTexture(albedo.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 1);

  const roughnessMap = new THREE.CanvasTexture(rough.canvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 1);

  const bumpMap = new THREE.CanvasTexture(bump.canvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 1);

  return { map, roughnessMap, bumpMap };
};

/**
 * 生成唱臂尾端配重块针压游标刻度贴图（清晰白字刻度线，复刻封面精密机械细节）
 */
export const createCounterweightDialTexture = (): THREE.CanvasTexture => {
  const width = 512;
  const height = 128;
  const { canvas, ctx } = createCanvas(width, height);

  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, width, height);

  // 边缘发丝高亮线
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(0, 4, width, 2);
  ctx.fillRect(0, height - 6, width, 2);

  // 40 道精密刻度线 + 主刻度数值
  const totalTicks = 40;
  ctx.strokeStyle = 'rgba(244, 244, 246, 0.85)';
  ctx.fillStyle = 'rgba(244, 244, 246, 0.88)';
  ctx.font = '600 18px sans-serif';
  ctx.textAlign = 'center';

  for (let i = 0; i < totalTicks; i += 1) {
    const x = (i / totalTicks) * width;
    const isMajor = i % 5 === 0;
    const tickH = isMajor ? 36 : 20;
    ctx.lineWidth = isMajor ? 2.6 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x, height - 14);
    ctx.lineTo(x, height - 14 - tickH);
    ctx.stroke();

    if (isMajor) {
      const value = ((i / 5) * 0.5).toFixed(i % 10 === 0 ? 0 : 1);
      ctx.fillText(value, x, 42);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
};

/**
 * 生成深炭灰艺术微水泥暗房背景墙贴图
 */
export const createStudioWallTexture = (): THREE.CanvasTexture => {
  const size = 512;
  const { canvas, ctx } = createCanvas(size, size);
  const data = ctx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const n1 = fbm2(x / 72, y / 72);
      const n2 = fbm2(x / 18 + 11.4, y / 18 + 7.2);
      const grain = (hash2(x, y) - 0.5) * 0.08;
      const shade = Math.min(1, Math.max(0, 0.24 + n1 * 0.18 + n2 * 0.08 + grain));
      const v = Math.round(shade * 142);
      data.data[idx] = v + 6;
      data.data[idx + 1] = v + 4;
      data.data[idx + 2] = v;
      data.data[idx + 3] = 255;
    }
  }

  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};

/**
 * 生成暖聚光灯束下漂浮微尘的柔焦散景圆斑贴图
 */
export const createDustSpriteTexture = (): THREE.CanvasTexture => {
  const size = 64;
  const half = size * 0.5;
  const { canvas, ctx } = createCanvas(size, size);
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 240, 210, 1)');
  grad.addColorStop(0.28, 'rgba(255, 224, 174, 0.72)');
  grad.addColorStop(0.65, 'rgba(255, 200, 130, 0.16)');
  grad.addColorStop(1, 'rgba(255, 190, 110, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};
