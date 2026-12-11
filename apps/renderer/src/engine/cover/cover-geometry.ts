import {
  DEFAULT_MUSIC_COVER_ASSET,
  DEFAULT_MUSIC_COVER_PLACEMENT,
  MUSIC_COVER_ANCHORS,
  MUSIC_COVER_SOURCES,
  MUSIC_COVER_STYLES,
} from '@prismreel/shared';
import type {
  AspectRatio,
  MusicCoverAnchor,
  MusicCoverPlacement,
  MusicCoverSource,
  MusicCoverStyle,
  MusicVisualCoverAsset,
  MusicVisualSafeAreaPreset,
} from '@prismreel/shared';

const COVER_SOURCE_SET = new Set<string>(MUSIC_COVER_SOURCES);
const COVER_STYLE_SET = new Set<string>(MUSIC_COVER_STYLES);
const COVER_ANCHOR_SET = new Set<string>(MUSIC_COVER_ANCHORS);

/**
 * 规整智能封面资产配置（严格默认关闭，绝不擅自启用封面遮挡纯光影舞台）
 *
 * @param raw 可选原始封面配置对象
 */
export const resolveCoverAsset = (raw?: Partial<MusicVisualCoverAsset> | null): MusicVisualCoverAsset => {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_MUSIC_COVER_ASSET,
      placement: { ...DEFAULT_MUSIC_COVER_PLACEMENT },
    };
  }

  const source: MusicCoverSource =
    typeof raw.source === 'string' && COVER_SOURCE_SET.has(raw.source)
      ? (raw.source as MusicCoverSource)
      : DEFAULT_MUSIC_COVER_ASSET.source;
  const style: MusicCoverStyle =
    typeof raw.style === 'string' && COVER_STYLE_SET.has(raw.style)
      ? (raw.style as MusicCoverStyle)
      : DEFAULT_MUSIC_COVER_ASSET.style;
  const dataUrl = typeof raw.dataUrl === 'string' ? raw.dataUrl.trim() : '';
  const placementMode = raw.placementMode === 'manual' ? 'manual' : 'auto-ai';
  const rawPlacement = raw.placement;
  const anchor: MusicCoverAnchor =
    rawPlacement && typeof rawPlacement.anchor === 'string' && COVER_ANCHOR_SET.has(rawPlacement.anchor)
      ? rawPlacement.anchor
      : DEFAULT_MUSIC_COVER_PLACEMENT.anchor;
  const clamp = (val: unknown, min: number, max: number, fb: number): number =>
    typeof val === 'number' && Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : fb;

  const placement: MusicCoverPlacement = {
    anchor,
    xRatio: clamp(rawPlacement?.xRatio, 0.08, 0.92, DEFAULT_MUSIC_COVER_PLACEMENT.xRatio),
    yRatio: clamp(rawPlacement?.yRatio, 0.1, 0.88, DEFAULT_MUSIC_COVER_PLACEMENT.yRatio),
    scale: clamp(rawPlacement?.scale, 0.65, 1.35, DEFAULT_MUSIC_COVER_PLACEMENT.scale),
    ...(rawPlacement?.reason ? { reason: rawPlacement.reason } : {}),
  };

  return {
    enabled: raw.enabled === true && Boolean(dataUrl),
    source,
    dataUrl,
    style,
    placementMode,
    placement,
    ...(raw.attribution ? { attribution: raw.attribution } : {}),
    ...(raw.extractedPalette ? { extractedPalette: { ...raw.extractedPalette } } : {}),
  };
};

/**
 * 按画幅比例、平台安全区与封面形态，将语义锚点解析为精确且不越界的舞台归一化坐标 `(xRatio, yRatio)`
 *
 * @param anchor 语义锚点名称
 * @param aspectRatio 当前画幅比例
 * @param safeAreaPreset 当前平台安全区预设
 * @param style 封面融合形态
 */
export const resolveAnchorCoordinates = (
  anchor: MusicCoverAnchor,
  aspectRatio: AspectRatio,
  safeAreaPreset: MusicVisualSafeAreaPreset,
  style: MusicCoverStyle
): { xRatio: number; yRatio: number } => {
  const isPortrait = aspectRatio === '9:16';
  const isSquare = aspectRatio === '1:1';
  const isDouyinPortrait = isPortrait && safeAreaPreset === 'douyin';
  const isBadge = style === 'corner-badge';

  if (anchor === 'center') return { xRatio: isDouyinPortrait ? 0.455 : 0.5, yRatio: 0.5 };
  if (anchor === 'bottom-right') {
    const left = resolveAnchorCoordinates('bottom-left', aspectRatio, safeAreaPreset, style);
    return { xRatio: isDouyinPortrait ? 0.64 : 1 - left.xRatio, yRatio: left.yRatio };
  }

  if (isPortrait) {
    switch (anchor) {
      case 'top-left':
        return { xRatio: isBadge ? 0.34 : 0.25, yRatio: isDouyinPortrait ? 0.22 : 0.19 };
      case 'top-right':
        return { xRatio: isDouyinPortrait ? 0.64 : isBadge ? 0.66 : 0.74, yRatio: isDouyinPortrait ? 0.22 : 0.19 };
      case 'center-top':
        return { xRatio: isDouyinPortrait ? 0.455 : 0.5, yRatio: isDouyinPortrait ? 0.235 : 0.22 };
      case 'center-left':
        return { xRatio: isBadge ? 0.33 : 0.24, yRatio: 0.45 };
      case 'bottom-left':
        return { xRatio: isBadge ? 0.34 : 0.25, yRatio: isDouyinPortrait ? 0.62 : 0.68 };
    }
  }

  if (isSquare) {
    switch (anchor) {
      case 'top-left':
        return { xRatio: isBadge ? 0.26 : 0.19, yRatio: 0.21 };
      case 'top-right':
        return { xRatio: isBadge ? 0.74 : 0.81, yRatio: 0.21 };
      case 'center-top':
        return { xRatio: 0.5, yRatio: 0.23 };
      case 'center-left':
        return { xRatio: isBadge ? 0.25 : 0.19, yRatio: 0.48 };
      case 'bottom-left':
        return { xRatio: isBadge ? 0.26 : 0.2, yRatio: 0.76 };
    }
  }

  // 16:9 横屏电影构图
  switch (anchor) {
    case 'top-left':
      return { xRatio: isBadge ? 0.19 : 0.145, yRatio: 0.24 };
    case 'top-right':
      return { xRatio: isBadge ? 0.81 : 0.855, yRatio: 0.24 };
    case 'center-top':
      return { xRatio: 0.5, yRatio: 0.23 };
    case 'center-left':
      return { xRatio: isBadge ? 0.19 : 0.155, yRatio: 0.49 };
    case 'bottom-left':
      return { xRatio: isBadge ? 0.19 : 0.155, yRatio: safeAreaPreset === 'bilibili' ? 0.72 : 0.75 };
  }
};

/**
 * 将锚点映射到 3×3 九宫格亮度矩阵的对应索引（行主序 0~8）
 */
export const mapAnchorToGridCell = (anchor: MusicCoverAnchor): number => {
  switch (anchor) {
    case 'top-left':
      return 0;
    case 'center-top':
      return 1;
    case 'top-right':
      return 2;
    case 'center-left':
      return 3;
    case 'bottom-left':
      return 6;
    case 'bottom-right':
      return 8;
    case 'center':
      return 4;
  }
};
