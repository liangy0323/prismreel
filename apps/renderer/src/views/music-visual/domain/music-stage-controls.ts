import {
  MUSIC_FOREGROUND_LABELS,
  MUSIC_FOREGROUND_LAYERS,
  MUSIC_VISUAL_FLAGSHIPS,
  MUSIC_VISUAL_FLAGSHIP_SHADER_IDS,
  resolveEffectiveAudioDsp,
} from '@prismreel/shared';
import type { MusicForegroundLayer, MusicTransitionStyle, MusicVisualStoryboard } from '@prismreel/shared';

import type { MusicStageParams } from '@/types';

const TRANSITION_LABELS: Record<MusicTransitionStyle, string> = {
  crossfade: '淡入淡出',
  'beat-flash': '节拍闪切',
  'zoom-cut': '推拉切景',
};

const BUILTIN_LABELS: Record<string, string> = {
  ...Object.fromEntries(MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.map((id) => [id, MUSIC_VISUAL_FLAGSHIPS[id].label])),
  'cassette-deck-3d': '3D 复古磁带机',
  'prism-wave-3d': '3D 棱镜声浪',
  'moon-tide': '月汐潮声',
  'neon-stage': '霓虹舞台',
  'velvet-bokeh': '天鹅绒散景',
  'molten-obsidian': '熔融黑曜石',
  'golden-dusk': '金色暮光',
  'cosmic-nebula': '深空星云',
  'ink-landscape': '水墨山水',
  'neon-rain-street': '霓虹雨街',
};

/**
 * 将内置舞台编号转换为可读中文名。
 */
export const builtinStageLabel = (shaderId: string): string =>
  Object.hasOwn(BUILTIN_LABELS, shaderId) ? BUILTIN_LABELS[shaderId]! : shaderId;

const available = (stage: MusicStageParams, key: MusicForegroundLayer, lines?: number) => {
  switch (key) {
    case 'title':
      return Boolean(stage.trackTitle?.trim());
    case 'cover':
      return !!stage.cover.dataUrl;
    case 'lyrics':
      return lines !== 0;
    case 'spatialRail': {
      const dsp = resolveEffectiveAudioDsp(stage);
      return dsp.spatial.mode !== 'off' && (dsp.spatial.mode === 'static' || dsp.spatial.depth > 0.001);
    }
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
  audioDsp: stage.audioDsp,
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
  camera:
    stage.shaderId === 'custom-3d'
      ? stage.custom3dProgram
        ? stage.camera3dPatch
        : stage.custom3dScene?.camera
      : undefined,
});

/**
 * 如实描述图片背景的构图与叠加光效状态。
 */
export const describeImageStage = (stage: MusicStageParams): string => {
  const image = stage.shaderId === 'image-backdrop' ? stage.backgroundImage : undefined;
  if (!image) return '';
  const mode = image.fitMode === 'cover' && image.zoom >= 1 ? '铺满裁切' : '完整显示';
  const zoom = Math.round(image.zoom * 100);
  const parts = ['图片背景已设为' + mode + (zoom === 100 ? '' : '（缩放 ' + zoom + '%）')];
  if (stage.customFragmentShader && image.overlayOpacity) {
    parts.push('叠加光效强度 ' + Math.round(image.overlayOpacity * 100) + '%');
  }
  return parts.join('，') + '。';
};

const UUID_OR_HASH_RE =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{20,}|[a-z0-9_-]{24,})$/i;

/**
 * 将工程素材文件名规整为适合界面展示的简短可读名称：
 * 正常短文件名原样显示；UUID 或长哈希名优先采用可读段落标签，否则缩略为首尾片段。
 */
export const formatAssetDisplayName = (fileName?: string, fallbackLabel?: string): string => {
  const clean = fileName?.split(/[\\/]/).pop()?.trim() ?? '';
  const fallback = fallbackLabel?.trim() ?? '';
  if (!clean) return fallback || '未命名图片';
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  if (UUID_OR_HASH_RE.test(stem)) {
    if (fallback && !UUID_OR_HASH_RE.test(fallback)) return fallback;
    return stem.slice(0, 6) + '…' + stem.slice(-4) + ext;
  }
  if (clean.length > 24) {
    return stem.slice(0, 12) + '…' + stem.slice(-4) + ext;
  }
  return clean;
};

/**
 * 如实描述分镜实际绑定的素材顺序、时长、转场与循环状态，避免长 UUID 刷屏与空泛回执。
 */
export const describeStoryboardStage = (storyboard: MusicVisualStoryboard | undefined): string => {
  if (!storyboard || !storyboard.sections.length) return '已清空分镜。';
  if (!storyboard.enabled) return '已暂停分镜。';
  const assetName = (id: string, label: string) => {
    const fileName = storyboard.imageAssets?.find((item) => item.assetId === id)?.fileName;
    return formatAssetDisplayName(fileName, label || id);
  };
  const items = storyboard.sections.map((section) => {
    const imgId = section.scenePatch.backgroundImagePatch?.assetId;
    if (imgId) return assetName(imgId, section.label);
    if (section.scenePatch.shaderId && section.scenePatch.shaderId !== 'image-backdrop') {
      return builtinStageLabel(section.scenePatch.shaderId);
    }
    return section.label || '延续主舞台';
  });
  const firstStart = storyboard.sections[0]!.startSec;
  const lastEnd = storyboard.sections[storyboard.sections.length - 1]!.endSec;
  const span = Math.round((lastEnd - firstStart) * 10) / 10;
  const transLabel = TRANSITION_LABELS[storyboard.sections[0]!.transition] ?? '淡入淡出';
  const preview = items.length <= 6 ? items.join(' → ') : items.slice(0, 5).join(' → ') + ` 等 ${items.length} 段`;
  if (storyboard.loop) {
    return `已开启循环分镜（周期 ${span}s，${transLabel}）：${preview}。`;
  }
  return `已更新分镜（${storyboard.sections.length} 段，${transLabel}）：${preview}。`;
};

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
  if (after.shaderId === 'custom-3d' && before.custom3dProgram?.digest !== after.custom3dProgram?.digest) {
    fields.push('custom3dProgram');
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
 * 回执由真正落地的差异决定，分镜与前景均按实际生效状态如实报告。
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
  if (fields.includes('storyboard')) results.push(describeStoryboardStage(after.storyboard));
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
    audioDsp: '声场参数',
    lyricStyle: '歌词样式',
    lyricScale: '歌词大小',
    lyricOffsetSec: '歌词偏移',
    enableLyricGuard: '歌词保护',
    cover: '封面设置',
    postFx: '画面后期',
    camera: '三维镜头',
    custom3dScene: '三维场景',
    custom3dProgram: '程序化三维场景',
  };
  const changed = fields.map((key) => groups[key]).filter(Boolean);
  if (changed.length) results.push('已调整' + changed.join('、') + '。');
  return results;
};
