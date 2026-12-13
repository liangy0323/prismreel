import {
  DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  DEFAULT_MUSIC_STORYBOARD,
  MUSIC_AUDIO_FX_PRESET_IDS,
  MUSIC_COVER_ANCHORS,
  MUSIC_COVER_STYLES,
  MUSIC_DIRECTOR_SHADER_IDS,
  MUSIC_POST_FX_PRESET_IDS,
  MUSIC_SECTION_KINDS,
  MUSIC_TRANSITION_STYLES,
  MUSIC_VISUAL_LYRIC_STYLES,
  MUSIC_VISUAL_SAFE_AREA_PRESETS,
  sanitizeCustom3DCameraPatch,
  sanitizeCustom3DScene,
  validateMusicFragment,
} from '@prismreel/shared';
import type {
  DirectorActionTraceItem,
  DirectorSessionCall,
  DirectorToolResult,
  MusicBackgroundImagePatch,
  MusicStoryboardSection,
  MusicTransitionStyle,
  MusicVisualBackgroundImage,
  ThemePalette,
} from '@prismreel/shared';

import type { MusicStageParams, MusicToolExecutor, MusicToolSetup, StageCompile } from '@/types';

import { changedStageFields as changes, changeForeground, describeControlChanges } from './music-stage-controls';
import {
  createMusicToolContext,
  describeStoryboardSummary,
  describeToolStage,
  formatLyricsForDirector,
  readReferencePalette,
} from './music-tool-context';
import { changeAudioFx, changeCover, changePostFx, reduceStage, selectMusicShader } from './scene-reducer';

const TOOL_LABELS: Record<string, string> = {
  inspect_stage: '查看舞台与素材',
  set_builtin_stage: '切换内置舞台',
  set_backdrop_image: '设置图片背景与构图',
  set_overlay_fx: '调整叠加光效',
  set_custom_2d_shader: '创作 2D 着色器舞台',
  set_custom_3d_scene: '构建三维舞台',
  patch_3d_camera: '调整三维镜头',
  set_storyboard: '编排时间轴分镜',
  set_foreground_visibility: '调整前景显示',
  set_aspect_ratio: '设置画幅',
  set_palette: '配置氛围色板',
  set_stage_params: '调整舞台参数',
  set_post_fx: '配置画面后期',
  set_audio_fx: '配置空间声场',
  set_lyrics_style: '设置歌词排版',
  set_cover_overlay: '调整智能封面',
};

const isPlain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isNum = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const isOneOf = <T extends string>(value: unknown, values: readonly T[]): value is T =>
  typeof value === 'string' && (values as readonly string[]).includes(value);
const isHex = (value: unknown): value is string =>
  typeof value === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value);

const requireAllowedKeys = (args: Record<string, unknown>, allowed: readonly string[]): void => {
  const unknown = Object.keys(args).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw new Error('包含未声明的参数：' + unknown.join('、') + '。允许字段为 ' + allowed.join('、') + '。');
  }
};

const readPalettePatch = (raw: unknown): Partial<ThemePalette> => {
  if (!isPlain(raw) || !Object.keys(raw).length) throw new Error('色板参数必须是非空对象。');
  requireAllowedKeys(raw, ['bg', 'c1', 'c2', 'c3', 'accent']);
  const patch: Partial<ThemePalette> = {};
  for (const key of ['bg', 'c1', 'c2', 'c3', 'accent'] as const) {
    if (raw[key] === undefined) continue;
    if (!isHex(raw[key])) throw new Error('颜色字段 ' + key + ' 必须为 HEX 格式（如 #38bdf8）。');
    patch[key] = raw[key];
  }
  return patch;
};

const FRAMING_KEYS = [
  'fitMode',
  'zoom',
  'focalX',
  'focalY',
  'dim',
  'blur',
  'drift',
  'beatZoom',
  'panParallax',
] as const;

const readFramingPatch = (raw: Record<string, unknown>, allowOverlayOpacity = false): MusicBackgroundImagePatch => {
  const patch: MusicBackgroundImagePatch = {};
  if (raw.fitMode !== undefined) {
    if (!isOneOf(raw.fitMode, ['contain', 'cover'])) throw new Error('fitMode 只能是 contain 或 cover。');
    patch.fitMode = raw.fitMode;
  }
  if (raw.zoom !== undefined) {
    if (!isNum(raw.zoom, 0.25, 3)) throw new Error('zoom 应在 0.25 到 3 之间。');
    patch.zoom = raw.zoom;
  }
  for (const key of ['focalX', 'focalY', 'blur', 'drift', 'beatZoom', 'panParallax'] as const) {
    if (raw[key] === undefined) continue;
    if (!isNum(raw[key], 0, 1)) throw new Error(key + ' 应在 0 到 1 之间。');
    patch[key] = raw[key];
  }
  if (raw.dim !== undefined) {
    if (!isNum(raw.dim, 0, 0.85)) throw new Error('dim 应在 0 到 0.85 之间。');
    patch.dim = raw.dim;
  }
  if (allowOverlayOpacity && raw.overlayOpacity !== undefined) {
    if (!isNum(raw.overlayOpacity, 0, 0.45)) throw new Error('overlayOpacity 应在 0 到 0.45 之间。');
    patch.overlayOpacity = raw.overlayOpacity;
  }
  return patch;
};

const checkedShader = (raw: unknown, compile: StageCompile, stage: MusicStageParams): string => {
  if (typeof raw !== 'string') throw new Error('需要完整的片段着色器源码。');
  const source = raw.trim();
  const invalid = validateMusicFragment(source);
  if (invalid) throw new Error(invalid);
  const previous =
    stage.shaderId === 'custom' || stage.shaderId === 'image-backdrop' ? stage.customFragmentShader : undefined;
  const result = compile.shader(source, previous, stage);
  if (!result.ok) throw new Error(result.error?.slice(0, 800) || '着色器未通过试绘。');
  return source;
};

const currentBackdrop = (stage: MusicStageParams) =>
  stage.shaderId === 'image-backdrop' ? stage.backgroundImage : undefined;

const hasImageTarget = (stage: MusicStageParams): boolean =>
  Boolean(
    currentBackdrop(stage) ||
    (stage.storyboard?.enabled &&
      stage.storyboard.sections.some((section) => Boolean(section.scenePatch.backgroundImagePatch?.assetId)))
  );

/**
 * 单轨原生原子工具执行器（Agent v2）：
 * - 工具与制作台图层和 4 大控制面板 1:1 正交对齐；
 * - 零防贼式死约束（无原话背诵、无 replaceCurrentImage 互卡锁、无强制先查拦截）；
 * - 严守 4 条客观硬底线：受控 assetId 归属、手选 reference 参考图保护、参数范围校验、GLSL/3D 编译试绘校验。
 */
export const createMusicToolExecutor = (setup: MusicToolSetup): MusicToolExecutor => {
  const { base, images, compile, signal, resolveImage } = setup;
  const initialContext = createMusicToolContext(setup);
  const lyrics = setup.context.lyrics;
  const lines =
    lyrics && typeof lyrics === 'object' && 'lineCount' in lyrics && typeof lyrics.lineCount === 'number'
      ? lyrics.lineCount
      : undefined;

  const trace: DirectorActionTraceItem[] = [];
  const seenCallIds = new Set<string>();
  const initialImage = currentBackdrop(base);
  const isReferenceImage = (id: unknown): boolean =>
    typeof id === 'string' && images.some((item) => item.assetId === id && item.role === 'reference');

  const requireProjectAssetId = (id: unknown): string => {
    if (typeof id !== 'string' || !setup.context.imageAssets?.some((item) => item.assetId === id)) {
      throw new Error('图片编号不在当前工程图库中，请核对 turnImages 或 projectImages 中的 assetId。');
    }
    return id;
  };

  const resolveProjectImage = async (assetId: string): Promise<NonNullable<MusicStageParams['backgroundImage']>> => {
    const id = requireProjectAssetId(assetId);
    if (isReferenceImage(id)) {
      throw new Error(
        '该图片已被用户标为仅供参考（role="reference"），仅可用于 inspect_stage 取色，不可设为背景或分镜图。'
      );
    }
    const resolved = await compile.imageAsset?.(id).catch(() => null);
    signal.throwIfAborted();
    if (!resolved || resolved.assetId !== id) {
      throw new Error('无法读取工程图片素材 ' + id + '。');
    }
    return resolved;
  };

  let draft: MusicStageParams = base;

  const inspect = async (
    args: Record<string, unknown>
  ): Promise<{ data: Record<string, unknown>; label: string; detail: string; summary: string }> => {
    requireAllowedKeys(args, ['parts', 'assetId']);
    const { parts = [], assetId } = args;
    const allowedParts = [
      'assets',
      'lyrics',
      'shader',
      'overlayShader',
      'scene3d',
      'storyboard',
      'foreground',
      'controls',
    ];
    if (!Array.isArray(parts) || !parts.every((part) => typeof part === 'string' && allowedParts.includes(part))) {
      throw new Error('parts 仅支持：' + allowedParts.join('、') + '。');
    }
    const data: Record<string, unknown> = {
      stage: describeToolStage(draft, lines),
      aspectRatio: draft.aspectRatio,
    };
    const detailItems: string[] = [];
    if (parts.includes('lyrics')) {
      const formatted = formatLyricsForDirector(setup.context.lyrics);
      data.lyrics = {
        trackTitle: draft.trackTitle || undefined,
        artist: draft.artist || undefined,
        ...formatted,
      };
      detailItems.push(formatted.lineCount > 0 ? `已读取 ${formatted.returnedCount} 行同步歌词` : '当前无同步歌词');
    }
    if (parts.includes('shader')) {
      data.fragmentShader = draft.shaderId === 'custom' ? (draft.customFragmentShader ?? null) : null;
      detailItems.push('2D 着色器源码');
    }
    if (parts.includes('overlayShader')) {
      data.overlayShader = hasImageTarget(draft) ? (draft.customFragmentShader ?? null) : null;
      detailItems.push('叠加光效源码');
    }
    if (parts.includes('scene3d')) {
      data.scene3d = draft.shaderId === 'custom-3d' ? (draft.custom3dScene ?? null) : null;
      detailItems.push('三维场景结构');
    }
    if (parts.includes('storyboard')) {
      data.storyboard = describeStoryboardSummary(draft.storyboard);
      detailItems.push('时间轴分镜');
    }
    if (parts.includes('assets')) {
      data.projectImages = initialContext.projectImages;
      detailItems.push('工程图库');
    }
    if (assetId !== undefined) {
      const id = requireProjectAssetId(assetId);
      if (!resolveImage) throw new Error('当前无法读取图片色板。');
      const palette = await readReferencePalette(resolveImage, id, signal);
      if (!palette) throw new Error('未能从该素材提取有效颜色。');
      data.reference = { assetId: id, palette };
      detailItems.push('参考图片色板');
    }
    const onlyLyrics = parts.length === 1 && parts[0] === 'lyrics' && assetId === undefined;
    const label = onlyLyrics ? '查看同步歌词' : TOOL_LABELS.inspect_stage!;
    const detail = detailItems.length ? detailItems.join('、') : '只读查询';
    const summary = onlyLyrics ? detail + '。' : '已读取舞台与素材实况。';
    return { data, label, detail, summary };
  };

  const applyBackdropImage = async (args: Record<string, unknown>): Promise<MusicStageParams> => {
    requireAllowedKeys(args, ['assetId', ...FRAMING_KEYS, 'scaleBy']);
    if (!Object.keys(args).length) throw new Error('请提供 assetId 或要调整的构图参数。');
    if (args.zoom !== undefined && args.scaleBy !== undefined) {
      throw new Error('zoom 与 scaleBy 互斥，请只传其中一个。');
    }
    if (args.scaleBy !== undefined && !isNum(args.scaleBy, 0.1, 4)) {
      throw new Error('scaleBy 应在 0.1 到 4 之间。');
    }

    const current = currentBackdrop(draft);
    const framePatch = readFramingPatch(args, false);
    let target: NonNullable<MusicStageParams['backgroundImage']>;
    let isNewAsset: boolean;

    if (args.assetId !== undefined) {
      const resolved = await resolveProjectImage(requireProjectAssetId(args.assetId));
      isNewAsset = !initialImage || resolved.assetId !== initialImage.assetId;
      target = {
        ...resolved,
        ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
        ...(current?.assetId === resolved.assetId
          ? {
              fitMode: current.fitMode,
              zoom: current.zoom,
              focalX: current.focalX,
              focalY: current.focalY,
              dim: current.dim,
              blur: current.blur,
              drift: current.drift,
              beatZoom: current.beatZoom,
              panParallax: current.panParallax,
            }
          : {}),
        ...(current?.overlayOpacity !== undefined ? { overlayOpacity: current.overlayOpacity } : {}),
        ...(current?.overlayBlendMode ? { overlayBlendMode: current.overlayBlendMode } : {}),
      };
    } else {
      if (!current) throw new Error('当前舞台不是图片底图，请传入 assetId 指定工程图片。');
      if (isReferenceImage(current.assetId)) {
        throw new Error('当前底图为参考图，请先指定允许作为背景的图片。');
      }
      target = { ...current };
      isNewAsset = !initialImage || current.assetId !== initialImage.assetId;
    }

    const baselineZoom = isNewAsset ? 1 : initialImage!.zoom;
    const nextZoom =
      args.scaleBy !== undefined
        ? Math.round(baselineZoom * (args.scaleBy as number) * 1000) / 1000
        : (framePatch.zoom ?? (framePatch.fitMode && framePatch.fitMode !== target.fitMode ? 1 : target.zoom));
    if (nextZoom < 0.25 || nextZoom > 3) throw new Error('计算后的图片缩放超出 25% 至 300% 允许范围。');

    const finalImage: NonNullable<MusicStageParams['backgroundImage']> = {
      ...target,
      ...framePatch,
      zoom: nextZoom,
    };
    if (finalImage.zoom < 1) finalImage.fitMode = 'contain';

    return reduceStage(draft, {
      shaderId: 'image-backdrop',
      custom3dScene: undefined,
      camera3dPatch: undefined,
      backgroundImage: finalImage,
      customFragmentShader: current ? draft.customFragmentShader : undefined,
    });
  };

  const applyOverlayFx = (args: Record<string, unknown>): MusicStageParams => {
    requireAllowedKeys(args, ['enabled', 'fragmentShader', 'overlayOpacity']);
    if (!Object.keys(args).length) throw new Error('请指定光效开关、强度或着色器源码。');
    if (!hasImageTarget(draft)) {
      throw new Error('请先用 set_backdrop_image 或 set_storyboard 绑定图片，再叠加音乐光效。');
    }
    const { enabled, overlayOpacity, fragmentShader } = args;
    if (enabled !== undefined && typeof enabled !== 'boolean') throw new Error('enabled 必须是布尔值。');
    if (overlayOpacity !== undefined && !isNum(overlayOpacity, 0, 0.45)) {
      throw new Error('overlayOpacity 应在 0 到 0.45 之间。');
    }
    const off = enabled === false || overlayOpacity === 0;
    if (off && (fragmentShader !== undefined || enabled === true || !!overlayOpacity)) {
      throw new Error('不能同时关闭并新增或开启光效。');
    }
    const source =
      fragmentShader !== undefined ? checkedShader(fragmentShader, compile, draft) : draft.customFragmentShader;
    if (!off && !source) throw new Error('尚未创建叠加光效，请提供 fragmentShader 源码。');

    const current = currentBackdrop(draft);
    const prevOpacity = current?.overlayOpacity ?? 0;
    if (off && !prevOpacity && !draft.storyboard?.imageAssets?.some((item) => item.overlayOpacity)) return draft;
    const nextOpacity = off ? 0 : ((overlayOpacity as number | undefined) ?? (prevOpacity || 0.28));

    const patch: Partial<MusicStageParams> = {
      customFragmentShader: source,
    };
    if (current) {
      patch.backgroundImage = {
        ...current,
        overlayOpacity: nextOpacity,
        ...(source !== draft.customFragmentShader ? { overlayBlendMode: 'screen' as const } : {}),
      };
    }
    if (draft.storyboard?.imageAssets?.length) {
      patch.storyboard = {
        ...draft.storyboard,
        imageAssets: draft.storyboard.imageAssets.map((item) => ({
          ...item,
          overlayOpacity: nextOpacity,
          ...(source !== draft.customFragmentShader ? { overlayBlendMode: 'screen' as const } : {}),
        })),
      };
    }
    return reduceStage(draft, patch);
  };

  const applyStoryboard = async (args: Record<string, unknown>): Promise<MusicStageParams> => {
    requireAllowedKeys(args, ['enabled', 'loop', 'transition', 'sections']);
    if (!Object.keys(args).length) throw new Error('请提供至少一个分镜设置字段。');
    if (args.enabled !== undefined && typeof args.enabled !== 'boolean') throw new Error('enabled 必须是布尔值。');
    if (args.loop !== undefined && typeof args.loop !== 'boolean') throw new Error('loop 必须是布尔值。');
    if (args.transition !== undefined && !isOneOf(args.transition, MUSIC_TRANSITION_STYLES)) {
      throw new Error('transition 仅支持 ' + MUSIC_TRANSITION_STYLES.join('、') + '。');
    }

    const current = draft.storyboard ?? DEFAULT_MUSIC_STORYBOARD;
    const globalTransition = args.transition as MusicTransitionStyle | undefined;
    let sections: MusicStoryboardSection[] = current.sections;
    const assetMap = new Map<string, MusicVisualBackgroundImage>();
    for (const existing of current.imageAssets ?? []) {
      assetMap.set(existing.assetId, existing);
    }

    let firstImageFallback: NonNullable<MusicStageParams['backgroundImage']> | undefined;
    let firstBuiltinFallback: NonNullable<MusicStageParams['shaderId']> | undefined;
    let hasImageSection = false;
    let hasBuiltinSection = false;

    if (args.sections !== undefined) {
      if (!Array.isArray(args.sections) || !args.sections.length || args.sections.length > 32) {
        throw new Error('sections 必须包含 1 到 32 个时间段落。');
      }
      assetMap.clear();
      const parsedSections: MusicStoryboardSection[] = [];
      const seenIds = new Set<string>();
      let prevEnd = 0;

      for (const raw of args.sections) {
        if (!isPlain(raw)) throw new Error('每段分镜必须是对象。');
        requireAllowedKeys(raw, [
          'id',
          'kind',
          'label',
          'startSec',
          'endSec',
          'transition',
          'transitionSec',
          'visual',
          'patch',
        ]);
        const { id, kind = 'verse', label, startSec, endSec, transition, transitionSec, visual, patch } = raw;
        if (typeof id !== 'string' || !id.trim() || seenIds.has(id)) {
          throw new Error('分镜段落 id 必须非空且唯一。');
        }
        if (typeof label !== 'string' || !label.trim()) {
          throw new Error('分镜段落 ' + id + ' 缺少标题 label。');
        }
        if (!isOneOf(kind, MUSIC_SECTION_KINDS)) {
          throw new Error('分镜段落 ' + id + ' 的 kind 无效，允许值：' + MUSIC_SECTION_KINDS.join('、') + '。');
        }
        if (!isNum(startSec, 0, 7200) || !isNum(endSec, 0.2, 7200) || endSec - startSec < 0.2) {
          throw new Error('分镜段落 ' + id + ' 的起止时间无效（需满足 endSec - startSec >= 0.2）。');
        }
        if (startSec < prevEnd - 0.001) {
          throw new Error('分镜段落 ' + id + ' 与前一段重叠，请按时间递增排列。');
        }
        const sectionTransition: MusicTransitionStyle =
          transition !== undefined
            ? isOneOf(transition, MUSIC_TRANSITION_STYLES)
              ? transition
              : (() => {
                  throw new Error('分镜段落 ' + id + ' 的转场类型无效。');
                })()
            : (globalTransition ?? 'crossfade');
        const sectionTransSec =
          transitionSec !== undefined
            ? isNum(transitionSec, 0.1, 3)
              ? transitionSec
              : (() => {
                  throw new Error('分镜段落 ' + id + ' 的 transitionSec 应在 0.1 到 3 秒之间。');
                })()
            : 0.7;

        const scenePatch: MusicStoryboardSection['scenePatch'] = {};

        if (visual !== undefined) {
          if (!isPlain(visual) || !isOneOf(visual.type, ['image', 'builtin', 'inherit'])) {
            throw new Error('分镜段落 ' + id + ' 的 visual.type 仅支持 image、builtin 或 inherit。');
          }
          requireAllowedKeys(visual, ['type', 'assetId', 'shaderId', ...FRAMING_KEYS, 'overlayOpacity']);
          if (visual.type === 'image') {
            if (typeof visual.assetId !== 'string' || !visual.assetId.trim()) {
              throw new Error('分镜段落 ' + id + ' 指定了图片类型但缺少 assetId。');
            }
            const resolved = await resolveProjectImage(visual.assetId);
            const framingPatch = readFramingPatch(visual, true);
            const imageMeta: MusicVisualBackgroundImage = {
              ...resolved,
              ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
              ...(framingPatch.fitMode ? { fitMode: framingPatch.fitMode } : {}),
              ...(framingPatch.zoom !== undefined ? { zoom: framingPatch.zoom } : {}),
            };
            if (imageMeta.zoom < 1) imageMeta.fitMode = 'contain';
            // 保留每张图片的受控元数据（去掉运行期临时 url，保证持久化纯净）
            const { url: _ignoredUrl, ...persistable } = imageMeta as MusicVisualBackgroundImage & { url?: string };
            if (!assetMap.has(resolved.assetId)) {
              assetMap.set(resolved.assetId, persistable);
            }
            if (!firstImageFallback) {
              firstImageFallback = {
                ...resolved,
                ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
                ...framingPatch,
                ...(framingPatch.zoom !== undefined && framingPatch.zoom < 1 ? { fitMode: 'contain' as const } : {}),
              };
            }
            hasImageSection = true;
            scenePatch.shaderId = 'image-backdrop';
            scenePatch.backgroundImagePatch = {
              assetId: resolved.assetId,
              ...framingPatch,
              ...(framingPatch.zoom !== undefined && framingPatch.zoom < 1 ? { fitMode: 'contain' as const } : {}),
            };
          } else if (visual.type === 'builtin') {
            if (!isOneOf(visual.shaderId, MUSIC_DIRECTOR_SHADER_IDS)) {
              throw new Error('分镜段落 ' + id + ' 指定的内置舞台 shaderId 无效。');
            }
            hasBuiltinSection = true;
            firstBuiltinFallback ??= visual.shaderId;
            scenePatch.shaderId = visual.shaderId;
          }
        }

        if (patch !== undefined) {
          if (!isPlain(patch)) throw new Error('分镜段落 ' + id + ' 的 patch 必须是对象。');
          requireAllowedKeys(patch, ['intensity', 'speed', 'palette']);
          if (patch.intensity !== undefined) {
            if (!isNum(patch.intensity, 0.2, 1.6)) throw new Error('分镜 intensity 应在 0.2 到 1.6 之间。');
            scenePatch.intensity = patch.intensity;
          }
          if (patch.speed !== undefined) {
            if (!isNum(patch.speed, 0.3, 2)) throw new Error('分镜 speed 应在 0.3 到 2 之间。');
            scenePatch.speed = patch.speed;
          }
          if (patch.palette !== undefined) {
            scenePatch.palette = readPalettePatch(patch.palette);
          }
        }

        seenIds.add(id);
        prevEnd = endSec;
        parsedSections.push({
          id: id.trim(),
          kind,
          label: label.trim().slice(0, 60),
          startSec,
          endSec,
          avgEnergy: 0,
          transition: sectionTransition,
          transitionSec: sectionTransSec,
          scenePatch,
        });
      }
      sections = parsedSections;
    } else if (globalTransition) {
      sections = current.sections.map((section) => ({ ...section, transition: globalTransition }));
    }

    const enabled =
      typeof args.enabled === 'boolean' ? args.enabled : args.sections !== undefined ? true : current.enabled;
    const loop = typeof args.loop === 'boolean' ? args.loop : current.loop;

    if (enabled && !sections.length) {
      throw new Error('启用分镜前请先提供至少一个有效段落。');
    }

    const imageAssets = assetMap.size ? [...assetMap.values()] : undefined;
    const mode =
      hasImageSection && !hasBuiltinSection ? 'image-cinema' : hasBuiltinSection ? 'preset-mix' : current.mode;

    const nextStoryboard: MusicStageParams['storyboard'] = {
      ...current,
      enabled,
      advisor: 'ai-director',
      ...(loop !== undefined ? { loop } : {}),
      ...(mode ? { mode } : {}),
      ...(imageAssets ? { imageAssets } : { imageAssets: undefined }),
      sections,
    };

    // 空舞台直调 set_storyboard 协同：自动从首段有效视觉同步兜底主舞台，确保首帧与关分镜后皆可渲染。
    const stagePatch: Partial<MusicStageParams> = { storyboard: nextStoryboard };
    if (!draft.shaderId) {
      if (firstImageFallback) {
        stagePatch.shaderId = 'image-backdrop';
        stagePatch.backgroundImage = firstImageFallback;
      } else if (firstBuiltinFallback) {
        Object.assign(stagePatch, selectMusicShader(draft, firstBuiltinFallback));
      }
    }

    return reduceStage(draft, stagePatch);
  };

  const apply = async ({ tool, args }: DirectorSessionCall): Promise<MusicStageParams> => {
    switch (tool) {
      case 'set_builtin_stage': {
        requireAllowedKeys(args, ['shaderId']);
        if (!isOneOf(args.shaderId, MUSIC_DIRECTOR_SHADER_IDS)) {
          throw new Error('内置舞台 shaderId 无效，可选：' + MUSIC_DIRECTOR_SHADER_IDS.join('、') + '。');
        }
        const patch = selectMusicShader(draft, args.shaderId);
        if (!patch.shaderId) return draft;
        return reduceStage(draft, {
          ...patch,
          backgroundImage: undefined,
          customFragmentShader: undefined,
          custom3dScene: undefined,
          camera3dPatch: undefined,
        });
      }
      case 'set_backdrop_image':
        return applyBackdropImage(args);
      case 'set_overlay_fx':
        return applyOverlayFx(args);
      case 'set_custom_2d_shader': {
        requireAllowedKeys(args, ['fragmentShader']);
        const source = checkedShader(args.fragmentShader, compile, { ...draft, shaderId: 'custom' });
        return reduceStage(draft, {
          shaderId: 'custom',
          customFragmentShader: source,
          custom3dScene: undefined,
          camera3dPatch: undefined,
          backgroundImage: undefined,
        });
      }
      case 'set_custom_3d_scene': {
        requireAllowedKeys(args, ['scene']);
        const checked = sanitizeCustom3DScene(args.scene);
        if (!checked.scene || checked.diagnostics.length) {
          throw new Error(checked.diagnostics.join('；') || '缺少有效的三维场景节点。');
        }
        const next = reduceStage(draft, {
          shaderId: 'custom-3d',
          custom3dScene: checked.scene,
          camera3dPatch: undefined,
          backgroundImage: undefined,
          customFragmentShader: undefined,
        });
        const result = await compile.scene(next);
        if (!result.ok) throw new Error(result.error ?? '3D 场景未通过试绘。');
        return next;
      }
      case 'patch_3d_camera': {
        if (draft.shaderId !== 'custom-3d' || !draft.custom3dScene) {
          throw new Error('当前不是自定义 3D 舞台，无法调整 3D 镜头。');
        }
        const camera = sanitizeCustom3DCameraPatch(args);
        if (!camera || !Object.keys(camera).length) throw new Error('3D 镜头参数无效。');
        const next = reduceStage(draft, {
          custom3dScene: { ...draft.custom3dScene, camera: { ...draft.custom3dScene.camera, ...camera } },
        });
        const result = await compile.scene(next);
        if (!result.ok) throw new Error(result.error ?? '3D 镜头未通过试绘。');
        return next;
      }
      case 'set_storyboard':
        return applyStoryboard(args);
      case 'set_foreground_visibility':
        return reduceStage(draft, changeForeground(draft, args, lines));
      case 'set_aspect_ratio': {
        requireAllowedKeys(args, ['aspectRatio']);
        if (!isOneOf(args.aspectRatio, ['16:9', '9:16', '1:1'])) {
          throw new Error('aspectRatio 仅支持 16:9、9:16 或 1:1。');
        }
        return reduceStage(draft, { aspectRatio: args.aspectRatio });
      }
      case 'set_palette':
        return reduceStage(draft, { palette: { ...draft.palette, ...readPalettePatch(args) } });
      case 'set_stage_params': {
        requireAllowedKeys(args, ['intensity', 'speed', 'exposure', 'vignette', 'safeAreaPreset']);
        if (!Object.keys(args).length) throw new Error('请至少指定一项舞台参数。');
        const patch: Partial<MusicStageParams> = {};
        if (args.intensity !== undefined) {
          if (!isNum(args.intensity, 0.2, 1.6)) throw new Error('intensity 应在 0.2 到 1.6 之间。');
          patch.intensity = args.intensity;
        }
        if (args.speed !== undefined) {
          if (!isNum(args.speed, 0.3, 2)) throw new Error('speed 应在 0.3 到 2 之间。');
          patch.speed = args.speed;
        }
        if (args.exposure !== undefined) {
          if (!isNum(args.exposure, -30, 30)) throw new Error('exposure 应在 -30 到 30 之间。');
          patch.exposure = args.exposure;
        }
        if (args.vignette !== undefined) {
          if (!isNum(args.vignette, 0, 100)) throw new Error('vignette 应在 0 到 100 之间。');
          patch.vignette = args.vignette;
        }
        if (args.safeAreaPreset !== undefined) {
          if (!isOneOf(args.safeAreaPreset, MUSIC_VISUAL_SAFE_AREA_PRESETS)) {
            throw new Error('safeAreaPreset 仅支持 ' + MUSIC_VISUAL_SAFE_AREA_PRESETS.join('、') + '。');
          }
          patch.safeAreaPreset = args.safeAreaPreset;
        }
        return reduceStage(draft, patch);
      }
      case 'set_post_fx': {
        requireAllowedKeys(args, ['preset', 'bloom', 'grain']);
        if (!Object.keys(args).length) throw new Error('请指定后期档位或参数。');
        const patch: Partial<MusicStageParams['postFx']> = {};
        if (args.preset !== undefined) {
          if (!isOneOf(args.preset, MUSIC_POST_FX_PRESET_IDS)) {
            throw new Error('preset 仅支持 ' + MUSIC_POST_FX_PRESET_IDS.join('、') + '。');
          }
          patch.preset = args.preset;
        }
        if (args.bloom !== undefined) {
          if (!isNum(args.bloom, 0, 1)) throw new Error('bloom 应在 0 到 1 之间。');
          patch.bloom = args.bloom;
        }
        if (args.grain !== undefined) {
          if (!isNum(args.grain, 0, 1)) throw new Error('grain 应在 0 到 1 之间。');
          patch.grain = args.grain;
        }
        if (
          (patch.preset ?? draft.postFx.preset) === 'clean' &&
          Object.values(patch).some((value) => typeof value === 'number' && value !== 0)
        ) {
          throw new Error('clean 模式不运行后期，请先切换到 cinema 或 live-punch。');
        }
        return reduceStage(draft, changePostFx(draft, patch));
      }
      case 'set_audio_fx': {
        requireAllowedKeys(args, ['preset', 'intensity', 'playbackRate']);
        if (!Object.keys(args).length) throw new Error('请指定声场预设、强度或播放倍速。');
        const preset =
          args.preset !== undefined
            ? isOneOf(args.preset, MUSIC_AUDIO_FX_PRESET_IDS)
              ? args.preset
              : (() => {
                  throw new Error('声场预设无效。');
                })()
            : undefined;
        const intensity =
          args.intensity !== undefined
            ? isNum(args.intensity, 0, 1)
              ? args.intensity
              : (() => {
                  throw new Error('intensity 应在 0 到 1 之间。');
                })()
            : undefined;
        const playbackRate =
          args.playbackRate !== undefined
            ? isNum(args.playbackRate, 0.78, 1)
              ? args.playbackRate
              : (() => {
                  throw new Error('playbackRate 应在 0.78 到 1 之间。');
                })()
            : undefined;
        const slow = playbackRate !== undefined && playbackRate !== 1;
        if (slow && (playbackRate > 0.94 || (preset && preset !== 'slowed-reverb'))) {
          throw new Error('仅 slowed-reverb 支持慢放倍速（0.78 至 0.94）。');
        }
        if (preset === 'slowed-reverb' && playbackRate === 1) {
          throw new Error('slowed-reverb 慢放不能同时设为原速 1。');
        }
        const restore = playbackRate === 1 && draft.audioFxPreset === 'slowed-reverb';
        const audioFxPreset = preset ?? (slow ? 'slowed-reverb' : restore ? 'off' : draft.audioFxPreset);
        if (audioFxPreset === 'off' && intensity) {
          throw new Error('请先选择声场预设再调整强度。');
        }
        return reduceStage(draft, changeAudioFx(draft, { audioFxPreset, audioFxIntensity: intensity, playbackRate }));
      }
      case 'set_lyrics_style': {
        requireAllowedKeys(args, ['style', 'scale', 'offsetSec', 'enableLyricGuard']);
        if (!Object.keys(args).length) throw new Error('请至少指定一项歌词参数。');
        const style =
          args.style !== undefined
            ? isOneOf(args.style, MUSIC_VISUAL_LYRIC_STYLES)
              ? args.style
              : (() => {
                  throw new Error('歌词风格无效。');
                })()
            : undefined;
        const scale =
          args.scale !== undefined
            ? isNum(args.scale, 0.7, 1.6)
              ? args.scale
              : (() => {
                  throw new Error('scale 应在 0.7 到 1.6 之间。');
                })()
            : undefined;
        const offsetSec =
          args.offsetSec !== undefined
            ? isNum(args.offsetSec, -10, 10)
              ? args.offsetSec
              : (() => {
                  throw new Error('offsetSec 应在 -10 到 10 秒之间。');
                })()
            : undefined;
        const enableLyricGuard =
          args.enableLyricGuard !== undefined
            ? typeof args.enableLyricGuard === 'boolean'
              ? args.enableLyricGuard
              : (() => {
                  throw new Error('enableLyricGuard 必须是布尔值。');
                })()
            : undefined;
        return reduceStage(draft, {
          ...(style === 'hidden' && draft.lyricStyle !== 'hidden' ? { lastLyricStyle: draft.lyricStyle } : {}),
          lyricStyle: style ?? draft.lyricStyle,
          lyricScale: scale ?? draft.lyricScale,
          lyricOffsetSec: offsetSec ?? draft.lyricOffsetSec,
          enableLyricGuard: enableLyricGuard ?? draft.enableLyricGuard,
        });
      }
      case 'set_cover_overlay': {
        requireAllowedKeys(args, ['enabled', 'style', 'placementMode', 'anchor', 'scale']);
        if (!Object.keys(args).length) throw new Error('请至少指定一项封面设置。');
        const patch: Partial<MusicStageParams['cover']> = {};
        if (args.enabled !== undefined) {
          if (typeof args.enabled !== 'boolean') throw new Error('enabled 必须是布尔值。');
          patch.enabled = args.enabled;
        }
        if (args.style !== undefined) {
          if (!isOneOf(args.style, MUSIC_COVER_STYLES)) throw new Error('封面样式无效。');
          patch.style = args.style;
        }
        if (args.placementMode !== undefined) {
          if (!isOneOf(args.placementMode, ['manual', 'auto-ai'])) throw new Error('placementMode 无效。');
          patch.placementMode = args.placementMode;
        }
        if (args.anchor !== undefined) {
          if (!isOneOf(args.anchor, MUSIC_COVER_ANCHORS)) throw new Error('封面锚点无效。');
          patch.anchor = args.anchor;
        }
        if (args.scale !== undefined) {
          if (!isNum(args.scale, 0.65, 1.35)) throw new Error('封面缩放应在 0.65 到 1.35 之间。');
          patch.scale = args.scale;
        }
        if (patch.enabled && !draft.cover.dataUrl) throw new Error('当前工程尚未导入封面图。');
        if (patch.placementMode === 'auto-ai' && patch.anchor) {
          throw new Error('自动避让与手动锚点不能同时设置。');
        }
        return reduceStage(draft, changeCover(draft, patch));
      }
      default:
        throw new Error('未注册的工具：' + tool + '。');
    }
  };

  const run = async (call: DirectorSessionCall): Promise<DirectorToolResult> => {
    const { tool, callId, args } = call;
    const label = Object.hasOwn(TOOL_LABELS, tool) ? TOOL_LABELS[tool] : undefined;
    signal.throwIfAborted();
    if (!callId || seenCallIds.has(callId)) {
      return { callId, ok: false, summary: '重复或缺少调用编号。', error: '请勿重放工具调用编号。' };
    }
    seenCallIds.add(callId);
    try {
      if (!label) throw new Error('未注册的工具：' + tool + '。');
      if (!isPlain(args)) throw new Error('工具参数必须是 JSON 对象。');
      if (tool === 'inspect_stage') {
        const inspected = await inspect(args);
        signal.throwIfAborted();
        trace.push({ tool, label: inspected.label, status: 'skipped', detail: inspected.detail });
        return { callId, ok: true, summary: inspected.summary, data: inspected.data };
      }
      const next = await apply(call);
      signal.throwIfAborted();
      const changed = changes(draft, next);
      if (changed.length) draft = next;
      const traceDetail = ((): string | undefined => {
        if (!changed.length) return '与当前草稿一致';
        if (tool === 'set_storyboard') {
          const board = draft.storyboard;
          if (!board?.sections.length) return '已清空';
          if (!board.enabled) return '已暂停';
          const span = Math.round((board.sections.at(-1)!.endSec - board.sections[0]!.startSec) * 10) / 10;
          return `${board.sections.length} 段 · ${span}s${board.loop ? ' 循环' : ''}`;
        }
        if (tool === 'set_overlay_fx') {
          const opacity =
            currentBackdrop(draft)?.overlayOpacity ?? draft.storyboard?.imageAssets?.[0]?.overlayOpacity ?? 0;
          return opacity > 0 ? `光效强度 ${Math.round(opacity * 100)}%` : '已关闭光效';
        }
        if (tool === 'set_backdrop_image') {
          const img = currentBackdrop(draft);
          if (!img) return undefined;
          const mode = img.fitMode === 'cover' && img.zoom >= 1 ? '铺满裁切' : '完整显示';
          return `${mode} · ${Math.round(img.zoom * 100)}%`;
        }
        return describeControlChanges(changed, draft).join('') || undefined;
      })();
      const details = describeControlChanges(changed, draft).join('');
      const summary = changed.length ? details || label + '已写入草稿。' : '与当前草稿一致，无额外变化。';
      trace.push({
        tool,
        label,
        status: changed.length ? 'applied' : 'skipped',
        detail: traceDetail,
      });
      return {
        callId,
        ok: true,
        summary,
        data: {
          changed,
          stage: describeToolStage(draft, lines),
          ...(tool === 'set_storyboard' ? { storyboard: describeStoryboardSummary(draft.storyboard) } : {}),
        },
      };
    } catch (reason) {
      signal.throwIfAborted();
      const error = reason instanceof Error ? reason.message : '工具执行失败。';
      trace.push({ tool: label ? tool : 'unknown', label: label ?? '检查工具', status: 'rejected', detail: error });
      return { callId, ok: false, summary: '未修改草稿。', error };
    }
  };

  return {
    context: initialContext,
    trace,
    get draft() {
      return draft;
    },
    get canCommit() {
      if (signal.aborted) return false;
      const modified = changes(base, draft);
      if (!modified.length) return false;
      const backdropId = currentBackdrop(draft)?.assetId;
      if (backdropId && isReferenceImage(backdropId)) return false;
      if (
        draft.storyboard?.enabled &&
        draft.storyboard.sections.some((sec) => isReferenceImage(sec.scenePatch.backgroundImagePatch?.assetId))
      ) {
        return false;
      }
      if (draft.shaderId) return true;
      // 空舞台下允许仅保存画幅、声场或前景开关偏好，等待后续生成画面生效。
      return modified.every(
        (field) =>
          field.startsWith('foreground.') ||
          ['aspectRatio', 'audioFxPreset', 'audioFxIntensity', 'playbackRate'].includes(field)
      );
    },
    execute: async (calls) => {
      const results: DirectorToolResult[] = [];
      for (const call of calls) results.push(await run(call));
      return results;
    },
  };
};
