import {
  MUSIC_AUDIO_FX_PRESET_IDS,
  MUSIC_COVER_ANCHORS,
  MUSIC_COVER_SOURCES,
  MUSIC_COVER_STYLES,
  MUSIC_FOREGROUND_SWITCHES,
  MUSIC_VISUAL_SHADER_IDS,
  MUSIC_VISUAL_LYRIC_STYLES,
  MUSIC_VISUAL_SAFE_AREA_PRESETS,
  MUSIC_POST_FX_PRESET_IDS,
  normalizeAudioDsp,
  sanitizeCustom3DScene,
  validateAudioDsp,
  validateCustom3DProgram,
  validateMusicFragment,
} from '@prismreel/shared';
import type {
  AspectRatio,
  AudioTrimRange,
  DirectorActionTraceItem,
  LyricLine,
  MusicProjectMessage,
  MusicStageParams,
} from '@prismreel/shared';

const invalid = (field: string): never => {
  throw new Error('音乐工程字段无效：' + field);
};

/**
 * 限定数据标识为单段目录安全值。
 */
export const checkId = (value: string): string => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(value)) invalid('id');
  return value;
};

/**
 * 校验文本长度和 SQLite 不接受的控制字符。
 */
export const checkText = (value: string, max: number, empty = false): string => {
  if (typeof value !== 'string' || value.length > max || (!empty && !value.trim()) || value.includes('\u0000'))
    invalid('文本');
  return value;
};

/**
 * 校验工程画幅是否为支持的横屏、竖屏或方形比例。
 */
export const checkAspect = (value: AspectRatio): AspectRatio => {
  if (!['16:9', '9:16', '1:1'].includes(value)) invalid('画幅');
  return value;
};

const numberIn = (value: number, min: number, max: number): void => {
  if (!Number.isFinite(value) || value < min || value > max) invalid('数值');
};

/**
 * 对进入数据库的 JSON 统一设置深度、体积和键名边界。
 */
const checkJson = (value: unknown, limit: number): void => {
  let budget = 120000;
  const visit = (item: unknown, depth: number): void => {
    if (--budget < 0 || depth > 48) invalid('数据结构过大');
    if (item === null || typeof item === 'boolean' || typeof item === 'undefined') return;
    if (typeof item === 'number' && Number.isFinite(item)) return;
    if (typeof item === 'string') {
      if (item.length > limit) invalid('文本过大');
      return;
    }
    if (
      !item ||
      typeof item !== 'object' ||
      (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null)
    )
      invalid('非 JSON 值');
    for (const [key, child] of Object.entries(item as object)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) invalid('保留字段');
      visit(child, depth + 1);
    }
  };
  visit(value, 0);
  if (Buffer.byteLength(JSON.stringify(value)) > limit) invalid('记录过大');
};

/**
 * 旧工程和历史快照只恢复当前支持的后期参数，保留场景自身的动画设置。
 */
export const restoreStagePostFx = (stage: MusicStageParams): MusicStageParams => {
  if (!stage?.postFx) return stage;
  const { preset, bloom, grain } = stage.postFx;
  return { ...stage, postFx: { preset, bloom, grain } };
};

/**
 * 仅持久化可恢复的场景数据。运行期 Blob URL 由宿主根据资产 ID 重新解析。
 */
export const checkStage = (stage: MusicStageParams): MusicStageParams => {
  if (!stage?.cover || !stage.palette || !stage.postFx) invalid('舞台');
  const safe = {
    ...restoreStagePostFx(stage),
    cover: { ...stage.cover, dataUrl: '' },
    backgroundImage: stage.backgroundImage && { ...stage.backgroundImage, url: '' },
  };
  checkJson(safe, 2 * 1024 * 1024);
  checkAspect(safe.aspectRatio);
  const { foreground } = safe;
  if (
    foreground !== undefined &&
    (!foreground ||
      typeof foreground !== 'object' ||
      Array.isArray(foreground) ||
      Object.entries(foreground).some(
        ([key, value]) => !MUSIC_FOREGROUND_SWITCHES.some((layer) => layer === key) || typeof value !== 'boolean'
      ))
  )
    invalid('前景图层');
  if (
    safe.lastLyricStyle !== undefined &&
    !MUSIC_VISUAL_LYRIC_STYLES.some((style) => style !== 'hidden' && style === safe.lastLyricStyle)
  )
    invalid('上次歌词排版');
  if (
    (safe.shaderId !== null && !MUSIC_VISUAL_SHADER_IDS.includes(safe.shaderId)) ||
    !MUSIC_AUDIO_FX_PRESET_IDS.includes(safe.audioFxPreset) ||
    !MUSIC_VISUAL_LYRIC_STYLES.includes(safe.lyricStyle) ||
    !MUSIC_VISUAL_SAFE_AREA_PRESETS.includes(safe.safeAreaPreset) ||
    !MUSIC_POST_FX_PRESET_IDS.includes(safe.postFx.preset)
  )
    invalid('舞台预设');
  if (
    !MUSIC_COVER_ANCHORS.includes(safe.cover.anchor) ||
    !MUSIC_COVER_SOURCES.includes(safe.cover.source) ||
    !MUSIC_COVER_STYLES.includes(safe.cover.style) ||
    !['manual', 'auto-ai'].includes(safe.cover.placementMode)
  )
    invalid('封面设置');
  for (const value of [safe.enableLyricGuard, safe.enableSoundRail, safe.cover.enabled])
    if (typeof value !== 'boolean') invalid('开关');
  for (const value of [safe.trackTitle, safe.artist, safe.channelWatermark, safe.cover.title])
    checkText(value, 4096, true);
  for (const palette of [safe.palette, safe.cover.extractedPalette]) {
    if (!palette) invalid('色板');
    for (const color of [palette.bg, palette.c1, palette.c2, palette.accent, palette.c3 ?? palette.c2])
      if (typeof color !== 'string' || !/^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(color)) invalid('色板');
  }
  numberIn(safe.intensity, 0, 4);
  numberIn(safe.speed, 0, 4);
  numberIn(safe.exposure, -100, 100);
  numberIn(safe.vignette, 0, 100);
  numberIn(safe.lyricScale, 0.25, 4);
  numberIn(safe.lyricOffsetSec, -60, 60);
  numberIn(safe.playbackRate, 0.25, 4);
  numberIn(safe.cover.scale, 0.1, 4);
  for (const value of [safe.audioFxIntensity, safe.postFx.bloom, safe.postFx.grain]) numberIn(value, 0, 1);
  if (safe.audioDsp !== undefined) {
    const audioIssues = validateAudioDsp(safe.audioDsp);
    if (audioIssues.length > 0) invalid('开放声场：' + audioIssues[0]!.field);
    safe.audioDsp = normalizeAudioDsp(safe.audioDsp);
  }
  if (safe.custom3dProgram !== undefined) {
    const programResult = validateCustom3DProgram(safe.custom3dProgram);
    if (!programResult.program || programResult.diagnostics.length) {
      invalid('程序化 3D 舞台：' + (programResult.diagnostics[0] ?? '格式无效'));
    }
    safe.custom3dProgram = programResult.program!;
  }
  if (safe.shaderId === 'custom-3d') {
    if (safe.custom3dProgram && safe.custom3dScene) {
      invalid('3D 舞台载荷互斥：custom3dProgram 与 custom3dScene 不可同时生效');
    }
    if (!safe.custom3dProgram && !safe.custom3dScene) {
      invalid('3D 舞台');
    }
  }
  if (safe.custom3dScene) {
    const result = sanitizeCustom3DScene(safe.custom3dScene);
    if (!result.scene || result.diagnostics.length) invalid('3D 舞台');
    safe.custom3dScene = result.scene!;
  }
  if (safe.customFragmentShader || safe.shaderId === 'custom') {
    if (!safe.customFragmentShader || validateMusicFragment(safe.customFragmentShader)) invalid('GLSL');
  }
  if (safe.backgroundImage) {
    checkId(safe.backgroundImage.assetId);
    numberIn(safe.backgroundImage.width, 1, 2560);
    numberIn(safe.backgroundImage.height, 1, 2560);
    if (!['contain', 'cover'].includes(safe.backgroundImage.fitMode)) invalid('背景填充');
    for (const value of [
      safe.backgroundImage.focalX,
      safe.backgroundImage.focalY,
      safe.backgroundImage.dim,
      safe.backgroundImage.blur,
      safe.backgroundImage.drift,
      safe.backgroundImage.beatZoom,
      safe.backgroundImage.panParallax,
    ])
      numberIn(value, 0, 1);
    numberIn(safe.backgroundImage.zoom, 0.25, 3);
    if (
      safe.backgroundImage.overlayBlendMode !== undefined &&
      !['normal', 'screen'].includes(safe.backgroundImage.overlayBlendMode)
    )
      invalid('光效混合模式');
    if (safe.backgroundImage.overlayOpacity !== undefined) numberIn(safe.backgroundImage.overlayOpacity, 0, 0.45);
  }
  if (safe.cover.assetId) checkId(safe.cover.assetId);
  if (
    safe.storyboard &&
    (!Array.isArray(safe.storyboard.sections) ||
      safe.storyboard.sections.length > 256 ||
      typeof safe.storyboard.enabled !== 'boolean')
  )
    invalid('分镜');
  return safe;
};

/**
 * 校验裁剪与淡入淡出区间。
 */
export const checkTrim = (value: AudioTrimRange): AudioTrimRange => {
  if (!value) invalid('裁剪');
  for (const n of [value.startSec, value.endSec, value.fadeInSec, value.fadeOutSec]) numberIn(n, 0, 86400);
  if (value.endSec < value.startSec) invalid('裁剪');
  return value;
};

/**
 * 校验同步歌词记录。
 */
export const checkLyrics = (rows: LyricLine[]): LyricLine[] => {
  if (!Array.isArray(rows) || rows.length > 50000) invalid('歌词');
  checkJson(rows, 4 * 1024 * 1024);
  for (const row of rows) {
    numberIn(row.timeSec, 0, 86400);
    checkText(row.text, 16384, true);
    if (row.translation !== undefined) checkText(row.translation, 16384, true);
  }
  return rows;
};

/**
 * 校验导演动作轨迹，保留有效的宿主诊断。
 */
export const checkTrace = (rows: readonly DirectorActionTraceItem[]): readonly DirectorActionTraceItem[] => {
  if (!Array.isArray(rows) || rows.length > 2048) invalid('轨迹');
  checkJson(rows, 512 * 1024);
  for (const row of rows) {
    if (!['applied', 'rejected', 'skipped', 'failed'].includes(row.status)) invalid('轨迹状态');
    checkText(row.tool, 128);
    checkText(row.label, 2048);
  }
  return rows;
};

/**
 * 持久化导演版本时使用与当前场景一致的校验。
 */
export const checkMessage = (message: MusicProjectMessage): MusicProjectMessage => {
  checkId(message.id);
  if (!['user', 'director'].includes(message.role)) invalid('对话角色');
  checkText(message.content, 1024 * 1024, true);
  if (message.imageInputs !== undefined) {
    const images = message.imageInputs;
    if (message.role !== 'user' || !Array.isArray(images) || images.length > 6) invalid('对话图片');
    for (const image of images) {
      if (!image || !['auto', 'background', 'reference'].includes(image.role)) invalid('对话图片用途');
      checkId(image.assetId);
      if (Object.keys(image).some((key) => key !== 'assetId' && key !== 'role')) invalid('对话图片字段');
    }
    if (images.filter(({ role }) => role === 'background').length > 1) invalid('对话背景');
  }
  if (message.backdropBaseline !== undefined) {
    const base = message.backdropBaseline;
    if (
      message.role !== 'user' ||
      !base ||
      Object.keys(base).some((key) => key !== 'assetId' && key !== 'zoom' && key !== 'fitMode')
    )
      invalid('底图缩放起点');
    if (base.fitMode !== undefined && !['contain', 'cover'].includes(base.fitMode)) invalid('底图适配方式');
    checkId(base.assetId);
    numberIn(base.zoom, 0.25, 3);
  }
  if (message.designNote !== undefined) checkText(message.designNote, 4096, true);
  if (message.reasoning !== undefined) checkText(message.reasoning, 1024 * 1024, true);
  if (message.actionTrace) checkTrace(message.actionTrace);
  const result = { ...message, snapshot: message.snapshot && checkStage(message.snapshot) };
  checkJson(result, 4 * 1024 * 1024);
  return result;
};
