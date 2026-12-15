import { isIdentityAudioDsp, resolveEffectiveAudioDsp, summarizeActiveAudioModules } from '@prismreel/shared';
import type { AgentChatHistoryTurn, MusicVisualBackgroundImage, ThemePalette } from '@prismreel/shared';

import { extractCoverPaletteFromImage } from '@/engine/cover/cover-palette';
import type { EditorDirectorMessage, MusicStageParams, MusicToolSetup, ResolveImage } from '@/types';

import { describeForeground, stageControls } from './music-stage-controls';

/**
 * 仅在本机按受控素材编号提取参考色板，取消请求后停止读取像素。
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
const safeName = (value: unknown) =>
  typeof value === 'string' && !/^(?:blob|data|file):/i.test(value)
    ? value.split(/[\\/]/).pop()?.slice(0, 120)
    : undefined;

/**
 * 以静态镜头计算原图露出比例与舞台覆盖率，排除氛围填充区域。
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
 * 将当前分镜投影为紧凑、诚实的段落列表，每段明确标出实际绑定的素材编号或内置舞台。
 */
export const describeStoryboardSummary = (storyboard: MusicStageParams['storyboard']): Record<string, unknown> => {
  if (!storyboard || !storyboard.sections.length) {
    return { enabled: false, loop: false, sections: [] };
  }
  const assets = storyboard.imageAssets ?? [];
  const firstStart = storyboard.sections[0]!.startSec;
  const lastEnd = storyboard.sections[storyboard.sections.length - 1]!.endSec;
  return {
    enabled: storyboard.enabled,
    loop: storyboard.loop === true,
    cycleDurationSec: Math.round((lastEnd - firstStart) * 100) / 100,
    sections: storyboard.sections.map((section) => {
      const imgPatch = section.scenePatch.backgroundImagePatch;
      const imgAsset = imgPatch?.assetId ? assets.find((item) => item.assetId === imgPatch.assetId) : undefined;
      const source = imgPatch?.assetId
        ? 'image:' + imgPatch.assetId + (imgAsset?.fileName ? ' (' + safeName(imgAsset.fileName) + ')' : '')
        : section.scenePatch.shaderId && section.scenePatch.shaderId !== 'image-backdrop'
          ? 'builtin:' + section.scenePatch.shaderId
          : 'inherit';
      return {
        id: section.id,
        kind: section.kind,
        label: section.label,
        startSec: section.startSec,
        endSec: section.endSec,
        transition: section.transition,
        source,
        ...(imgPatch?.fitMode ? { fitMode: imgPatch.fitMode } : {}),
        ...(imgPatch?.zoom !== undefined ? { zoom: imgPatch.zoom } : {}),
        ...(section.scenePatch.intensity !== undefined ? { intensity: section.scenePatch.intensity } : {}),
        ...(section.scenePatch.speed !== undefined ? { speed: section.scenePatch.speed } : {}),
      };
    }),
  };
};

/**
 * 从当前草稿投影脱敏的完整舞台实况（主舞台、分镜时间轴、前景 7 图层与 4 控制面板），不包含源码或本地路径。
 */
export const describeToolStage = (stage: MusicStageParams, lines?: number): Record<string, unknown> => {
  const image = stage.shaderId === 'image-backdrop' ? stage.backgroundImage : undefined;
  const opacity = image?.overlayOpacity ?? 0;
  const hasOverlayShader = Boolean(stage.customFragmentShader && (image || stage.storyboard?.imageAssets?.length));
  const audioDsp = resolveEffectiveAudioDsp(stage);
  const activeAudioModules = summarizeActiveAudioModules(audioDsp);
  return {
    mode: stage.shaderId,
    hasCustom2dShader: stage.shaderId === 'custom' && Boolean(stage.customFragmentShader),
    storyboard: describeStoryboardSummary(stage.storyboard),
    audio: {
      recipe: audioDsp.recipe,
      customized: Boolean(audioDsp.customized),
      isIdentityBypass: isIdentityAudioDsp({ spec: audioDsp }),
      playbackRate: audioDsp.time.playbackRate,
      activeModules: activeAudioModules,
    },
    scene3d:
      stage.shaderId === 'custom-3d'
        ? stage.custom3dProgram
          ? {
              format: 'program',
              runtimeVersion: stage.custom3dProgram.runtimeVersion,
              revision: stage.custom3dProgram.digest,
              codeLines: stage.custom3dProgram.code.split('\n').length,
              parameters: stage.custom3dProgram.parameters,
              textureSlots: stage.custom3dProgram.textureSlots,
              cameraControl: stage.custom3dProgram.cameraControl,
              camera: stage.camera3dPatch,
            }
          : {
              format: 'legacy-json',
              nodes: stage.custom3dScene?.nodes.length ?? 0,
              cameraControl: 'host',
              camera: stage.custom3dScene?.camera,
            }
        : undefined,
    foreground: describeForeground(stage, lines),
    controls: stageControls(stage),
    backdrop: image && {
      assetId: image.assetId,
      fileName: safeName(image.fileName),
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
      enabled: hasOverlayShader && opacity > 0,
      opacity,
      hasCustomShader: hasOverlayShader,
      blendMode: image?.overlayBlendMode ?? 'screen',
    },
    palette: { ...stage.palette },
  };
};

/**
 * 为持久化历史对话恢复跨轮图片指代能力：若历史用户发言曾附带图片，在消息开头保留有序 assetId 标签。
 */
export const formatHistoryTurnWithImages = (
  message: Pick<EditorDirectorMessage, 'role' | 'content' | 'imageInputs'>,
  imageAssets?: ReadonlyArray<{ assetId: string; fileName?: string }>
): AgentChatHistoryTurn => {
  const role = message.role === 'user' ? 'user' : 'assistant';
  if (role !== 'user' || !message.imageInputs?.length) {
    return { role, content: message.content };
  }
  const tags = message.imageInputs.map((item, idx) => {
    const fileName = safeName(imageAssets?.find((asset) => asset.assetId === item.assetId)?.fileName);
    const meta = [fileName, 'role=' + item.role].filter(Boolean).join(', ');
    return `${idx + 1}=${item.assetId}(${meta})`;
  });
  return {
    role: 'user',
    content: `[本轮附带图片按选择顺序: ${tags.join(', ')}]\n${message.content}`,
  };
};

/**
 * 将时间秒数格式化为紧凑的 [mm:ss] 歌词时间戳。
 */
const formatLyricStamp = (sec: number): string => {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

/**
 * 将工程内已同步的 LRC 歌词提取为带时间码的紧凑文本清单，供导演按需通过 inspect_stage 读取。
 * 超长歌词按前段 + 中段 + 尾段均匀采样，兼顾完整结构与上下文预算。
 */
export const formatLyricsForDirector = (
  rawLyrics: unknown
): { lineCount: number; returnedCount: number; truncated: boolean; lines: string[] } => {
  if (!record(rawLyrics) || !Array.isArray(rawLyrics.lines)) {
    const fallbackCount = record(rawLyrics) ? (finite(rawLyrics.lineCount) ?? 0) : 0;
    return { lineCount: fallbackCount, returnedCount: 0, truncated: false, lines: [] };
  }

  const parsed: string[] = [];
  for (const row of rawLyrics.lines) {
    if (!record(row)) continue;
    const text = typeof row.text === 'string' ? row.text.replace(/\s+/g, ' ').trim().slice(0, 160) : '';
    if (!text) continue;
    const timeSec = finite(row.timeSec);
    parsed.push(timeSec !== undefined ? `[${formatLyricStamp(timeSec)}] ${text}` : text);
  }

  const total = parsed.length;
  const maxLines = 120;
  const maxChars = 6_000;
  let selected = parsed;
  let truncated = false;

  if (parsed.length > maxLines) {
    truncated = true;
    const head = parsed.slice(0, 45);
    const midStart = Math.max(45, Math.floor((parsed.length - 45) / 2));
    const mid = parsed.slice(midStart, midStart + 45);
    const tail = parsed.slice(-30);
    selected = [...head, '…（已省略部分重复段落）…', ...mid, '…（已省略部分段落）…', ...tail];
  }

  const bounded: string[] = [];
  let chars = 0;
  for (const line of selected) {
    if (chars + line.length + 1 > maxChars && bounded.length > 0) {
      truncated = true;
      break;
    }
    bounded.push(line);
    chars += line.length + 1;
  }

  return {
    lineCount: total,
    returnedCount: bounded.filter((line) => !line.startsWith('…（')).length,
    truncated,
    lines: bounded,
  };
};

/**
 * 组装发往模型的完整脱敏舞台实况快照（含曲目、4 层舞台状态、本轮有序图片与工程图库使用情况）。
 */
export const createMusicToolContext = ({ base, images, context }: MusicToolSetup): Record<string, unknown> => {
  const { audio, lyrics, trimRange } = context;
  const lineCount = record(lyrics) ? finite(lyrics.lineCount) : undefined;
  const usedIn = (assetId: string): string[] => {
    const refs: string[] = [];
    if (base.shaderId === 'image-backdrop' && base.backgroundImage?.assetId === assetId) refs.push('backdrop');
    if (base.storyboard?.enabled) {
      for (const section of base.storyboard.sections) {
        if (section.scenePatch.backgroundImagePatch?.assetId === assetId) refs.push('storyboard:' + section.id);
      }
    }
    return refs;
  };
  return {
    aspectRatio: base.aspectRatio,
    track: {
      title: safeName(base.trackTitle) || (record(audio) ? safeName(audio.title) : undefined),
      artist: safeName(base.artist),
      durationSec: record(audio) ? finite(audio.durationSec) : undefined,
      trimRange: Array.isArray(trimRange) ? trimRange : undefined,
      bpm: record(audio) ? finite(audio.bpm) : undefined,
      hasLyrics: (lineCount ?? 0) > 0,
      hasCover: Boolean(base.cover.dataUrl),
      sections:
        record(audio) && Array.isArray(audio.sections)
          ? audio.sections
              .slice(0, 16)
              .filter(record)
              .map((section) => ({
                kind: safeName(section.kind),
                startSec: finite(section.startSec),
                endSec: finite(section.endSec),
                avgEnergy: finite(section.avgEnergy),
                peakBass: finite(section.peakBass),
              }))
          : undefined,
    },
    stage: describeToolStage(base, lineCount),
    turnImages: images.map(({ assetId, role, name }, idx) => {
      const asset = context.imageAssets?.find((item) => item.assetId === assetId);
      return {
        index: idx + 1,
        assetId,
        fileName: safeName(name || asset?.fileName),
        width: asset && 'width' in asset ? finite(asset.width) : undefined,
        height: asset && 'height' in asset ? finite(asset.height) : undefined,
        role,
      };
    }),
    projectImages: (context.imageAssets ?? []).map((asset) => ({
      assetId: asset.assetId,
      fileName: safeName(asset.fileName),
      width: 'width' in asset ? finite(asset.width) : undefined,
      height: 'height' in asset ? finite(asset.height) : undefined,
      usedIn: usedIn(asset.assetId),
    })),
    lyrics: record(lyrics) ? { lineCount } : undefined,
  };
};
