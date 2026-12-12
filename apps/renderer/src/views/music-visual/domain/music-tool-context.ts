import type { MusicVisualBackgroundImage, ThemePalette } from '@prismreel/shared';
import { extractCoverPaletteFromImage } from '@/engine/cover/cover-palette';
import type { MusicStageParams, MusicToolSetup, ResolveImage } from '@/types';
import { describeForeground, stageControls } from './music-stage-controls';

/**
 * 两种协议都只在本地提取参考色。取消请求后不再读取像素或把结果交给模型。
 */
export const readReferencePalette = async (
  resolveImage: ResolveImage,
  id: string,
  signal: AbortSignal
): Promise<ThemePalette | null> => {
  signal.throwIfAborted();
  const image = await resolveImage(id).catch(() => null);
  signal.throwIfAborted();
  return image && extractCoverPaletteFromImage(image);
};

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const name = (value: unknown) =>
  typeof value === 'string' && !/^(?:blob|data|file):/i.test(value)
    ? value.split(/[\\/]/).pop()?.slice(0, 120)
    : undefined;

/**
 * 以静态镜头计算原图露出与舞台覆盖，排除氛围填充区域。
 * 分支和焦点偏移与图片着色器一致，不将动态节拍推近误报为固定裁切。
 */
const framing = (image: MusicVisualBackgroundImage, aspect: MusicStageParams['aspectRatio']) => {
  const { width, height, zoom, fitMode, focalX, focalY } = image;
  const ratio = ((aspect === '16:9' ? 16 / 9 : aspect === '9:16' ? 9 / 16 : 1) * height) / width;
  const cover = fitMode === 'cover' && zoom >= 1;
  const span = cover ? Math.min : Math.max;
  const x = span(1, ratio) / zoom;
  const y = span(1, 1 / ratio) / zoom;
  const visible = (axis: number, focus: number) => {
    if (cover) return axis;
    const start = (1 - axis) / 2 + (zoom > 1 ? (focus - 0.5) * 0.25 : 0);
    return Math.min(1, start + axis) - Math.max(0, start);
  };
  const w = visible(x, focalX);
  const h = visible(y, focalY);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    visibleWidthRatio: round(w),
    visibleHeightRatio: round(h),
    stageCoverage: round((w * h) / (x * y)),
    staticBaseline: true,
  };
};

/**
 * 从当前草稿投影生效图层，逐项选取参数，避免把整张图片或源码默认带入每次回传。
 */
export const describeToolStage = (stage: MusicStageParams, lines?: number): Record<string, unknown> => {
  const image = stage.shaderId === 'image-backdrop' ? stage.backgroundImage : undefined;
  const opacity = image?.overlayOpacity ?? 0;
  const hasCustomShader = Boolean(image && stage.customFragmentShader);
  return {
    mode: stage.shaderId,
    storyboard: {
      enabled: !!stage.storyboard?.enabled,
      sections: stage.storyboard?.sections.length ?? 0,
      mode: stage.storyboard?.mode,
    },
    scene3d: stage.shaderId === 'custom-3d' ? { nodes: stage.custom3dScene?.nodes.length } : undefined,
    foreground: describeForeground(stage, lines),
    controls: stageControls(stage),
    backdrop: image && {
      assetId: image.assetId,
      width: image.width,
      height: image.height,
      fitMode: image.fitMode,
      zoom: image.zoom,
      focalX: image.focalX,
      focalY: image.focalY,
      dim: image.dim,
      blur: image.blur,
      drift: image.drift,
      beatZoom: image.beatZoom,
      panParallax: image.panParallax,
      ...framing(image, stage.aspectRatio),
    },
    overlayFx: {
      enabled: hasCustomShader && opacity > 0,
      opacity,
      hasCustomShader,
      blendMode: image?.overlayBlendMode ?? 'normal',
    },
    palette: { ...stage.palette },
  };
};

/**
 * 本轮附件沿用用户顺序，图库单列。只传音频分析数值，不透传歌词片段或文件路径。
 */
export const createMusicToolContext = ({
  base,
  images,
  context,
  allowPresets,
}: MusicToolSetup): Record<string, unknown> => {
  const { audio, lyrics } = context;
  return {
    aspectRatio: base.aspectRatio,
    allowPresets: allowPresets === true,
    stage: describeToolStage(base, record(lyrics) ? finite(lyrics.lineCount) : undefined),
    turnImages: images.map(({ assetId, role }) => ({ assetId, role })),
    projectImages: (context.imageAssets ?? []).map((asset) => ({
      assetId: asset.assetId,
      fileName: name(asset.fileName),
      width: 'width' in asset ? finite(asset.width) : undefined,
      height: 'height' in asset ? finite(asset.height) : undefined,
    })),
    lyrics: record(lyrics) ? { lineCount: finite(lyrics.lineCount) } : undefined,
    audio: record(audio)
      ? {
          title: name(audio.title),
          durationSec: finite(audio.durationSec),
          bpm: finite(audio.bpm),
          sections: Array.isArray(audio.sections)
            ? audio.sections
                .slice(0, 16)
                .filter(record)
                .map((section) => ({
                  kind: name(section.kind),
                  startSec: finite(section.startSec),
                  endSec: finite(section.endSec),
                  avgEnergy: finite(section.avgEnergy),
                  peakBass: finite(section.peakBass),
                }))
            : undefined,
        }
      : null,
  };
};
