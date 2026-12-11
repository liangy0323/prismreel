import type { RgbTuple } from '@/types';

/**
 * 将 HEX 颜色字符串解析为 0~1 范围的 RGB 三元组，非法格式自动回退兜底色值
 *
 * @param hex 十六进制颜色（支持 `#rgb` 与 `#rrggbb`）
 * @param fallback 格式非法时使用的默认 RGB 三元组
 */
export const hexToRgb01 = (hex: string, fallback: RgbTuple): RgbTuple => {
  const cleaned = hex.trim().replace(/^#/, '');

  if (cleaned.length === 3 && /^[0-9a-f]{3}$/i.test(cleaned)) {
    const r = Number.parseInt(cleaned[0] + cleaned[0], 16) / 255;
    const g = Number.parseInt(cleaned[1] + cleaned[1], 16) / 255;
    const b = Number.parseInt(cleaned[2] + cleaned[2], 16) / 255;
    return [r, g, b];
  }

  if (cleaned.length >= 6 && /^[0-9a-f]{6}/i.test(cleaned)) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16) / 255;
    const g = Number.parseInt(cleaned.slice(2, 4), 16) / 255;
    const b = Number.parseInt(cleaned.slice(4, 6), 16) / 255;
    return [r, g, b];
  }

  return fallback;
};
