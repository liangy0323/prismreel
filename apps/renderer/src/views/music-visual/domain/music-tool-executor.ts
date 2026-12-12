import {
  DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  MUSIC_EDIT_TOOLS,
  isMusicImageEdit,
  sanitizeCustom3DScene,
  validateMusicFragment,
} from '@prismreel/shared';
import type { DirectorActionTraceItem, DirectorSessionCall, DirectorToolResult } from '@prismreel/shared';
import type { MusicStageParams, MusicToolExecutor, MusicToolSetup, StageCompile } from '@/types';
import { createMusicToolContext, describeToolStage, readReferencePalette } from './music-tool-context';
import { actionLabel, buildStagePatch } from './action-executor';
import { changedStageFields as changes, describeControlChanges } from './music-stage-controls';
import { reduceStage } from './scene-reducer';

const controls = new Set<string>([...MUSIC_EDIT_TOOLS, 'set_aspect_ratio']);
const labels: Record<string, string> = {
  ...Object.fromEntries([...controls].map((key) => [key, actionLabel(key)])),
  inspect_stage: '查看舞台与素材',
  set_backdrop_image: '设置图片背景',
  update_backdrop_framing: '调整图片构图',
  set_overlay_fx: '调整叠加光效',
  create_2d_shader_stage: '创建全屏视效',
  set_shader: actionLabel('set_shader'),
  set_custom_3d_scene: actionLabel('set_custom_3d_scene'),
};

const backdrop = (stage: MusicStageParams) => (stage.shaderId === 'image-backdrop' ? stage.backgroundImage : undefined);
const requireKeys = (args: Record<string, unknown>, allowed: string[]) => {
  if (Object.keys(args).some((key) => !allowed.includes(key)))
    throw new Error('参数超出工具范围。可用字段为 ' + allowed.join('、') + '。');
};
const checkedShader = (raw: unknown, compile: StageCompile, stage: MusicStageParams) => {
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

/**
 * 对同一素材始终使用本轮首次见到的倍率。模型重复发送相对缩放时不会再次累乘。
 */
const frameImage = (
  image: NonNullable<MusicStageParams['backgroundImage']>,
  args: Record<string, unknown>,
  initialZoom: number
) => {
  if (!isMusicImageEdit(args) || 'overlayOpacity' in args)
    throw new Error('请检查图片构图参数。zoom 和 scaleBy 只能指定一个，光效请用 set_overlay_fx。');
  const { scaleBy, ...frame } = args;
  if (scaleBy !== undefined && (scaleBy < 0.1 || scaleBy > 4)) throw new Error('scaleBy 应在 0.1 到 4 之间。');
  const zoom =
    scaleBy !== undefined
      ? Math.round(initialZoom * scaleBy * 1000) / 1000
      : (frame.zoom ?? (frame.fitMode && frame.fitMode !== image.fitMode ? 1 : image.zoom));
  if (zoom < 0.25 || zoom > 3) throw new Error('图片缩放应在 25% 到 300% 之间。');
  const result = { ...image, ...frame, zoom };
  if (zoom < 1) result.fitMode = 'contain';
  return result;
};

const overlay = (stage: MusicStageParams, args: Record<string, unknown>, compile: StageCompile) => {
  requireKeys(args, ['enabled', 'fragmentShader', 'overlayOpacity']);
  const image = backdrop(stage);
  if (!image) throw new Error('请先用 set_backdrop_image 绑定工程中的图片，再叠加光效。');
  const { enabled, overlayOpacity, fragmentShader } = args;
  if (!Object.keys(args).length || (enabled !== undefined && typeof enabled !== 'boolean'))
    throw new Error('请指定光效开关、强度或源码。');
  if (overlayOpacity !== undefined && (typeof overlayOpacity !== 'number' || !isMusicImageEdit({ overlayOpacity })))
    throw new Error('光效强度应在 0 到 0.45 之间。');
  const off = enabled === false || overlayOpacity === 0;
  if (off && (fragmentShader !== undefined || enabled === true || !!overlayOpacity))
    throw new Error('不能同时关闭并新增或启用光效。');
  const source =
    fragmentShader !== undefined ? checkedShader(fragmentShader, compile, stage) : stage.customFragmentShader;
  if (!off && !source) throw new Error('还没有可调节的光效，请提供 fragmentShader。');
  if (off && !image.overlayOpacity) return stage;
  const opacity = off ? 0 : (overlayOpacity ?? (image.overlayOpacity || 0.28));
  return reduceStage(stage, {
    customFragmentShader: source,
    backgroundImage: {
      ...image,
      overlayOpacity: opacity,
      ...(source !== stage.customFragmentShader ? { overlayBlendMode: 'screen' as const } : {}),
    },
  });
};

/**
 * 一轮原生工具调用只持有内存草稿。单个工具校验或异步读取失败时，保留此前成功的独立操作。
 * 结果仅返回可公开的舞台字段，保存、停止和并发合并由制作台统一处理。
 */
export const createMusicToolExecutor = (setup: MusicToolSetup): MusicToolExecutor => {
  const { base, images, compile, signal, resolveImage } = setup;
  const context = createMusicToolContext(setup);
  const lyrics = setup.context.lyrics;
  const lines =
    lyrics && typeof lyrics === 'object' && 'lineCount' in lyrics && typeof lyrics.lineCount === 'number'
      ? lyrics.lineCount
      : undefined;
  let inspectedSource: string | undefined;
  let inspectedScene: MusicStageParams['custom3dScene'];
  const trace: DirectorActionTraceItem[] = [];
  const seen = new Set<string>();
  const sampled = new Set<string>();
  const initial = backdrop(base);
  const pinned = images.find(({ role }) => role === 'background')?.assetId;
  const reference = (id: unknown) => images.some((item) => item.assetId === id && item.role === 'reference');
  const asset = (id: unknown) => {
    if (typeof id !== 'string' || !setup.context.imageAssets?.some((item) => item.assetId === id))
      throw new Error('图片编号不在本工程图库中，请用 inspect_stage 查看素材。');
    return id;
  };
  let draft = base;
  let reminded = false;
  let failedBinding = false;

  const inspect = async (args: Record<string, unknown>) => {
    requireKeys(args, ['parts', 'assetId']);
    const { parts = [], assetId } = args;
    if (
      !Array.isArray(parts) ||
      !parts.every((part) =>
        ['assets', 'shader', 'backdrop', 'overlay', 'foreground', 'controls', 'scene3d', 'storyboard'].includes(part)
      )
    )
      throw new Error('可检查 assets、shader、backdrop、overlay、foreground、controls、scene3d、storyboard。');
    const data: Record<string, unknown> = { stage: describeToolStage(draft, lines), aspectRatio: draft.aspectRatio };
    if (parts.includes('shader')) data.fragmentShader = draft.customFragmentShader ?? null;
    if (parts.includes('scene3d')) data.scene3d = draft.shaderId === 'custom-3d' ? (draft.custom3dScene ?? null) : null;
    if (parts.includes('storyboard')) {
      data.sections =
        draft.storyboard?.sections.map(({ id, kind, label, startSec, endSec, transition, scenePatch }) => ({
          id,
          kind,
          label,
          startSec,
          endSec,
          transition,
          patch: { intensity: scenePatch?.intensity, speed: scenePatch?.speed },
        })) ?? [];
    }
    if (parts.includes('assets')) data.projectImages = context.projectImages;
    if (assetId !== undefined) {
      const id = asset(assetId);
      if (!resolveImage) throw new Error('当前无法读取图片色板。');
      const palette = await readReferencePalette(resolveImage, id, signal);
      if (!palette) throw new Error('未能从该素材提取有效颜色。');
      data.reference = { assetId: id, palette };
      sampled.add(id);
    }
    return data;
  };

  const apply = async ({ tool, args }: DirectorSessionCall): Promise<MusicStageParams> => {
    const current = backdrop(draft);
    if (controls.has(tool)) {
      const patch = buildStagePatch(draft, { tool, args }, lines);
      const next = reduceStage(draft, patch);
      if (tool === 'patch_3d_camera') {
        const result = await compile.scene(next);
        if (!result.ok) throw new Error(result.error ?? '3D 镜头未通过试绘。');
      }
      return next;
    }
    const replace = tool === 'set_shader' || tool === 'set_custom_3d_scene' || tool === 'create_2d_shader_stage';
    if (replace) {
      if (pinned) throw new Error('本轮已手选背景，请用 set_backdrop_image 和 set_overlay_fx。');
      if (args.replaceCurrentImage !== undefined && typeof args.replaceCurrentImage !== 'boolean')
        throw new Error('replaceCurrentImage 必须是布尔值。');
      if (current && !args.replaceCurrentImage)
        throw new Error('已存在图片背景。叠加光效请用 set_overlay_fx，明确替换底图才传 replaceCurrentImage。');
    }
    if (tool === 'set_shader' || tool === 'set_custom_3d_scene') {
      if (failedBinding) throw new Error('上一条图片绑定失败，请先检查素材。');
      if (tool === 'set_shader') {
        requireKeys(args, ['shaderId', 'replaceCurrentImage']);
        if (!setup.allowPresets) throw new Error('本轮未开放内置舞台切换。');
        const patch = buildStagePatch(draft, { tool, args: { shaderId: args.shaderId } });
        if (!patch.shaderId) return draft;
        return reduceStage(draft, {
          ...patch,
          backgroundImage: undefined,
          customFragmentShader: undefined,
          custom3dScene: undefined,
          camera3dPatch: undefined,
        });
      }
      requireKeys(args, ['scene', 'replaceCurrentImage']);
      if (draft.shaderId === 'custom-3d' && draft.custom3dScene && inspectedScene !== draft.custom3dScene)
        throw new Error('请先用 inspect_stage 读取 scene3d，调整镜头用 patch_3d_camera。');
      const checked = sanitizeCustom3DScene(args.scene);
      if (!checked.scene || checked.diagnostics.length)
        throw new Error(checked.diagnostics.join('；') || '缺少有效的三维场景。');
      const next = reduceStage(draft, {
        shaderId: 'custom-3d',
        custom3dScene: checked.scene,
        camera3dPatch: undefined,
        backgroundImage: undefined,
        customFragmentShader: undefined,
      });
      const result = await compile.scene(next);
      if (!result.ok) throw new Error(result.error ?? '3D 试绘失败。');
      return next;
    }
    // 仅已通过上一批查询返回给模型的源码才可以被重写。调节参数和前景显隐不需要读源码。
    if (
      (tool === 'set_overlay_fx' || tool === 'create_2d_shader_stage') &&
      args.fragmentShader !== undefined &&
      draft.customFragmentShader &&
      draft.customFragmentShader !== inspectedSource &&
      (current || draft.shaderId === 'custom')
    )
      throw new Error('重写已有画面前需先用 inspect_stage 读取 shader。前景和参数请用对应工具修改。');
    if (tool === 'set_backdrop_image') {
      requireKeys(args, ['assetId']);
      const id = asset(args.assetId);
      if (reference(id)) throw new Error('这张图片已手选为参考，不能将其绑定为背景。');
      if (pinned && id !== pinned) throw new Error('请使用本轮手选的背景图片 ' + pinned + '。');
      const resolved = await compile.imageAsset?.(id).catch(() => null);
      signal.throwIfAborted();
      if (!resolved || resolved.assetId !== id) throw new Error('无法读取本工程中的图片。');
      const image = { ...resolved, ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS };
      if (current?.overlayOpacity !== undefined) image.overlayOpacity = current.overlayOpacity;
      else delete image.overlayOpacity;
      if (current?.overlayBlendMode) image.overlayBlendMode = current.overlayBlendMode;
      else delete image.overlayBlendMode;
      return reduceStage(draft, {
        shaderId: 'image-backdrop',
        custom3dScene: undefined,
        camera3dPatch: undefined,
        backgroundImage: image,
        customFragmentShader: current ? draft.customFragmentShader : undefined,
      });
    }
    if (failedBinding) throw new Error('上一条图片绑定失败，须先修正绑定，避免修改原画面。');
    if (tool === 'create_2d_shader_stage') {
      requireKeys(args, ['fragmentShader', 'replaceCurrentImage']);
      return reduceStage(draft, {
        shaderId: 'custom',
        custom3dScene: undefined,
        camera3dPatch: undefined,
        customFragmentShader: checkedShader(args.fragmentShader, compile, { ...draft, shaderId: 'custom' }),
        backgroundImage: undefined,
      });
    }
    if (!current || (pinned && current.assetId !== pinned)) throw new Error('请先用 set_backdrop_image 绑定图片。');
    if (reference(current.assetId)) throw new Error('手选的参考图不能作为底图修改。');
    if (tool === 'set_overlay_fx') return overlay(draft, args, compile);
    if (tool === 'update_backdrop_framing') {
      const { framingRequest, ...frame } = args;
      if (!Object.keys(frame).length) throw new Error('请提供要调整的图片构图参数。');
      const newImage = !initial || current.assetId !== initial.assetId;
      const crop = frame.fitMode === 'cover' || ['zoom', 'scaleBy', 'focalX', 'focalY'].some((key) => key in frame);
      if (
        newImage &&
        crop &&
        (typeof framingRequest !== 'string' || !framingRequest.trim() || !setup.prompt?.includes(framingRequest.trim()))
      )
        throw new Error(
          '新图默认完整显示。用户明确要求改变构图时，请用 framingRequest 引用本轮相应原话。压暗、柔焦或运动无需引用。'
        );
      return reduceStage(draft, {
        backgroundImage: frameImage(current, frame, newImage ? 1 : initial.zoom),
      });
    }
    throw new Error('未注册的工具。');
  };

  const run = async (call: DirectorSessionCall): Promise<DirectorToolResult> => {
    const { tool, callId, args } = call;
    const label = Object.hasOwn(labels, tool) ? labels[tool] : undefined;
    signal.throwIfAborted();
    if (!callId || seen.has(callId))
      return { callId, ok: false, summary: '重复或缺少调用编号。', error: '请勿重放调用。' };
    seen.add(callId);
    try {
      if (!label) throw new Error('未注册的工具。');
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('工具参数必须为对象。');
      if (tool === 'inspect_stage') {
        const data = await inspect(args);
        signal.throwIfAborted();
        trace.push({ tool, label, status: 'skipped', detail: '只读查询' });
        return { callId, ok: true, summary: '已读取舞台信息。', data };
      }
      const next = await apply(call);
      signal.throwIfAborted();
      if (tool === 'set_backdrop_image') failedBinding = false;
      const changed = changes(draft, next);
      const before = describeToolStage(draft, lines);
      if (changed.length) draft = next;
      const details = describeControlChanges(changed, draft).join('');
      const summary = changed.length ? label + '已写入草稿。' : '与现有草稿一致。';
      trace.push({
        tool,
        label,
        status: changed.length ? 'applied' : 'skipped',
        detail: changed.length ? details || undefined : summary,
      });
      return { callId, ok: true, summary, data: { changed, before, stage: describeToolStage(draft, lines) } };
    } catch (reason) {
      signal.throwIfAborted();
      // 误绑手选参考后仍可改为取色创作。真正的图片加载失败不能让后续操作落到旧底图。
      if (tool === 'set_backdrop_image' && !reference(args?.assetId)) failedBinding = true;
      const error = reason instanceof Error ? reason.message : '工具执行失败。';
      trace.push({ tool: label ? tool : 'unknown', label: label ?? '检查工具', status: 'rejected', detail: error });
      return { callId, ok: false, summary: '未修改草稿。', error };
    }
  };

  return {
    context,
    trace,
    get draft() {
      return draft;
    },
    get canCommit() {
      const id = backdrop(draft)?.assetId;
      return (
        (!!draft.shaderId ||
          (!base.shaderId &&
            !failedBinding &&
            !trace.some((row) => row.status === 'rejected') &&
            changes(base, draft).every(
              (field) =>
                field.startsWith('foreground.') ||
                ['aspectRatio', 'audioFxPreset', 'audioFxIntensity', 'playbackRate'].includes(field)
            ))) &&
        !signal.aborted &&
        (!pinned || id === pinned) &&
        (!id || !reference(id)) &&
        changes(base, draft).length > 0
      );
    },
    execute: async (calls) => {
      const results: DirectorToolResult[] = [];
      for (const call of calls) results.push(await run(call));
      for (const result of results) {
        if (result.ok && typeof result.data?.fragmentShader === 'string') inspectedSource = result.data.fragmentShader;
        if (result.ok && result.data?.scene3d && result.data.scene3d === draft.custom3dScene)
          inspectedScene = draft.custom3dScene;
      }
      const last = results.at(-1);
      if (last && !reminded && calls.some(({ tool }) => tool !== 'inspect_stage')) {
        const unused = images.filter(
          ({ role, assetId }) => role === 'auto' && assetId !== backdrop(draft)?.assetId && !sampled.has(assetId)
        );
        if (unused.length) {
          reminded = true;
          last.summary += ' 本轮尚未使用的自动图片：' + unused.map(({ assetId }) => assetId).join('、') + '。';
        }
      }
      return results;
    },
  };
};
