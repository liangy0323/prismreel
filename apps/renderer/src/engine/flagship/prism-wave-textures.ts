import * as THREE from 'three';

/**
 * 确定性周期 2D 整数哈希（用于无缝展厅微水泥与抛光暗岩地面纹理）
 */
const hash2Periodic = (x: number, y: number, px: number, py: number): number => {
  const wx = ((x % px) + px) % px;
  const wy = ((y % py) + py) % py;
  let h = Math.imul(wx, 374761393) + Math.imul(wy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/**
 * 周期无缝 2D 值噪声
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
 * 4 层周期无缝 FBM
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

const createCanvas = (width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('[PrismReel Engine] 无法创建棱镜展厅纹理 2D 画布上下文');
  }
  return { canvas, ctx };
};

export interface GalleryFloorTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

/**
 * 生成美术馆暗黑抛光微水泥/玄武岩地面 PBR 贴图组（自带细腻云斑擦痕与低眩光倒影变化）
 */
export const createGalleryFloorMaps = (): GalleryFloorTextureSet => {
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

      const cloud = fbmPeriodic(nx, ny, 4, 4);
      const mid = fbmPeriodic(nx + 0.37, ny + 0.61, 12, 12);
      const scuff = valueNoisePeriodic(nx * 44, ny * 18, 44, 18);
      const grain = hash2Periodic(x, y, size, size);

      const base = Math.round(14 + cloud * 18 + mid * 10 + (grain - 0.5) * 4);
      aData.data[idx] = base;
      aData.data[idx + 1] = base + 1;
      aData.data[idx + 2] = base + 3;
      aData.data[idx + 3] = 255;

      // 抛光微水泥粗糙度变化：局部光泽顺滑可映出柔和焦散，局部哑光留出质感纹理
      const rVal = Math.round(Math.min(190, Math.max(38, 66 + (1 - cloud) * 58 + scuff * 36 + (grain - 0.5) * 14)));
      rData.data[idx] = rVal;
      rData.data[idx + 1] = rVal;
      rData.data[idx + 2] = rVal;
      rData.data[idx + 3] = 255;

      const bVal = Math.round(
        Math.min(255, Math.max(0, 122 + (mid - 0.5) * 54 + (scuff - 0.5) * 28 + (grain - 0.5) * 18))
      );
      bData.data[idx] = bVal;
      bData.data[idx + 1] = bVal;
      bData.data[idx + 2] = bVal;
      bData.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aData, 0, 0);
  rough.ctx.putImageData(rData, 0, 0);
  bump.ctx.putImageData(bData, 0, 0);

  const configure = (tex: THREE.CanvasTexture, isSrgb: boolean): THREE.CanvasTexture => {
    if (isSrgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3.5, 3.5);
    tex.anisotropy = 8;
    return tex;
  };

  return {
    map: configure(new THREE.CanvasTexture(albedo.canvas), true),
    roughnessMap: configure(new THREE.CanvasTexture(rough.canvas), false),
    bumpMap: configure(new THREE.CanvasTexture(bump.canvas), false),
  };
};

/**
 * 生成棱镜入射/折射核心高光星芒贴图（纯净中心光核 + 精致细长十字/六芒衍射射线）
 */
export const createOpticalStarburstTexture = (): THREE.CanvasTexture => {
  const size = 256;
  const half = size * 0.5;
  const { canvas, ctx } = createCanvas(size, size);

  ctx.clearRect(0, 0, size, size);

  // 1. 柔和多层核心辉光
  const core = ctx.createRadialGradient(half, half, 0, half, half, half);
  core.addColorStop(0, 'rgba(255, 255, 255, 1)');
  core.addColorStop(0.11, 'rgba(246, 250, 255, 0.9)');
  core.addColorStop(0.28, 'rgba(205, 232, 255, 0.34)');
  core.addColorStop(0.62, 'rgba(145, 195, 255, 0.06)');
  core.addColorStop(1, 'rgba(120, 175, 255, 0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // 2. 3 组精细光学衍射星芒尖刺（水平较长模拟电影变形镜头光晕）
  const drawSpike = (angleRad: number, length: number, thickness: number, alpha: number): void => {
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(angleRad);
    const grad = ctx.createLinearGradient(-length, 0, length, 0);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    grad.addColorStop(0.36, `rgba(225, 242, 255, ${(alpha * 0.25).toFixed(3)})`);
    grad.addColorStop(0.5, `rgba(255, 255, 255, ${alpha.toFixed(3)})`);
    grad.addColorStop(0.64, `rgba(225, 242, 255, ${(alpha * 0.25).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, length, thickness, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawSpike(0, half * 0.96, 2.2, 0.92);
  drawSpike(Math.PI / 3, half * 0.66, 1.5, 0.56);
  drawSpike(-Math.PI / 3, half * 0.66, 1.5, 0.56);
  drawSpike(Math.PI / 2, half * 0.58, 1.4, 0.45);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};
