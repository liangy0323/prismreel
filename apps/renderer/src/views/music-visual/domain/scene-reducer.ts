import {
  DEFAULT_MUSIC_VISUAL_SCENE,
  MUSIC_VISUAL_FLAGSHIPS,
  MUSIC_VISUAL_FLAGSHIP_SHADER_IDS,
} from '@prismreel/shared';
import type { MusicVisualScene } from '@prismreel/shared';

import type { MusicStageParams } from '@/types';
import { resolveAnchorCoordinates } from '@/engine/cover/cover-composer';

/**
 * 从精调或导演切换旗舰时使用其定稿色板；重复选择当前场景保留用户已有调色。
 */
export const selectMusicShader = (
  state: MusicStageParams,
  shaderId: NonNullable<MusicStageParams['shaderId']>
): Partial<MusicStageParams> => {
  if (state.shaderId === shaderId) return {};
  const flagship = MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.find((key) => key === shaderId);
  return {
    shaderId,
    ...(flagship ? { palette: { ...MUSIC_VISUAL_FLAGSHIPS[flagship].palette } } : {}),
  };
};

/**
 * 将制作台的画面、封面、分镜与文字状态投影为统一的渲染快照。
 */
export const toVisualScene = (stage: MusicStageParams): MusicVisualScene => {
  if (!stage.shaderId) throw new Error('请先生成画面或手动选择舞台。');
  return {
    ...DEFAULT_MUSIC_VISUAL_SCENE,
    aspectRatio: stage.aspectRatio,
    shaderId: stage.shaderId,
    customFragmentShader: stage.customFragmentShader,
    custom3dScene: stage.custom3dScene,
    camera3dPatch: stage.camera3dPatch,
    backgroundImage: stage.backgroundImage,
    palette: { c3: stage.palette.c3 ?? stage.palette.c2, ...stage.palette },
    intensity: stage.intensity,
    speed: stage.speed,
    exposure: stage.exposure,
    vignette: stage.vignette,
    enableLyricGuard: stage.enableLyricGuard,
    foregroundMode: stage.enableSoundRail ? 'sound-rail' : 'minimal-cinema',
    lyricStyle: stage.lyricStyle,
    lyricOffsetSec: stage.lyricOffsetSec,
    lyricScale: stage.lyricScale,
    safeAreaPreset: stage.safeAreaPreset,
    channelWatermark: stage.channelWatermark,
    postFx: stage.postFx,
    cover: {
      enabled: stage.cover.enabled,
      source: stage.cover.source,
      dataUrl: stage.cover.dataUrl,
      style: stage.cover.style,
      placementMode: stage.cover.placementMode,
      placement: {
        ...resolveAnchorCoordinates(stage.cover.anchor, stage.aspectRatio, stage.safeAreaPreset, stage.cover.style),
        ...stage.cover.position,
        anchor: stage.cover.anchor,
        scale: stage.cover.scale,
        reason: stage.cover.reason,
      },
    },
    storyboard: stage.storyboard,
  };
};

/**
 * 手动和导演修改都以同一个制作台场景快照提交。
 */
export const reduceStage = (state: MusicStageParams, patch: Partial<MusicStageParams>): MusicStageParams => ({
  ...state,
  ...patch,
});
