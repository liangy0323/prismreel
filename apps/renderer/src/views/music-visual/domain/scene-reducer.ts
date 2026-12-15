import {
  DEFAULT_MUSIC_VISUAL_SCENE,
  MUSIC_AUDIO_FX_PRESETS,
  MUSIC_VISUAL_FLAGSHIPS,
  MUSIC_VISUAL_FLAGSHIP_SHADER_IDS,
  applyAudioDspPatch,
  resolveEffectiveAudioDsp,
} from '@prismreel/shared';
import type { AudioDspMutationInput, AudioDspSpec, MusicVisualScene } from '@prismreel/shared';

import type { MusicStageParams } from '@/types';
import { createPostFxForPreset } from '@/engine/webgl/post-fx';
import { resolveAnchorCoordinates } from '@/engine/cover/cover-composer';

/**
 * 预设切换统一继承该档默认值，单独微调保留其余参数。
 */
export const changePostFx = (
  state: MusicStageParams,
  patch: Partial<MusicStageParams['postFx']>
): Pick<MusicStageParams, 'postFx'> => {
  const base =
    patch.preset && patch.preset !== state.postFx.preset ? createPostFxForPreset(patch.preset) : state.postFx;
  return { postFx: { ...base, ...patch } };
};

/**
 * 将展开后的 `AudioDspSpec` 投影回兼容展示字段，保证手调面板、历史列表与导演共享唯一真相源。
 */
export const projectAudioDspToStageFields = (
  spec: AudioDspSpec
): Pick<MusicStageParams, 'audioFxPreset' | 'audioFxIntensity' | 'playbackRate' | 'audioDsp'> => ({
  audioFxPreset: spec.recipe === 'custom' ? 'off' : spec.recipe,
  audioFxIntensity: spec.intensity,
  playbackRate: spec.time.playbackRate,
  audioDsp: spec,
});

/**
 * 切换声场或局部修改开放 DSP 机架。同时更新 `audioDsp` 与兼容摘要字段；
 * 在已自定义声场上仅调整配方强度时，保留用户/导演追加的独立频段、调制与环境声。
 */
export const changeAudioFx = (
  state: MusicStageParams,
  patch: Partial<Pick<MusicStageParams, 'audioFxPreset' | 'audioFxIntensity' | 'playbackRate' | 'audioDsp'>> & {
    mutation?: AudioDspMutationInput;
  }
): Pick<MusicStageParams, 'audioFxPreset' | 'audioFxIntensity' | 'playbackRate' | 'audioDsp'> => {
  if (patch.audioDsp) {
    return projectAudioDspToStageFields(patch.audioDsp);
  }
  const currentDsp = resolveEffectiveAudioDsp(state);
  if (patch.mutation) {
    const nextDsp = applyAudioDspPatch(currentDsp, patch.mutation);
    return projectAudioDspToStageFields(nextDsp);
  }
  const presetChanged =
    patch.audioFxPreset !== undefined &&
    (patch.audioFxPreset !== state.audioFxPreset || currentDsp.recipe === 'custom');
  const defaults = presetChanged ? MUSIC_AUDIO_FX_PRESETS.find((item) => item.id === patch.audioFxPreset) : undefined;
  const nextDsp = applyAudioDspPatch(currentDsp, {
    ...(presetChanged ? { preset: patch.audioFxPreset } : {}),
    ...(patch.audioFxIntensity !== undefined
      ? { intensity: patch.audioFxIntensity }
      : defaults
        ? { intensity: defaults.defaultIntensity }
        : {}),
    ...(patch.playbackRate !== undefined
      ? { playbackRate: patch.playbackRate }
      : defaults
        ? { playbackRate: defaults.defaultPlaybackRate }
        : {}),
  });
  return projectAudioDspToStageFields(nextDsp);
};

/**
 * 手动指定锚点后清除自动定位残留的绝对坐标。
 */
export const changeCover = (
  state: MusicStageParams,
  patch: Partial<MusicStageParams['cover']>
): Pick<MusicStageParams, 'cover'> => {
  const cover = { ...state.cover, ...patch };
  if (patch.anchor !== undefined || patch.placementMode === 'manual') {
    cover.position = undefined;
    cover.placementMode = 'manual';
    cover.reason = '已按指定锚点落位，可点击「AI 重选位置」恢复自动避让';
  }
  return { cover };
};

/**
 * 从手动调整或导演切换旗舰时使用其定稿色板；重复选择当前场景保留用户已有调色。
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
    custom3dProgram: stage.custom3dProgram,
    camera3dPatch: stage.camera3dPatch,
    backgroundImage: stage.backgroundImage,
    palette: { c3: stage.palette.c3 ?? stage.palette.c2, ...stage.palette },
    intensity: stage.intensity,
    speed: stage.speed,
    exposure: stage.exposure,
    vignette: stage.vignette,
    enableLyricGuard: stage.enableLyricGuard,
    foregroundMode: stage.enableSoundRail ? 'sound-rail' : 'minimal-cinema',
    foreground: stage.foreground,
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
export const reduceStage = (state: MusicStageParams, patch: Partial<MusicStageParams>): MusicStageParams => {
  const next = { ...state, ...patch };
  const board = next.storyboard;
  if (!board?.enabled) return next;
  const replaced =
    next.shaderId !== state.shaderId ||
    (next.shaderId === 'image-backdrop' && next.backgroundImage?.assetId !== state.backgroundImage?.assetId) ||
    (next.shaderId === 'custom' && next.customFragmentShader !== state.customFragmentShader) ||
    (next.shaderId === 'custom-3d' &&
      (next.custom3dScene?.nodes !== state.custom3dScene?.nodes ||
        next.custom3dProgram?.digest !== state.custom3dProgram?.digest));
  // 只有保留旧分镜且显式替换了主舞台时才暂停旧分镜；本轮同时新建或更新的分镜绝不误杀。
  if (
    board === state.storyboard &&
    replaced &&
    (board.custom3dScene ||
      board.sections.some(
        ({ scenePatch: p }) =>
          (p.shaderId && p.shaderId !== next.shaderId) || p.customShaderKey || p.backgroundImagePatch?.assetId
      ))
  ) {
    next.storyboard = { ...board, enabled: false };
    return next;
  }
  // 全局后期和前景调整不能再被逐段预设覆盖，保留分镜时长和其余独立参数。
  if (board === state.storyboard) {
    const post = JSON.stringify(state.postFx) !== JSON.stringify(next.postFx);
    const rail = state.enableSoundRail !== next.enableSoundRail;
    const speed = state.speed !== next.speed;
    const intensity = state.intensity !== next.intensity;
    if (post || rail || speed || intensity) {
      const sections = board.sections.map((section) => {
        const scenePatch = { ...section.scenePatch };
        if (post) delete scenePatch.postFxPreset;
        if (rail) delete scenePatch.foregroundMode;
        if (speed) delete scenePatch.speed;
        if (intensity) delete scenePatch.intensity;
        return { ...section, scenePatch };
      });
      next.storyboard = { ...board, sections };
    }
  }
  return next;
};
