import * as THREE from 'three';

const hash1 = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
};

export interface PbrTextureBundle {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

const configureTexture = (
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture => {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
};

/**
 * 生成精车旋压拉丝铝同心圆纹 + 轻微各向异性星芒 PBR 贴图（用于双铝卷盘、大飞轮与旋钮顶面）
 */
export const createSpunAluminumMaps = (): PbrTextureBundle => {
  const size = 512;
  const cx = size * 0.5;
  const cy = size * 0.5;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const colCtx = colCanvas.getContext('2d')!;

  const rghCanvas = document.createElement('canvas');
  rghCanvas.width = size;
  rghCanvas.height = size;
  const rghCtx = rghCanvas.getContext('2d')!;

  const bmpCanvas = document.createElement('canvas');
  bmpCanvas.width = size;
  bmpCanvas.height = size;
  const bmpCtx = bmpCanvas.getContext('2d')!;

  colCtx.fillStyle = '#c8cdd4';
  colCtx.fillRect(0, 0, size, size);
  rghCtx.fillStyle = '#525252';
  rghCtx.fillRect(0, 0, size, size);
  bmpCtx.fillStyle = '#808080';
  bmpCtx.fillRect(0, 0, size, size);

  // 径向旋压星芒（模拟 CNC 车床旋压铝面在不同角度的细微亮暗光蝶）
  const wedges = 180;
  for (let i = 0; i < wedges; i += 1) {
    const a0 = (i / wedges) * Math.PI * 2;
    const a1 = ((i + 1.2) / wedges) * Math.PI * 2;
    const sheen = Math.pow(Math.abs(Math.cos(a0 * 2 - 0.65)), 1.7);
    const val = Math.round(176 + sheen * 54 + (hash1(i * 7.3) - 0.5) * 10);
    colCtx.fillStyle = `rgb(${val}, ${val + 2}, ${val + 5})`;
    colCtx.beginPath();
    colCtx.moveTo(cx, cy);
    colCtx.arc(cx, cy, size * 0.72, a0, a1);
    colCtx.closePath();
    colCtx.fill();

    const rVal = Math.round(62 + (1 - sheen) * 44);
    rghCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
    rghCtx.beginPath();
    rghCtx.moveTo(cx, cy);
    rghCtx.arc(cx, cy, size * 0.72, a0, a1);
    rghCtx.closePath();
    rghCtx.fill();
  }

  // 细密同心车削刀纹
  for (let r = 8; r < size * 0.52; r += 1.5) {
    const n = hash1(r * 13.1);
    colCtx.strokeStyle = n > 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(24,28,34,0.08)';
    colCtx.lineWidth = 1;
    colCtx.beginPath();
    colCtx.arc(cx, cy, r, 0, Math.PI * 2);
    colCtx.stroke();

    const bVal = Math.round(112 + n * 34);
    bmpCtx.strokeStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
    bmpCtx.lineWidth = 1.1;
    bmpCtx.beginPath();
    bmpCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bmpCtx.stroke();
  }

  return {
    map: configureTexture(colCanvas, true),
    roughnessMap: configureTexture(rghCanvas, false),
    bumpMap: configureTexture(bmpCanvas, false),
  };
};

/**
 * 生成细密线性拉丝阳极氧化金属贴图（用于机械基板、深枪灰操控面板与银色机械琴键）
 */
export const createLinearBrushedMetalMaps = (baseHex = '#a8aeb8', darkContrast = 0.08): PbrTextureBundle => {
  const w = 512;
  const h = 256;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = w;
  colCanvas.height = h;
  const colCtx = colCanvas.getContext('2d')!;

  const rghCanvas = document.createElement('canvas');
  rghCanvas.width = w;
  rghCanvas.height = h;
  const rghCtx = rghCanvas.getContext('2d')!;

  const bmpCanvas = document.createElement('canvas');
  bmpCanvas.width = w;
  bmpCanvas.height = h;
  const bmpCtx = bmpCanvas.getContext('2d')!;

  colCtx.fillStyle = baseHex;
  colCtx.fillRect(0, 0, w, h);
  rghCtx.fillStyle = '#6c6c6c';
  rghCtx.fillRect(0, 0, w, h);
  bmpCtx.fillStyle = '#808080';
  bmpCtx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y += 1) {
    const rnd = hash1(y * 19.7 + 3.1);
    const alpha = (0.25 + rnd * 0.75) * darkContrast;
    colCtx.fillStyle = rnd > 0.5 ? `rgba(255,255,255,${alpha.toFixed(3)})` : `rgba(0,0,0,${alpha.toFixed(3)})`;
    colCtx.fillRect(0, y, w, 1);

    const rVal = Math.round(92 + rnd * 38);
    rghCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
    rghCtx.fillRect(0, y, w, 1);

    const bVal = Math.round(112 + rnd * 32);
    bmpCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
    bmpCtx.fillRect(0, y, w, 1);
  }

  return {
    map: configureTexture(colCanvas, true),
    roughnessMap: configureTexture(rghCanvas, false),
    bumpMap: configureTexture(bmpCanvas, false),
  };
};

/**
 * 生成精密滚花铝旋钮侧面竖向齿纹法线/凹凸贴图
 */
export const createKnurledMetalBumpMap = (): THREE.CanvasTexture => {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  const ribs = 64;
  const step = w / ribs;
  for (let i = 0; i < ribs; i += 1) {
    const x = i * step;
    const grad = ctx.createLinearGradient(x, 0, x + step, 0);
    grad.addColorStop(0, '#303030');
    grad.addColorStop(0.45, '#e8e8e8');
    grad.addColorStop(0.55, '#f4f4f4');
    grad.addColorStop(1, '#282828');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, step, h);
  }

  return configureTexture(canvas, false, 1, 1);
};

/**
 * 生成高密度漆包紫铜电机绕组线圈 PBR 贴图（展现真实细腻的并排紫铜漆包线光泽）
 */
export const createCopperCoilMaps = (): PbrTextureBundle => {
  const w = 256;
  const h = 512;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = w;
  colCanvas.height = h;
  const colCtx = colCanvas.getContext('2d')!;

  const rghCanvas = document.createElement('canvas');
  rghCanvas.width = w;
  rghCanvas.height = h;
  const rghCtx = rghCanvas.getContext('2d')!;

  const bmpCanvas = document.createElement('canvas');
  bmpCanvas.width = w;
  bmpCanvas.height = h;
  const bmpCtx = bmpCanvas.getContext('2d')!;

  const strands = 48;
  const step = h / strands;
  for (let i = 0; i < strands; i += 1) {
    const y = i * step;
    const toneJitter = (hash1(i * 11.3) - 0.5) * 18;
    const grad = colCtx.createLinearGradient(0, y, 0, y + step);
    grad.addColorStop(0, '#4f2210');
    grad.addColorStop(0.28, `rgb(${Math.round(196 + toneJitter)}, ${Math.round(104 + toneJitter * 0.5)}, 52)`);
    grad.addColorStop(0.5, `rgb(${Math.round(236 + toneJitter * 0.5)}, ${Math.round(142 + toneJitter * 0.5)}, 78)`);
    grad.addColorStop(0.75, `rgb(${Math.round(176 + toneJitter)}, ${Math.round(86 + toneJitter * 0.4)}, 42)`);
    grad.addColorStop(1, '#3e180a');
    colCtx.fillStyle = grad;
    colCtx.fillRect(0, y, w, step + 0.5);

    const rGrad = rghCtx.createLinearGradient(0, y, 0, y + step);
    rGrad.addColorStop(0, '#a8a8a8');
    rGrad.addColorStop(0.5, '#303030');
    rGrad.addColorStop(1, '#a8a8a8');
    rghCtx.fillStyle = rGrad;
    rghCtx.fillRect(0, y, w, step + 0.5);

    const bGrad = bmpCtx.createLinearGradient(0, y, 0, y + step);
    bGrad.addColorStop(0, '#181818');
    bGrad.addColorStop(0.5, '#f2f2f2');
    bGrad.addColorStop(1, '#181818');
    bmpCtx.fillStyle = bGrad;
    bmpCtx.fillRect(0, y, w, step + 0.5);
  }

  return {
    map: configureTexture(colCanvas, true),
    roughnessMap: configureTexture(rghCanvas, false),
    bumpMap: configureTexture(bmpCanvas, false),
  };
};

/**
 * 生成紧密缠绕的深褐氧化铁磁带卷贴图（透过三孔铝合金卷盘清晰可见带卷层次）
 */
export const createWoundTapeMaps = (): PbrTextureBundle => {
  const size = 256;
  const cx = size * 0.5;
  const cy = size * 0.5;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const colCtx = colCanvas.getContext('2d')!;

  const rghCanvas = document.createElement('canvas');
  rghCanvas.width = size;
  rghCanvas.height = size;
  const rghCtx = rghCanvas.getContext('2d')!;

  const bmpCanvas = document.createElement('canvas');
  bmpCanvas.width = size;
  bmpCanvas.height = size;
  const bmpCtx = bmpCanvas.getContext('2d')!;

  colCtx.fillStyle = '#2d1c14';
  colCtx.fillRect(0, 0, size, size);
  rghCtx.fillStyle = '#4e4e4e';
  rghCtx.fillRect(0, 0, size, size);
  bmpCtx.fillStyle = '#808080';
  bmpCtx.fillRect(0, 0, size, size);

  for (let r = 16; r < size * 0.5; r += 1.4) {
    const n = hash1(r * 17.9);
    const rr = Math.round(36 + n * 24);
    const gg = Math.round(21 + n * 14);
    const bb = Math.round(14 + n * 10);
    colCtx.strokeStyle = `rgb(${rr}, ${gg}, ${bb})`;
    colCtx.lineWidth = 1.2;
    colCtx.beginPath();
    colCtx.arc(cx, cy, r, 0, Math.PI * 2);
    colCtx.stroke();

    const b = Math.round(108 + n * 42);
    bmpCtx.strokeStyle = `rgb(${b}, ${b}, ${b})`;
    bmpCtx.lineWidth = 1.1;
    bmpCtx.beginPath();
    bmpCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bmpCtx.stroke();
  }

  return {
    map: configureTexture(colCanvas, true),
    roughnessMap: configureTexture(rghCanvas, false),
    bumpMap: configureTexture(bmpCanvas, false),
  };
};

/**
 * 生成深邃缎面石墨暗房桌面贴图（带自然聚光衰减与微颗粒，零硬边接缝）
 */
export const createCassetteTableTexture = (): THREE.CanvasTexture => {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size * 0.54, size * 0.48, size * 0.04, size * 0.5, size * 0.5, size * 0.52);
  grad.addColorStop(0, '#2a2b30');
  grad.addColorStop(0.42, '#1d1e23');
  grad.addColorStop(0.82, '#141519');
  grad.addColorStop(1, '#0e0f12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // 极其克制的哑光桌面微颗粒
  for (let i = 0; i < 6000; i += 1) {
    const x = hash1(i * 3.1 + 1.7) * size;
    const y = hash1(i * 5.7 + 9.3) * size;
    const bright = hash1(i * 11.1) > 0.5;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.025)';
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
};
