import { MUSIC_FOREGROUND_LABELS, MUSIC_FOREGROUND_LAYERS } from '@prismreel/shared';
import type { MusicForegroundLayer } from '@prismreel/shared';
import type { MusicStageParams } from '@/types';

const available = (stage: MusicStageParams, key: MusicForegroundLayer, lines?: number) => {
  switch (key) {
    case 'title':
      return Boolean(stage.trackTitle?.trim());
    case 'cover':
      return !!stage.cover.dataUrl;
    case 'lyrics':
      return lines !== 0;
    case 'spatialRail':
      return stage.audioFxPreset === '8d-orbit';
    case 'watermark':
      return !!stage.channelWatermark?.trim();
    case 'spectrum':
    case 'progress':
      return true;
  }
};

const layerEnabled = (stage: MusicStageParams, key: MusicForegroundLayer): boolean => {
  if (key === 'lyrics') return stage.lyricStyle !== 'hidden';
  if (key === 'cover') return stage.cover.enabled;
  if (key === 'spectrum') return stage.enableSoundRail;
  return stage.foreground?.[key] !== false;
};

/**
 * 同时投影显示开关与实际内容。没有歌词、未载入封面和主动隐藏是不同状态。
 */
export const describeForeground = (stage: MusicStageParams, lines?: number): Record<string, unknown> =>
  Object.fromEntries(
    MUSIC_FOREGROUND_LAYERS.map((key) => {
      const enabled = layerEnabled(stage, key);
      const present = available(stage, key, lines);
      return [
        key,
        {
          label: MUSIC_FOREGROUND_LABELS[key],
          enabled,
          available: present,
          controllable: present || (key !== 'cover' && key !== 'lyrics'),
          visible: !!stage.shaderId && enabled && present,
        },
      ];
    })
  );

/**
 * 只接受逐层布尔开关，不从模型接收整份舞台。已隐藏或尚无内容的图层不生成空版本。
 */
export const changeForeground = (
  stage: MusicStageParams,
  args: Record<string, unknown>,
  lines?: number
): Partial<MusicStageParams> => {
  const keys = Object.keys(args);
  if (
    !keys.length ||
    keys.some((key) => !Object.hasOwn(MUSIC_FOREGROUND_LABELS, key) || typeof args[key] !== 'boolean')
  )
    throw new Error('请只为要更改的前景图层提供布尔值。可用图层为 ' + MUSIC_FOREGROUND_LAYERS.join('、') + '。');
  const patch: Partial<MusicStageParams> = {};
  for (const key of MUSIC_FOREGROUND_LAYERS) {
    if (!Object.hasOwn(args, key)) continue;
    const show = args[key] === true;
    if (!available(stage, key, lines) && (show || key === 'cover' || key === 'lyrics')) {
      if (!show) continue;
      throw new Error(MUSIC_FOREGROUND_LABELS[key] + '尚未载入或未启用，请先检查对应素材和显示设置。');
    }
    if (layerEnabled(stage, key) === show) continue;
    if (key === 'spectrum') patch.enableSoundRail = show;
    else if (key === 'cover') patch.cover = { ...stage.cover, enabled: show };
    else if (key === 'lyrics') {
      if (stage.lyricStyle !== 'hidden') patch.lastLyricStyle = stage.lyricStyle;
      patch.lyricStyle = show ? (stage.lastLyricStyle ?? 'focus-depth') : 'hidden';
    } else patch.foreground = { ...(patch.foreground ?? stage.foreground), [key]: show };
  }
  return patch;
};

/**
 * 舞台只传可编辑参数，排除封面地址、位图和整段歌词。工具观察与提交差异共用相同字段。
 */
export const stageControls = (stage: MusicStageParams): Record<string, unknown> => ({
  aspectRatio: stage.aspectRatio,
  intensity: stage.intensity,
  speed: stage.speed,
  exposure: stage.exposure,
  vignette: stage.vignette,
  safeAreaPreset: stage.safeAreaPreset,
  audioFxPreset: stage.audioFxPreset,
  audioFxIntensity: stage.audioFxIntensity,
  playbackRate: stage.playbackRate,
  lyricStyle: stage.lyricStyle,
  lyricScale: stage.lyricScale,
  lyricOffsetSec: stage.lyricOffsetSec,
  enableLyricGuard: stage.enableLyricGuard,
  cover: {
    scale: stage.cover.scale,
    anchor: stage.cover.anchor,
    position: stage.cover.position,
    placementMode: stage.cover.placementMode,
    style: stage.cover.style,
  },
  postFx: stage.postFx,
  camera: stage.shaderId === 'custom-3d' ? stage.custom3dScene?.camera : undefined,
});

/**
 * 在两个不可变舞台之间比较可编辑对象，不让图片 URL、缓存或整段歌词进入模型观察。
 */
export const changedStageFields = (before: MusicStageParams, after: MusicStageParams): string[] => {
  const fields: string[] = [];
  for (const key of MUSIC_FOREGROUND_LAYERS) {
    if (layerEnabled(before, key) !== layerEnabled(after, key)) fields.push('foreground.' + key);
  }
  const from = stageControls(before);
  const to = stageControls(after);
  for (const key of Object.keys(from))
    if (
      !(key === 'lyricStyle' && fields.includes('foreground.lyrics')) &&
      from[key] !== to[key] &&
      JSON.stringify(from[key]) !== JSON.stringify(to[key])
    )
      fields.push(key);
  if (before.palette !== after.palette && JSON.stringify(before.palette) !== JSON.stringify(after.palette))
    fields.push('palette');
  if (before.shaderId !== after.shaderId) fields.push('shaderId');
  if (before.storyboard !== after.storyboard && JSON.stringify(before.storyboard) !== JSON.stringify(after.storyboard))
    fields.push('storyboard');
  if (after.shaderId === 'custom-3d' && before.custom3dScene !== after.custom3dScene) {
    const { camera: _beforeCamera, ...oldScene } = before.custom3dScene ?? {};
    const { camera: _nextCamera, ...nextScene } = after.custom3dScene ?? {};
    if (JSON.stringify(oldScene) !== JSON.stringify(nextScene)) fields.push('custom3dScene');
  }
  if (before.customFragmentShader !== after.customFragmentShader) fields.push('customFragmentShader');
  const a = before.shaderId === 'image-backdrop' ? before.backgroundImage : undefined;
  const b = after.shaderId === 'image-backdrop' ? after.backgroundImage : undefined;
  if (a?.assetId !== b?.assetId) fields.push('backgroundImage.assetId');
  if (a && b) {
    for (const key of [
      'zoom',
      'fitMode',
      'focalX',
      'focalY',
      'dim',
      'blur',
      'drift',
      'beatZoom',
      'panParallax',
      'overlayOpacity',
      'overlayBlendMode',
    ] as const)
      if (a[key] !== b[key]) fields.push('backgroundImage.' + key);
  }
  return fields;
};

/**
 * 回执由真正落地的差异决定，隐藏与恢复可以在同一轮分别针对不同对象。
 */
export const describeControlChanges = (fields: string[], after: MusicStageParams): string[] => {
  const results: string[] = [];
  for (const enabled of [false, true]) {
    const layers = MUSIC_FOREGROUND_LAYERS.filter(
      (key) => fields.includes('foreground.' + key) && layerEnabled(after, key) === enabled
    );
    if (layers.length)
      results.push(
        (enabled ? '已显示' : '已隐藏') + layers.map((key) => MUSIC_FOREGROUND_LABELS[key]).join('、') + '。'
      );
  }
  if (fields.includes('aspectRatio')) results.push('画幅已调整为 ' + after.aspectRatio + '。');
  const groups: Record<string, string> = {
    palette: '色板',
    intensity: '律动强度',
    speed: '动画速度',
    exposure: '曝光',
    vignette: '暗角',
    safeAreaPreset: '安全区',
    audioFxPreset: '声场',
    audioFxIntensity: '声场强度',
    playbackRate: '播放速度',
    lyricStyle: '歌词样式',
    lyricScale: '歌词大小',
    lyricOffsetSec: '歌词偏移',
    enableLyricGuard: '歌词保护',
    cover: '封面设置',
    postFx: '画面后期',
    camera: '三维镜头',
    storyboard: '分镜',
    custom3dScene: '三维场景',
  };
  const changed = fields.map((key) => groups[key]).filter(Boolean);
  if (changed.length) results.push('已调整' + changed.join('、') + '。');
  return results;
};
