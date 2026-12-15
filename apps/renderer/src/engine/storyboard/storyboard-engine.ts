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
    ...(raw.loop === true ? { loop: true } : {}),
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
 * 段落显式声明 `shaderId`（非 image-backdrop）时优先切换至该舞台；
 * 段落显式声明 `backgroundImagePatch.assetId` 时严格绑定该受控图片，支持图片段与内置舞台自由混编。
 */
export const applySectionPatchToScene = (
  baseScene: MusicVisualScene,
  patch: MusicStoryboardSectionPatch,
  storyboard = baseScene.storyboard
): MusicVisualScene => {
  const baseImage = baseScene.backgroundImage;
  const camera = patch.backgroundImagePatch;
  const explicitImageId = camera?.assetId;
  const explicitNonImageShader = patch.shaderId && patch.shaderId !== 'image-backdrop' ? patch.shaderId : undefined;

  const resolvedImage = explicitImageId
    ? (storyboard?.imageAssets?.find((item) => item.assetId === explicitImageId) ??
      (baseImage?.assetId === explicitImageId ? baseImage : undefined))
    : baseImage;

  const wantsImage =
    !explicitNonImageShader &&
    (Boolean(explicitImageId) ||
      patch.shaderId === 'image-backdrop' ||
      baseScene.shaderId === 'image-backdrop' ||
      storyboard?.mode === 'image-cinema') &&
    Boolean(resolvedImage);

  const customSource =
    (patch.customShaderKey && storyboard?.customShaders?.[patch.customShaderKey]) ||
    (baseScene.shaderId === 'custom' ? baseScene.customFragmentShader : undefined);

  const mergedImage =
    wantsImage && resolvedImage
      ? camera
        ? { ...resolvedImage, ...camera, assetId: resolvedImage.assetId }
        : resolvedImage
      : undefined;

  const overlayOpacity = mergedImage?.overlayOpacity ?? baseImage?.overlayOpacity ?? 0;
  const overlay = wantsImage && overlayOpacity > 0 ? baseScene.customFragmentShader : undefined;
  const requestedShader: MusicVisualShaderId = wantsImage ? 'image-backdrop' : (patch.shaderId ?? baseScene.shaderId);
  const threeScene = storyboard?.custom3dScene ?? baseScene.custom3dScene;
  const threeProgram = baseScene.custom3dProgram;
  const hasThree = Boolean(threeProgram || threeScene);
  const nextShaderId =
    (requestedShader === 'custom' && !customSource) ||
    (requestedShader === 'image-backdrop' && !mergedImage) ||
    (requestedShader === 'custom-3d' && !hasThree)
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
    lyricStyle: baseScene.lyricStyle,
    intensity: patch.intensity ?? baseScene.intensity,
    speed: patch.speed ?? baseScene.speed,
    postFx: nextPostFx,
  };

  if (overlay) {
    merged.customFragmentShader = overlay;
  } else if (nextShaderId === 'custom' && customSource) {
    merged.customFragmentShader = customSource;
  } else {
    delete merged.customFragmentShader;
  }
  if (nextShaderId === 'custom-3d' && threeProgram) {
    merged.custom3dProgram = threeProgram;
    delete merged.custom3dScene;
    merged.camera3dPatch = patch.camera3dPatch ?? baseScene.camera3dPatch;
  } else if (nextShaderId === 'custom-3d' && threeScene) {
    merged.custom3dScene = threeScene;
    delete merged.custom3dProgram;
    merged.camera3dPatch = patch.camera3dPatch;
  } else {
    delete merged.custom3dScene;
    delete merged.custom3dProgram;
    delete merged.camera3dPatch;
  }
  if (nextShaderId === 'image-backdrop' && mergedImage) {
    merged.backgroundImage =
      overlay && mergedImage.overlayOpacity === undefined
        ? { ...mergedImage, overlayOpacity, overlayBlendMode: baseImage?.overlayBlendMode ?? 'screen' }
        : mergedImage;
  } else {
    delete merged.backgroundImage;
  }

  return merged;
};

/**
 * 离线能量节拍导演：在未配置本地大模型或离线状态下，根据歌曲自动切分段落一键编排富有电影起承转合的整曲 MV 分镜剧本
 */
export const buildRuleBasedStoryboard = (
  baseScene: MusicVisualScene,
  detectedSections: readonly DetectedAudioSection[]
): MusicVisualStoryboard => {
  const keepImage = baseScene.shaderId === 'image-backdrop' && Boolean(baseScene.backgroundImage);
  const keepCustom = baseScene.shaderId === 'custom' && Boolean(baseScene.customFragmentShader);
  const keepThree = baseScene.shaderId === 'custom-3d' && Boolean(baseScene.custom3dProgram || baseScene.custom3dScene);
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

  const sections: MusicStoryboardSection[] = detectedSections.map((seg) => {
    let patch: MusicStoryboardSectionPatch;
    let transitionSec: number;

    switch (seg.kind) {
      case 'intro':
        patch = {
          shaderId: baseBuiltin,
          palette: { ...baseScene.palette },
          foregroundMode: baseScene.foregroundMode,
          intensity: 0.78,
          speed: 0.78,
          postFxPreset: 'cinema',
        };
        transitionSec = 0.7;
        break;
      case 'pre-chorus':
        patch = {
          shaderId: preChorusShader,
          palette: pickPalette(),
          foregroundMode: 'sound-rail',
          intensity: 1.18,
          speed: 1.12,
          postFxPreset: 'cinema',
        };
        transitionSec = 0.65;
        break;
      case 'chorus':
        patch = {
          shaderId: chorusShader,
          palette: pickPalette(),
          foregroundMode: 'minimal-cinema',
          intensity: 1.45,
          speed: 1.28,
          postFxPreset: 'live-punch',
        };
        transitionSec = 0.6;
        break;
      case 'bridge':
        patch = {
          shaderId: bridgeShader,
          palette: pickPalette(),
          foregroundMode: 'vinyl-disc',
          intensity: 0.88,
          speed: 0.84,
          postFxPreset: 'cinema',
        };
        transitionSec = 0.85;
        break;
      case 'outro':
        patch = {
          shaderId: baseBuiltin,
          palette: { ...baseScene.palette },
          foregroundMode: baseScene.foregroundMode,
          intensity: 0.72,
          speed: 0.72,
          postFxPreset: 'cinema',
        };
        transitionSec = 0.9;
        break;
      default:
        patch = {
          shaderId: verseShader,
          palette: pickPalette(),
          foregroundMode: baseScene.foregroundMode,
          intensity: 1.02,
          speed: 0.96,
          postFxPreset: 'cinema',
        };
        transitionSec = 0.75;
        break;
    }

    if (keepImage || keepCustom || keepThree) {
      patch.shaderId = keepImage ? 'image-backdrop' : keepThree ? 'custom-3d' : 'custom';
      delete patch.palette;
    }
    if (keepThree) {
      patch.foregroundMode = baseScene.foregroundMode;
      const chorus = seg.kind === 'chorus';
      patch.camera3dPatch = {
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
      transition: 'crossfade',
      transitionSec,
      scenePatch: patch,
    };
  });

  return {
    enabled: sections.length > 0,
    summary: `已依据能量曲线与鼓点自动编排 ${sections.length} 段整曲 MV 分镜，段落间使用柔和叠化`,
    advisor: 'energy-director',
    mode: keepImage ? 'image-cinema' : keepThree ? 'song-custom-3d' : keepCustom ? 'song-custom' : 'preset-mix',
    sections,
  };
};

/**
 * 确定性时间轴定位辅助：支持单次播放（超出末段停在末段）与周期循环（按周期取模并保留循环圈次）。
 * 供实时预览、时间轴分段条高亮、拖拽 Seek 与离线导出共用同一套坐标规则。
 */
export const resolveStoryboardTiming = (
  storyboard: Pick<MusicVisualStoryboard, 'enabled' | 'loop' | 'sections'> | null | undefined,
  timeSec: number
): { activeIndex: number; localTime: number; cycleIndex: number } => {
  if (!storyboard?.enabled || storyboard.sections.length === 0) {
    return { activeIndex: -1, localTime: 0, cycleIndex: 0 };
  }
  const sections = storyboard.sections;
  const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
  const baseStart = sections[0]!.startSec;
  const cycleEnd = sections[sections.length - 1]!.endSec;
  const cycleDuration = cycleEnd - baseStart;

  let cycleIndex = 0;
  let localTime = safeTime;
  if (storyboard.loop === true && cycleDuration > 0.05 && safeTime >= baseStart) {
    const offset = safeTime - baseStart;
    cycleIndex = Math.floor(offset / cycleDuration);
    localTime = baseStart + (offset - cycleIndex * cycleDuration);
  }

  let activeIndex = 0;
  for (let i = 0; i < sections.length; i += 1) {
    if (localTime >= sections[i]!.startSec - 0.0001) {
      activeIndex = i;
    } else {
      break;
    }
  }
  return { activeIndex, localTime, cycleIndex };
};

/**
 * 确定性分镜时间轴求值器：给定任意曲目时刻 `timeSec`，零帧间状态推导当前段落场景与跨段双着色器转场参数。
 *
 * 当 `storyboard.loop === true` 时：
 * - 首圈首段直接显示，不触发入场转场；
 * - 后续周期的首段自动执行由末段到首段的平滑转场，形成无缝循环。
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
  const { activeIndex, localTime, cycleIndex } = resolveStoryboardTiming(storyboard, timeSec);
  const activeSection = sections[activeIndex]!;
  const activeScene = preparedSections?.[activeIndex] ?? applySectionPatchToScene(baseScene, activeSection.scenePatch);

  const prevIndex =
    activeIndex > 0
      ? activeIndex - 1
      : storyboard.loop === true && cycleIndex > 0 && sections.length > 1
        ? sections.length - 1
        : -1;

  if (prevIndex >= 0) {
    const elapsedInSection = localTime - activeSection.startSec;
    const sectionSpan = Math.max(0.5, activeSection.endSec - activeSection.startSec);
    const effectiveTransSec = Math.min(activeSection.transitionSec, sectionSpan * 0.45);
    if (elapsedInSection >= 0 && elapsedInSection < effectiveTransSec && effectiveTransSec > 0.05) {
      const prevSection = sections[prevIndex]!;
      const fromScene = preparedSections?.[prevIndex] ?? applySectionPatchToScene(baseScene, prevSection.scenePatch);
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
export const createStoryboardEvaluator = (scene: MusicVisualScene): ((timeSec: number) => EvaluatedStoryboardFrame) => {
  const sections = scene.storyboard?.enabled
    ? scene.storyboard.sections.map((section) => applySectionPatchToScene(scene, section.scenePatch))
    : undefined;
  return (timeSec: number) => evaluateStoryboardAtTime(scene, timeSec, sections);
};
