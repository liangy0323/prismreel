import { DEFAULT_MUSIC_STORYBOARD } from '@prismreel/shared';
import type {
  DetectedAudioSection,
  MusicStoryboardSection,
  MusicStoryboardSectionPatch,
  MusicVisualScene,
  MusicVisualShaderId,
  MusicVisualStoryboard,
  ThemePalette,
} from '@prismreel/shared';

import type { BuiltinMusicShaderId, EvaluatedStoryboardFrame } from '@/types';

import { createPostFxForPreset, resolvePostFxConfig } from '../webgl/post-fx';

/**
 * 规整整曲分镜配置，缺省或无效时返回严格关闭态
 */
export const resolveStoryboardConfig = (raw?: Partial<MusicVisualStoryboard> | null): MusicVisualStoryboard => {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sections)) {
    return { ...DEFAULT_MUSIC_STORYBOARD, sections: [] };
  }

  return {
    enabled: raw.enabled === true && raw.sections.length > 0,
    ...(raw.summary ? { summary: raw.summary } : {}),
    ...(raw.mode ? { mode: raw.mode } : {}),
    ...(raw.customShaders ? { customShaders: { ...raw.customShaders } } : {}),
    ...(raw.custom3dScene ? { custom3dScene: raw.custom3dScene } : {}),
    ...(raw.imageAssets ? { imageAssets: raw.imageAssets.map((image) => ({ ...image })) } : {}),
    advisor: raw.advisor === 'ai-director' ? 'ai-director' : 'energy-director',
    sections: raw.sections.map((section) => ({
      ...section,
      scenePatch: {
        ...section.scenePatch,
        ...(section.scenePatch.backgroundImagePatch
          ? { backgroundImagePatch: { ...section.scenePatch.backgroundImagePatch } }
          : {}),
        ...(section.scenePatch.palette ? { palette: { ...section.scenePatch.palette } } : {}),
      },
    })),
  };
};

/**
 * 将单个分镜段落的增量补丁安全合并到基础舞台场景上（保留用户画幅、安全区、水印、智能封面与歌词偏移）
 *
 * @param baseScene 项目基准场景配置
 * @param patch 目标分镜段落的增量视觉覆写
 */
export const applySectionPatchToScene = (
  baseScene: MusicVisualScene,
  patch: MusicStoryboardSectionPatch,
  storyboard = baseScene.storyboard
): MusicVisualScene => {
  const baseImage = baseScene.backgroundImage;
  const camera = patch.backgroundImagePatch;
  const image = storyboard?.imageAssets?.find((item) => item.assetId === camera?.assetId) ?? baseImage;
  const keepImage = storyboard?.mode === 'image-cinema' && Boolean(image);
  const customSource =
    (patch.customShaderKey && storyboard?.customShaders?.[patch.customShaderKey]) ||
    (baseScene.shaderId === 'custom' ? baseScene.customFragmentShader : undefined);
  const requestedShader: MusicVisualShaderId = keepImage ? 'image-backdrop' : (patch.shaderId ?? baseScene.shaderId);
  const threeScene = storyboard?.custom3dScene ?? baseScene.custom3dScene;
  const nextShaderId =
    (requestedShader === 'custom' && !customSource) ||
    (requestedShader === 'image-backdrop' && !image) ||
    (requestedShader === 'custom-3d' && !threeScene)
      ? 'prism-aurora'
      : requestedShader;
  const nextPostFx = patch.postFxPreset
    ? createPostFxForPreset(patch.postFxPreset)
    : resolvePostFxConfig(baseScene.postFx);

  const merged: MusicVisualScene = {
    ...baseScene,
    shaderId: nextShaderId,
    palette: {
      ...baseScene.palette,
      ...(patch.palette ?? {}),
    },
    foregroundMode: patch.foregroundMode ?? baseScene.foregroundMode,
    lyricStyle: patch.lyricStyle ?? baseScene.lyricStyle,
    intensity: patch.intensity ?? baseScene.intensity,
    speed: patch.speed ?? baseScene.speed,
    postFx: nextPostFx,
  };

  if (nextShaderId === 'custom' && customSource) {
    merged.customFragmentShader = customSource;
  } else {
    delete merged.customFragmentShader;
  }
  if (nextShaderId === 'custom-3d' && threeScene) {
    merged.custom3dScene = threeScene;
    merged.camera3dPatch = patch.camera3dPatch;
  } else {
    delete merged.custom3dScene;
    delete merged.camera3dPatch;
  }
  if (nextShaderId === 'image-backdrop' && image) {
    merged.backgroundImage = { ...image, ...camera, assetId: image.assetId };
  }

  return merged;
};

/**
 * 离线能量节拍导演：在未配置本地大模型或离线状态下，根据歌曲自动切分段落一键编排富有电影起承转合的整曲 MV 分镜剧本
 *
 * @param baseScene 项目当前基础场景
 * @param detectedSections 由离线分析器切分出的歌曲情绪结构段
 */
export const buildRuleBasedStoryboard = (
  baseScene: MusicVisualScene,
  detectedSections: readonly DetectedAudioSection[]
): MusicVisualStoryboard => {
  const keepImage = baseScene.shaderId === 'image-backdrop' && Boolean(baseScene.backgroundImage);
  const keepCustom = baseScene.shaderId === 'custom' && Boolean(baseScene.customFragmentShader);
  const keepThree = baseScene.shaderId === 'custom-3d' && Boolean(baseScene.custom3dScene);
  const baseBuiltin =
    baseScene.shaderId === 'custom' || baseScene.shaderId === 'custom-3d' || baseScene.shaderId === 'image-backdrop'
      ? 'prism-aurora'
      : baseScene.shaderId;
  const pickPalette = (): Partial<ThemePalette> => ({ ...baseScene.palette });

  const chorusShader: BuiltinMusicShaderId =
    baseBuiltin === 'neon-stage'
      ? 'molten-obsidian'
      : baseBuiltin === 'molten-obsidian'
        ? 'cosmic-nebula'
        : baseBuiltin === 'ink-landscape'
          ? 'golden-dusk'
          : 'neon-stage';
  const verseShader =
    baseBuiltin === 'prism-aurora' ? 'velvet-bokeh' : baseBuiltin === 'velvet-bokeh' ? 'neon-rain-street' : baseBuiltin;
  const preChorusShader: BuiltinMusicShaderId = baseBuiltin === 'cosmic-nebula' ? 'molten-obsidian' : 'cosmic-nebula';
  const bridgeShader: BuiltinMusicShaderId = baseBuiltin === 'velvet-bokeh' ? 'prism-aurora' : 'velvet-bokeh';

  const preserveHiddenLyrics = baseScene.lyricStyle === 'hidden';

  const sections: MusicStoryboardSection[] = detectedSections.map((seg) => {
    let patch: MusicStoryboardSectionPatch;
    let transition: MusicStoryboardSection['transition'];
    let transitionSec: number;

    switch (seg.kind) {
      case 'intro':
        patch = {
          shaderId: baseBuiltin,
          palette: { ...baseScene.palette },
          foregroundMode: baseScene.foregroundMode,
          lyricStyle: preserveHiddenLyrics ? 'hidden' : 'cinema-line',
          intensity: 0.78,
          speed: 0.78,
          postFxPreset: 'cinema',
        };
        transition = 'crossfade';
        transitionSec = 0.7;
        break;
      case 'pre-chorus':
        patch = {
          shaderId: preChorusShader,
          palette: pickPalette(),
          foregroundMode: 'sound-rail',
          lyricStyle: preserveHiddenLyrics ? 'hidden' : 'focus-depth',
          intensity: 1.18,
          speed: 1.12,
          postFxPreset: 'cinema',
        };
        transition = 'zoom-cut';
        transitionSec = 0.65;
        break;
      case 'chorus':
        patch = {
          shaderId: chorusShader,
          palette: pickPalette(),
          foregroundMode: 'minimal-cinema',
          lyricStyle: preserveHiddenLyrics ? 'hidden' : 'editorial-kinetic',
          intensity: 1.45,
          speed: 1.28,
          postFxPreset: 'live-punch',
        };
        transition = 'beat-flash';
        transitionSec = 0.6;
        break;
      case 'bridge':
        patch = {
          shaderId: bridgeShader,
          palette: pickPalette(),
          foregroundMode: 'vinyl-disc',
          lyricStyle: preserveHiddenLyrics ? 'hidden' : 'focus-depth',
          intensity: 0.88,
          speed: 0.84,
          postFxPreset: 'cinema',
        };
        transition = 'crossfade';
        transitionSec = 0.85;
        break;
      case 'outro':
        patch = {
          shaderId: baseBuiltin,
          palette: { ...baseScene.palette },
          foregroundMode: baseScene.foregroundMode,
          lyricStyle: preserveHiddenLyrics ? 'hidden' : 'cinema-line',
          intensity: 0.72,
          speed: 0.72,
          postFxPreset: 'cinema',
        };
        transition = 'crossfade';
        transitionSec = 0.9;
        break;
      default:
        patch = {
          shaderId: verseShader,
          palette: pickPalette(),
          foregroundMode: baseScene.foregroundMode,
          lyricStyle: preserveHiddenLyrics ? 'hidden' : 'focus-depth',
          intensity: 1.02,
          speed: 0.96,
          postFxPreset: 'cinema',
        };
        transition = 'crossfade';
        transitionSec = 0.75;
        break;
    }

    if (keepImage || keepCustom || keepThree) {
      patch.shaderId = keepImage ? 'image-backdrop' : keepThree ? 'custom-3d' : 'custom';
      delete patch.palette;
    }
    if (keepImage) {
      const quiet = seg.kind === 'intro' || seg.kind === 'outro';
      const chorus = seg.kind === 'chorus';
      patch.backgroundImagePatch = {
        fitMode: quiet ? 'contain' : 'cover',
        zoom: quiet ? 1.02 : chorus ? 1.25 : 1.12,
        dim: quiet ? 0.32 : 0.22,
        blur: quiet ? 0.24 : 0,
        drift: quiet ? 0.18 : 0.36,
        beatZoom: chorus ? 0.55 : 0.14,
        panParallax: quiet ? 0.08 : 0.18,
      };
    }

    if (keepThree) {
      patch.foregroundMode = baseScene.foregroundMode;
      const chorus = seg.kind === 'chorus';
      patch.camera3dPatch = {
        motion: { orbitSpeed: chorus ? 0.17 : 0.07, beatZoom: chorus ? 0.15 : 0.04 },
        lightIntensity: chorus ? 1.2 : 0.9,
      };
    }

    return {
      id: seg.id,
      kind: seg.kind,
      label: seg.label,
      startSec: seg.startSec,
      endSec: seg.endSec,
      avgEnergy: seg.avgEnergy,
      transition,
      transitionSec,
      scenePatch: patch,
    };
  });

  return {
    enabled: sections.length > 0,
    summary: `已依据能量曲线与鼓点自动编排 ${sections.length} 段整曲 MV 分镜，副歌 Drop 自动触发强拍闪切与杂志大字爆发`,
    advisor: 'energy-director',
    mode: keepImage ? 'image-cinema' : keepThree ? 'song-custom-3d' : keepCustom ? 'song-custom' : 'preset-mix',
    sections,
  };
};

/**
 * 确定性分镜时间轴求值器：给定任意曲目时刻 `timeSec`，零帧间状态推导当前段落场景与跨段双着色器转场参数
 *
 * 严格遵循 `renderAt(t)` 确定性原则：在相同 `(timeSec, audioFrame, baseScene)` 输入下，实时预览、任意拖动跳转与离线导出得到一致的段落场景与转场权重
 * （注：实时播放态为提升微动态响应会按 55% 权重融合实时 `AnalyserNode` 频谱，离线导出则使用确定性离线 PCM 分析频谱）。
 *
 * @param baseScene 项目基准场景配置（含可选 `storyboard`）
 * @param timeSec 当前曲目时刻（秒）
 */
export const evaluateStoryboardAtTime = (
  baseScene: MusicVisualScene,
  timeSec: number,
  preparedSections?: readonly MusicVisualScene[]
): EvaluatedStoryboardFrame => {
  const storyboard = baseScene.storyboard;
  if (!storyboard?.enabled || storyboard.sections.length === 0) {
    return {
      activeScene: baseScene,
      transition: null,
      activeSection: null,
      activeIndex: -1,
    };
  }

  const sections = storyboard.sections;
  const safeTime = Number.isFinite(timeSec) ? timeSec : 0;

  // 定位当前时刻命中的分镜段（边界外安全夹紧到首段或末段）
  let activeIndex = 0;
  for (let i = 0; i < sections.length; i += 1) {
    if (safeTime >= sections[i]!.startSec - 0.0001) {
      activeIndex = i;
    } else {
      break;
    }
  }

  const activeSection = sections[activeIndex]!;
  const activeScene = preparedSections?.[activeIndex] ?? applySectionPatchToScene(baseScene, activeSection.scenePatch);

  // 当处于新段落入段转场窗口内，驱动 2-Pass FBO 双着色器平滑溶解 / 强拍闪切 / 推拉穿梭转场
  if (activeIndex > 0) {
    const elapsedInSection = safeTime - activeSection.startSec;
    const sectionSpan = Math.max(0.5, activeSection.endSec - activeSection.startSec);
    const effectiveTransSec = Math.min(activeSection.transitionSec, sectionSpan * 0.45);
    if (elapsedInSection >= 0 && elapsedInSection < effectiveTransSec && effectiveTransSec > 0.05) {
      const prevSection = sections[activeIndex - 1]!;
      const fromScene =
        preparedSections?.[activeIndex - 1] ?? applySectionPatchToScene(baseScene, prevSection.scenePatch);
      const progress = Math.min(1, Math.max(0, elapsedInSection / effectiveTransSec));
      return {
        activeScene,
        transition: {
          fromScene,
          progress,
          style: activeSection.transition,
        },
        activeSection,
        activeIndex,
      };
    }
  }

  return {
    activeScene,
    transition: null,
    activeSection,
    activeIndex,
  };
};

/**
 * 为不可变工程快照预合并分镜场景，使 60fps 采样只计算段落与转场进度。
 */
export const createStoryboardEvaluator = (scene: MusicVisualScene) => {
  const sections = scene.storyboard?.enabled
    ? scene.storyboard.sections.map((section) => applySectionPatchToScene(scene, section.scenePatch))
    : undefined;
  return (timeSec: number) => evaluateStoryboardAtTime(scene, timeSec, sections);
};
