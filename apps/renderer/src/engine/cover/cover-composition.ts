import { MUSIC_COVER_ANCHORS } from '@prismreel/shared';
import type {
  MusicCoverAnchor,
  MusicCoverPlacementAdvice,
  MusicCoverStyle,
  MusicVisualScene,
  StageCompositionMetrics,
} from '@prismreel/shared';
import { resolveAnchorCoordinates, mapAnchorToGridCell } from './cover-geometry';

/**
 * 实时采样当前已渲染的 WebGL2 + Canvas 2D 舞台低分辨率 3×3 九宫格感知亮度与视觉复杂度分布
 *
 * @param bgCanvas 已渲染完成的背景 WebGL2 画布
 * @param fgCanvas 已渲染完成的前景 Canvas 2D 画布
 */
export const sampleStageCompositionMetrics = (
  bgCanvas: HTMLCanvasElement,
  fgCanvas?: HTMLCanvasElement | null
): StageCompositionMetrics | null => {
  if (typeof document === 'undefined' || bgCanvas.width <= 0 || bgCanvas.height <= 0) {
    return null;
  }

  const gridPixels = 24;
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = gridPixels;
  probeCanvas.height = gridPixels;
  const ctx = probeCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }

  try {
    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, gridPixels, gridPixels);
    ctx.drawImage(bgCanvas, 0, 0, gridPixels, gridPixels);
    if (fgCanvas && fgCanvas.width > 0 && fgCanvas.height > 0) {
      ctx.drawImage(fgCanvas, 0, 0, gridPixels, gridPixels);
    }
    const pixels = ctx.getImageData(0, 0, gridPixels, gridPixels).data;

    const lumaSums = new Float64Array(9);
    const lumaSqSums = new Float64Array(9);
    const counts = new Uint32Array(9);
    let totalLuma = 0;

    for (let y = 0; y < gridPixels; y += 1) {
      const row = Math.min(2, Math.floor((y / gridPixels) * 3));
      for (let x = 0; x < gridPixels; x += 1) {
        const col = Math.min(2, Math.floor((x / gridPixels) * 3));
        const cell = row * 3 + col;
        const idx = (y * gridPixels + x) * 4;
        const luma = (0.2126 * pixels[idx]! + 0.7152 * pixels[idx + 1]! + 0.0722 * pixels[idx + 2]!) / 255;
        lumaSums[cell]! += luma;
        lumaSqSums[cell]! += luma * luma;
        counts[cell]! += 1;
        totalLuma += luma;
      }
    }

    const lumaGrid: number[] = [];
    const busyGrid: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      const n = Math.max(1, counts[i]!);
      const mean = lumaSums[i]! / n;
      const variance = Math.max(0, lumaSqSums[i]! / n - mean * mean);
      lumaGrid.push(Math.round(mean * 1000) / 1000);
      busyGrid.push(Math.round(Math.min(1, Math.sqrt(variance) * 3.2) * 1000) / 1000);
    }

    return {
      lumaGrid,
      busyGrid,
      averageLuma: Math.round((totalLuma / (gridPixels * gridPixels)) * 1000) / 1000,
    };
  } catch {
    return null;
  }
};

/**
 * 纯 TS 构图感知智能择位引擎（无大模型配置时的零延迟高质量决策器，同时作为 AI 择位的安全基线）
 *
 * 综合当前 WebGL2 着色器主视觉焦区、画幅比例、前景主体、歌词占区、平台安全区与实拍九宫格亮度分布，
 * 自动挑选最和谐且绝不遮挡主体的封面形态与摆放坐标。
 *
 * @param scene 当前场景视觉参数
 * @param hasLyrics 当前是否正在渲染可见歌词
 * @param metrics 可选当前舞台实拍 3×3 九宫格亮度与视觉复杂度分布
 */
export const computeSmartCoverPlacement = (
  scene: MusicVisualScene,
  hasLyrics: boolean,
  metrics?: StageCompositionMetrics | null
): MusicCoverPlacementAdvice => {
  const isPortrait = scene.aspectRatio === '9:16';
  const isDouyinPortrait = isPortrait && scene.safeAreaPreset === 'douyin';
  const hasCenterSubject = scene.foregroundMode === 'vinyl-disc' || scene.foregroundMode === 'sound-rail';

  // 1. 结合当前着色器视觉密度与前景主体形态选择最协调的封面融合样式
  let style: MusicCoverStyle = 'floating-card';
  const hasStageSubject = [
    'vinyl-turntable-3d',
    'jiangnan-rain',
    'prism-wave-3d',
    'cassette-deck-3d',
    'dj-stage-3d',
    'moon-tide',
  ].includes(scene.shaderId);
  if (hasStageSubject) {
    style = 'corner-badge';
  } else if (
    scene.shaderId === 'cosmic-nebula' ||
    scene.shaderId === 'vinyl-orbit' ||
    scene.shaderId === 'spectrum-matrix'
  ) {
    style = 'corner-badge';
  } else if (
    (scene.shaderId === 'velvet-bokeh' || scene.shaderId === 'neon-rain-street' || scene.shaderId === 'rain-glass') &&
    scene.foregroundMode !== 'vinyl-disc'
  ) {
    style = 'vinyl-sleeve';
  } else if (scene.foregroundMode === 'vinyl-disc') {
    style = 'corner-badge';
  }

  // 2. 为 5 个候选锚点执行多因子构图打分
  const scores: Record<MusicCoverAnchor, number> = {
    'top-left': 1.2,
    'top-right': 1.0,
    'center-top': 0.8,
    'center-left': 1.1,
    'bottom-left': 0.85,
    'bottom-right': -Infinity,
    center: -Infinity,
  };

  if (hasStageSubject) {
    scores['center-top'] -= 5;
    scores['center-left'] -= 3;
    scores[scene.shaderId === 'jiangnan-rain' ? 'top-right' : 'top-left'] += 2;
  }
  // 着色器焦点避让先验
  if (scene.shaderId === 'cosmic-nebula' || scene.shaderId === 'vinyl-orbit') {
    scores['top-left'] += 1.5;
    scores['top-right'] += 1.25;
    scores['center-top'] -= 2.2;
    scores['center-left'] -= 0.4;
  } else if (scene.shaderId === 'ink-landscape' || scene.shaderId === 'golden-dusk') {
    // 避让右上月轮与落日丁达尔光源
    scores['top-left'] += 1.5;
    scores['top-right'] -= 1.8;
    scores['center-left'] += 0.9;
  } else if (
    scene.shaderId === 'neon-stage' ||
    scene.shaderId === 'sonic-terrain' ||
    scene.shaderId === 'spectrum-matrix'
  ) {
    scores['top-left'] += 1.35;
    scores['top-right'] += 1.25;
    scores['center-top'] += hasCenterSubject ? -1.4 : 0.9;
    scores['bottom-left'] -= 1.2;
  } else if (
    scene.shaderId === 'velvet-bokeh' ||
    scene.shaderId === 'neon-rain-street' ||
    scene.shaderId === 'rain-glass'
  ) {
    scores['bottom-left'] += isPortrait ? 0.3 : 1.15;
    scores['center-left'] += 1.0;
    scores['top-left'] += 0.85;
  } else {
    // prism-aurora / molten-obsidian / ocean-glow / custom
    scores['center-left'] += isPortrait ? -0.4 : 1.15;
    scores['center-top'] += isPortrait && !hasCenterSubject ? 1.45 : -0.3;
    scores['top-left'] += 0.95;
  }

  // 前景主体避让：存在中央黑胶或声场光轨时避开中上部主轴
  if (hasCenterSubject) {
    scores['center-top'] -= 2.4;
  }

  // 竖屏画幅更适合中上或左上平衡构图
  if (isPortrait) {
    scores['center-left'] -= 0.65;
    scores['top-left'] += 0.45;
  }

  // 抖音竖屏安全区硬性避让：严禁进入右侧 14% 交互栏与左下角文案区
  if (isDouyinPortrait) {
    scores['top-right'] -= 4.0;
    scores['bottom-left'] -= 2.5;
    scores['top-left'] += 1.2;
    if (!hasCenterSubject) {
      scores['center-top'] += 1.1;
    }
  } else if (scene.safeAreaPreset === 'bilibili') {
    scores['bottom-left'] -= 1.0;
  }

  // 有同步歌词时适当避开底部偏中下方区
  if (hasLyrics) {
    scores['bottom-left'] -= isPortrait ? 1.0 : 0.25;
  }

  // 融合实拍 WebGL2 + Canvas 九宫格亮度分布：优先落位于暗部、低视觉噪点的呼吸留白区
  let usedCanvasMetrics = false;
  if (metrics && metrics.lumaGrid.length === 9 && metrics.busyGrid.length === 9) {
    usedCanvasMetrics = true;
    for (const anchor of MUSIC_COVER_ANCHORS) {
      const cell = mapAnchorToGridCell(anchor);
      const cellLuma = metrics.lumaGrid[cell] ?? 0.3;
      const cellBusy = metrics.busyGrid[cell] ?? 0.3;
      scores[anchor] += (1 - cellLuma) * 1.45 + (1 - cellBusy) * 0.85;
    }
  }

  // 选出得分最高的最优锚点
  let bestAnchor: MusicCoverAnchor = 'top-left';
  let bestScore = -Infinity;
  for (const anchor of MUSIC_COVER_ANCHORS) {
    if (scores[anchor] > bestScore) {
      bestScore = scores[anchor];
      bestAnchor = anchor;
    }
  }

  const coords = resolveAnchorCoordinates(bestAnchor, scene.aspectRatio, scene.safeAreaPreset, style);
  const scale = isPortrait ? (style === 'corner-badge' ? 0.94 : 0.92) : style === 'vinyl-sleeve' ? 0.96 : 1;

  // 生成透明可读的中文构图择位说明
  const anchorNames: Record<MusicCoverAnchor, string> = {
    'top-left': '左上留白',
    'top-right': '右上留白',
    'center-top': '中上黄金区',
    'center-left': '左侧暗部',
    'bottom-left': '左下温润区',
    'bottom-right': '右下区',
    center: '中央区',
  };

  let reason: string;
  if (isDouyinPortrait) {
    reason = `已严格避开抖音右侧图标栏与底部文案区，落位于${anchorNames[bestAnchor]}`;
  } else if (scene.shaderId === 'cosmic-nebula' || scene.shaderId === 'vinyl-orbit') {
    reason = `已避开深空黑洞中心奇点，采用紧凑徽标落位于${anchorNames[bestAnchor]}`;
  } else if (scene.shaderId === 'ink-landscape' || scene.shaderId === 'golden-dusk') {
    reason = `已避开右上主光源与远景构图焦点，落位于${anchorNames[bestAnchor]}`;
  } else if (
    scene.shaderId === 'neon-stage' ||
    scene.shaderId === 'sonic-terrain' ||
    scene.shaderId === 'spectrum-matrix'
  ) {
    reason = `已避开舞台光束与底部反射主轴，落位于${anchorNames[bestAnchor]}`;
  } else if (usedCanvasMetrics) {
    reason = `已感知当前画布光影暗区与${hasLyrics ? '歌词排版' : '主视觉'}，优选${anchorNames[bestAnchor]}`;
  } else {
    reason = `已结合${scene.aspectRatio}画幅与主视觉焦点，落位于${anchorNames[bestAnchor]}`;
  }

  return {
    style,
    placement: {
      anchor: bestAnchor,
      xRatio: coords.xRatio,
      yRatio: coords.yRatio,
      scale,
      reason,
    },
    advisor: 'composition-engine',
  };
};

/**
 * 将 RGB 通道分量格式化为标准六位十六进制色值
 */
