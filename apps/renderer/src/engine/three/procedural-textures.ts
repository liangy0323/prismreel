import type { Custom3DTextureKind, ThemePalette } from '@prismreel/shared';

const canvases = new Map<string, HTMLCanvasElement>();
const canvasSize = 256;

/**
 * 从稳定的像素或实例编号获得确定性噪点。相同输入不会因播放顺序改变。
 */
export const sampleThreeNoise = (index: number): number => {
  const bits = Math.imul(index ^ 0x293bad, 0x45d9f3b);
  return ((bits ^ (bits >>> 16)) >>> 0) / 0xffffffff;
};

/**
 * 生成可跨几何体复用的本地纹理。画布缓存上限为 16，GPU 纹理由各渲染实例独立管理。
 *
 * @param kind 几何面使用的程序纹理。
 * @param palette 当前曲目的色板。
 * @param title 黑胶厂牌所显示的曲名。
 * @param artist 黑胶厂牌所显示的作者。
 */
export const getThreeTextureCanvas = (
  kind: Exclude<Custom3DTextureKind, 'none'>,
  palette: ThemePalette,
  title = '',
  artist = ''
): HTMLCanvasElement => {
  const key = kind === 'album-label' ? JSON.stringify([kind, palette, title, artist]) : kind;
  const existing = canvases.get(key);
  if (existing) {
    canvases.delete(key);
    canvases.set(key, existing);
    return existing;
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = canvasSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 3D 材质纹理画布。');

  if (kind === 'album-label') {
    ctx.fillStyle = palette.c1;
    ctx.fillRect(0, 0, canvasSize, canvasSize);
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    for (const radius of [38, 72, 104]) {
      ctx.beginPath();
      ctx.arc(128, 128, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff6dc';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(title.trim().slice(0, 22) || 'PRISMREEL', 128, 119, 184);
    ctx.font = '16px sans-serif';
    ctx.fillText(artist.trim().slice(0, 25), 128, 146, 172);
    ctx.beginPath();
    ctx.arc(128, 128, 4, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const image = ctx.createImageData(canvasSize, canvasSize);
    for (let y = 0; y < canvasSize; y += 1) {
      for (let x = 0; x < canvasSize; x += 1) {
        const index = y * canvasSize + x;
        const noise = sampleThreeNoise(index + 1);
        let tone: number;
        switch (kind) {
          case 'walnut-wood': {
            const knot = Math.sin(x * 0.036 + Math.cos(y * 0.044) * 2.1) * 8;
            tone = 116 + 31 * Math.sin(y * 0.29 + knot) + 12 * Math.sin(y * 1.24 + knot) + noise * 15;
            break;
          }
          case 'vinyl-grooves':
            tone = 82 + 28 * Math.sin(Math.hypot(x - 128, y - 128) * 5.2) + noise * 12;
            break;
          case 'brushed-metal':
            tone = 168 + sampleThreeNoise(y + 11) * 60 + noise * 9;
            break;
          case 'carbon-grid':
            tone = 94 + (((x >> 3) + (y >> 3)) % 2) * 36 + noise * 16;
            break;
          case 'frosted-glass':
            tone = 189 + noise * 64;
            break;
          case 'neon-stripes':
            tone = y % 18 < 4 ? 247 : 48 + noise * 12;
            break;
        }
        const offset = index * 4;
        image.data[offset] = tone;
        image.data[offset + 1] = kind === 'walnut-wood' ? tone * 0.69 : tone;
        image.data[offset + 2] = kind === 'walnut-wood' ? tone * 0.46 : tone;
        image.data[offset + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  const oldest = canvases.keys().next().value;
  if (canvases.size >= 16 && oldest !== undefined) canvases.delete(oldest);
  canvases.set(key, canvas);
  return canvas;
};
