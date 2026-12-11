import type { ThemePalette } from '@prismreel/shared';

const rgbToHex = (r: number, g: number, b: number): string => {
  const toHex = (v: number): string =>
    Math.round(Math.min(255, Math.max(0, v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

/**
 * 离线从封面图片中智能提取与深暗舞台高度协调的五色色板（保证 bg 极暗以护航白字歌词可读性）
 *
 * @param source 已解码的封面图像源
 */
export const extractCoverPaletteFromImage = (source: CanvasImageSource): ThemePalette | null => {
  if (typeof document === 'undefined') {
    return null;
  }

  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }

  try {
    ctx.drawImage(source, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    let bestVibrant: [number, number, number] = [94, 214, 168];
    let bestVibrantScore = -1;
    let avgR = 0;
    let avgG = 0;
    let avgB = 0;
    let sampleCount = 0;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 128) {
        continue;
      }
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      avgR += r;
      avgG += g;
      avgB += b;
      sampleCount += 1;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      // 偏好中高饱和且不过暗/不过白的电影强调色
      const lumaWeight = 1 - Math.abs(luma - 0.56) * 1.4;
      const score = sat * 1.8 + Math.max(0, lumaWeight);
      if (score > bestVibrantScore) {
        bestVibrantScore = score;
        bestVibrant = [r, g, b];
      }
    }

    if (sampleCount === 0) {
      return null;
    }

    const mr = avgR / sampleCount;
    const mg = avgG / sampleCount;
    const mb = avgB / sampleCount;
    const [vr, vg, vb] = bestVibrant;

    // 暗场保护：bg 压低至 12% 明度、c3 压低至 24% 明度，确保任何封面提取配色都不会过曝刺眼
    const bg = rgbToHex(mr * 0.14 + 4, mg * 0.14 + 6, mb * 0.16 + 10);
    const c3 = rgbToHex(mr * 0.28 + 8, mg * 0.28 + 10, mb * 0.32 + 14);
    const c1 = rgbToHex(mr * 0.58 + vr * 0.22, mg * 0.58 + vg * 0.22, mb * 0.58 + vb * 0.22);
    const c2 = rgbToHex(Math.min(255, vr * 0.92 + 28), Math.min(255, vg * 0.92 + 28), Math.min(255, vb * 0.92 + 28));
    const accent = rgbToHex(Math.min(255, vr * 0.8 + 68), Math.min(255, vg * 0.8 + 68), Math.min(255, vb * 0.8 + 68));

    return { bg, c1, c2, c3, accent };
  } catch {
    return null;
  }
};
