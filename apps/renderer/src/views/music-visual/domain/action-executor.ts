import {
  DEFAULT_MUSIC_STORYBOARD,
  MUSIC_AUDIO_FX_PRESET_IDS,
  MUSIC_COVER_ANCHORS,
  MUSIC_COVER_STYLES,
  MUSIC_GLSL_FENCE,
  MUSIC_POST_FX_PRESET_IDS,
  MUSIC_SCENE_3D_FENCE,
  MUSIC_SECTION_KINDS,
  MUSIC_TRANSITION_STYLES,
  MUSIC_VISUAL_LYRIC_STYLES,
  MUSIC_VISUAL_SAFE_AREA_PRESETS,
  MUSIC_VISUAL_SHADER_IDS,
  sanitizeCustom3DCameraPatch,
  sanitizeCustom3DScene,
  validateMusicFragment,
} from '@prismreel/shared';
import type {
  DirectorModelOutput,
  DirectorReflectDiagnostic,
  DirectorToolCall,
  MusicStoryboardSection,
  MusicVisualIntent,
} from '@prismreel/shared';
import type { DirectorActionTraceRow, MusicStageParams, ShaderCompileResult } from '@/types';

import { reduceStage, selectMusicShader } from './scene-reducer';

const labels: Record<string, string> = {
  set_shader: '选择舞台',
  set_visual_preset: '选择画面预设',
  set_custom_shader: '编写自定义着色器',
  set_custom_3d_scene: '构建三维场景',
  set_background_image: '设置背景图片',
  patch_3d_camera: '调整三维镜头',
  set_palette: '配置氛围色板',
  set_aspect_ratio: '设置画幅',
  set_stage_params: '调整舞台参数',
  set_post_fx: '配置电影后期',
  set_audio_fx: '配置声场',
  set_lyrics_style: '设置歌词排版',
  set_cover_overlay: '调整封面',
  set_storyboard: '编排情绪分镜',
};
export const actionLabel = (name: string) => (Object.hasOwn(labels, name) ? labels[name]! : '检查导演指令');
type Reader = ((value: unknown) => boolean) & { hint?: string };
const number = (min: number, max: number): Reader =>
  Object.assign((v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max, {
    hint: min + ' 至 ' + max,
  });
const oneOf = (values: readonly string[]): Reader =>
  Object.assign((v: unknown) => typeof v === 'string' && values.includes(v), { hint: values.join('、') });
const bool: Reader = (v) => typeof v === 'boolean';
const color: Reader = (v) => typeof v === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(v);
const shape = (args: Record<string, unknown>, rules: Record<string, Reader>): boolean =>
  Object.entries(args).length > 0 && Object.entries(args).every(([k, v]) => Object.hasOwn(rules, k) && rules[k]!(v));
const error = (message: string): never => {
  throw new Error(message);
};
const fields = <T>(args: Record<string, unknown>, rules: Record<string, Reader>): Partial<T> => {
  if (shape(args, rules)) return args as Partial<T>;
  const bad = Object.keys(args).filter((key) => !Object.hasOwn(rules, key) || !rules[key]!(args[key]));
  return error(
    (bad.length ? '请检查 ' + bad.join('、') : '缺少参数') +
      '。允许字段为 ' +
      Object.entries(rules)
        .map(([key, rule]) => key + (rule.hint ? '（' + rule.hint + '）' : ''))
        .join('、')
  );
};
const readStoryboard = (raw: unknown): MusicStoryboardSection[] => {
  if (!Array.isArray(raw) || raw.length > 16) return error('分镜最多 16 段。');
  let end = 0;
  const ids = new Set<string>();
  return raw.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return error('每段分镜需要结构化字段。');
    const row = item as Record<string, unknown>;
    const { id, kind, label, startSec, endSec, transition, patch } = row;
    if (
      typeof id !== 'string' ||
      !id ||
      ids.has(id) ||
      typeof label !== 'string' ||
      typeof startSec !== 'number' ||
      typeof endSec !== 'number' ||
      !number(end, 7200)(startSec) ||
      !number(startSec + 0.05, 7200)(endSec) ||
      !oneOf(MUSIC_SECTION_KINDS)(kind) ||
      !oneOf(MUSIC_TRANSITION_STYLES)(transition)
    ) {
      return error('分镜编号、时间区间、分类或转场无效。');
    }
    let scenePatch: MusicStoryboardSection['scenePatch'] = {};
    if (patch !== undefined && (!patch || typeof patch !== 'object' || Array.isArray(patch)))
      return error('分镜 patch 必须是对象。');
    if (patch && Object.keys(patch).length) {
      scenePatch = fields(patch as Record<string, unknown>, { intensity: number(0.2, 1.6), speed: number(0.3, 2) });
    }
    ids.add(id);
    end = endSec;
    return {
      id,
      kind: kind as MusicStoryboardSection['kind'],
      label: label.slice(0, 60),
      startSec,
      endSec,
      transition: transition as MusicStoryboardSection['transition'],
      transitionSec: 0.7,
      avgEnergy: 0,
      scenePatch,
    };
  });
};

const pureAction = (state: MusicStageParams, { tool, args }: DirectorToolCall): Partial<MusicStageParams> => {
  switch (tool) {
    case 'set_shader':
    case 'set_visual_preset': {
      const requested = tool === 'set_shader' ? args.shaderId : args.preset;
      const id = MUSIC_VISUAL_SHADER_IDS.find(
        (shader) => shader === requested && !['custom', 'custom-3d', 'image-backdrop'].includes(shader)
      );
      return id ? selectMusicShader(state, id) : error('所选着色器流派无效。');
    }
    case 'set_background_image': {
      const backgroundImage = state.backgroundImage;
      if (!backgroundImage || args.assetId !== backgroundImage.assetId)
        return error('背景图片须为当前工程已导入的素材。');
      const { assetId: _assetId, ...parameters } = args;
      const patch = Object.keys(parameters).length
        ? fields<typeof backgroundImage>(parameters, {
            focalX: number(0, 1),
            focalY: number(0, 1),
            zoom: number(1, 2.5),
            dim: number(0, 1),
            blur: number(0, 1),
            drift: number(0, 1),
            beatZoom: number(0, 1),
            panParallax: number(0, 1),
          })
        : {};
      return { shaderId: 'image-backdrop', backgroundImage: { ...backgroundImage, ...patch } };
    }
    case 'patch_3d_camera': {
      if (state.shaderId !== 'custom-3d' || !state.custom3dScene) return error('当前没有可修改的 3D 舞台。');
      const camera = sanitizeCustom3DCameraPatch(args);
      if (!camera || !Object.keys(camera).length) return error('3D 镜头参数无效。');
      return { custom3dScene: { ...state.custom3dScene, camera: { ...state.custom3dScene.camera, ...camera } } };
    }
    case 'set_palette':
      return {
        palette: { ...state.palette, ...fields(args, { bg: color, c1: color, c2: color, c3: color, accent: color }) },
      };
    case 'set_aspect_ratio':
      return fields(args, { aspectRatio: oneOf(['16:9', '9:16', '1:1']) });
    case 'set_stage_params':
      return fields(args, {
        intensity: number(0.2, 1.6),
        speed: number(0.3, 2),
        exposure: number(-100, 100),
        vignette: number(0, 100),
        enableSoundRail: bool,
        safeAreaPreset: oneOf(MUSIC_VISUAL_SAFE_AREA_PRESETS),
      });
    case 'set_post_fx':
      return {
        postFx: {
          ...state.postFx,
          ...fields(args, {
            preset: oneOf(MUSIC_POST_FX_PRESET_IDS),
            bloom: number(0, 1),
            grain: number(0, 1),
            chromaticOnBeat: number(0, 1),
            cameraPunch: number(0, 1),
          }),
        },
      };
    case 'set_audio_fx': {
      const { preset, intensity, playbackRate } = fields<{
        preset: MusicStageParams['audioFxPreset'];
        intensity: number;
        playbackRate: number;
      }>(args, { preset: oneOf(MUSIC_AUDIO_FX_PRESET_IDS), intensity: number(0, 1), playbackRate: number(0.5, 1.5) });
      return {
        audioFxPreset: preset ?? state.audioFxPreset,
        audioFxIntensity: intensity ?? state.audioFxIntensity,
        playbackRate: playbackRate ?? state.playbackRate,
      };
    }
    case 'set_lyrics_style': {
      const { style, scale, offsetSec, enableLyricGuard } = fields<{
        style: MusicStageParams['lyricStyle'];
        scale: number;
        offsetSec: number;
        enableLyricGuard: boolean;
      }>(args, {
        style: oneOf(MUSIC_VISUAL_LYRIC_STYLES),
        scale: number(0.7, 1.6),
        offsetSec: number(-10, 10),
        enableLyricGuard: bool,
      });
      return {
        lyricStyle: style ?? state.lyricStyle,
        lyricScale: scale ?? state.lyricScale,
        lyricOffsetSec: offsetSec ?? state.lyricOffsetSec,
        enableLyricGuard: enableLyricGuard ?? state.enableLyricGuard,
      };
    }
    case 'set_cover_overlay': {
      const patch = fields<MusicStageParams['cover']>(args, {
        enabled: bool,
        style: oneOf(MUSIC_COVER_STYLES),
        placementMode: oneOf(['manual', 'auto-ai']),
        anchor: oneOf(MUSIC_COVER_ANCHORS),
        scale: number(0.65, 1.35),
      });
      if (patch.enabled && !state.cover.dataUrl) return error('请先导入本地封面。');
      return { cover: { ...state.cover, ...patch } };
    }
    case 'set_storyboard': {
      const current = state.storyboard ?? DEFAULT_MUSIC_STORYBOARD;
      if (!shape(args, { enabled: bool, transition: oneOf(MUSIC_TRANSITION_STYLES), sections: Array.isArray }))
        return error('无效分镜参数。');
      const sections = args.sections === undefined ? current.sections : readStoryboard(args.sections);
      return {
        storyboard: {
          ...current,
          enabled: typeof args.enabled === 'boolean' ? args.enabled : current.enabled,
          sections: args.transition
            ? sections.map((row) => ({ ...row, transition: args.transition as MusicStoryboardSection['transition'] }))
            : sections,
        },
      };
    }
    default:
      return error('未注册的舞台工具。');
  }
};

export interface StageCompile {
  imageAsset?: (id: string) => Promise<NonNullable<MusicStageParams['backgroundImage']>>;
  shader: (source: string) => ShaderCompileResult;
  scene: (state: MusicStageParams) => Promise<ShaderCompileResult>;
}

/**
 * 应用已验证的工具。失败项只产出可读诊断，草稿由整轮编排器统一决定是否提交。
 */
export const reviewStageActions = async (
  output: DirectorModelOutput,
  state: MusicStageParams,
  compile: StageCompile,
  signal?: AbortSignal,
  intent: MusicVisualIntent = !state.shaderId ? 'create' : 'edit-inspiration'
): Promise<{ draft: MusicStageParams; diagnostics: DirectorReflectDiagnostic[]; trace: DirectorActionTraceRow[] }> => {
  let draft = state;
  const diagnostics: DirectorReflectDiagnostic[] = [];
  const trace: DirectorActionTraceRow[] = [];
  const blocked = (tool: string) =>
    intent !== 'edit-inspiration' && (tool === 'set_shader' || tool === 'set_visual_preset');
  let requestedPreset = false;
  let authored = false;
  const addDiagnostic = (problem: Omit<DirectorReflectDiagnostic, 'index'>): void => {
    diagnostics.push({ ...problem, index: diagnostics.length + 1 });
  };

  for (const rejected of output.rejectedActions ?? []) {
    const { artifactKey, detail, label } = rejected;
    if (blocked(rejected.tool)) {
      requestedPreset = true;
      trace.push({
        tool: rejected.tool,
        label: actionLabel(rejected.tool),
        status: 'rejected',
        detail: '原创请求不使用内置场景。',
      });
      continue;
    }
    const tool = artifactKey
      ? rejected.tool === MUSIC_SCENE_3D_FENCE
        ? 'set_custom_3d_scene'
        : 'set_custom_shader'
      : rejected.tool;
    trace.push({ tool, status: 'rejected', label: actionLabel(tool), detail });
    addDiagnostic({
      kind: artifactKey ? 'artifact-compile' : 'action-validation',
      tool: Object.hasOwn(labels, tool) ? tool : undefined,
      artifactKey,
      message: detail ?? label,
      repairSource: artifactKey ? output.artifacts?.[artifactKey]?.content.slice(0, 12_000) : undefined,
    });
  }

  const actions = output.actions.map((action) => ({ ...action }));
  for (const [key, artifact] of Object.entries(output.artifacts ?? {})) {
    const matching = actions.find(
      ({ tool }) => tool === (artifact.fence === MUSIC_SCENE_3D_FENCE ? 'set_custom_3d_scene' : 'set_custom_shader')
    );
    if (
      matching &&
      key === artifact.fence &&
      Object.keys(output.artifacts ?? {}).length === 1 &&
      !Object.hasOwn(output.artifacts ?? {}, String(matching.args.artifactKey))
    )
      matching.args = { ...matching.args, artifactKey: key };
    if (actions.some(({ args }) => args.artifactKey === key)) continue;
    if (artifact.fence === MUSIC_SCENE_3D_FENCE)
      actions.push({ tool: 'set_custom_3d_scene', args: { artifactKey: key } });
    if (artifact.fence === MUSIC_GLSL_FENCE) actions.push({ tool: 'set_custom_shader', args: { artifactKey: key } });
  }

  for (const action of actions) {
    signal?.throwIfAborted();
    const { tool, args } = action;
    if (blocked(tool)) {
      requestedPreset = true;
      trace.push({ tool, label: actionLabel(tool), status: 'rejected', detail: '原创请求不使用内置场景。' });
      continue;
    }
    const isShader = tool === 'set_custom_shader';
    const is3d = tool === 'set_custom_3d_scene';
    const defaultFence = isShader ? MUSIC_GLSL_FENCE : MUSIC_SCENE_3D_FENCE;
    const key =
      isShader || is3d
        ? typeof args.artifactKey === 'string'
          ? args.artifactKey
          : Object.keys(output.artifacts ?? {}).find((id) => output.artifacts?.[id]?.fence === defaultFence)
        : undefined;
    const artifact = key ? output.artifacts?.[key] : undefined;
    if (key && diagnostics.some(({ artifactKey }) => artifactKey === key)) continue;
    try {
      let patch: Partial<MusicStageParams>;
      if (isShader || is3d) {
        if (!artifact?.closed || artifact.fence !== defaultFence) error('缺少对应的闭合场景产物。');
        const source = artifact!.content.trim();
        if (isShader) {
          const invalid = validateMusicFragment(source);
          if (invalid) error(invalid);
          const result = compile.shader(source);
          if (!result.ok) error(result.error ?? 'GLSL 编译失败。');
          patch = { shaderId: 'custom', customFragmentShader: source };
        } else {
          const checked = sanitizeCustom3DScene(JSON.parse(source) as unknown);
          if (!checked.scene || checked.diagnostics.length)
            error(checked.diagnostics.join('；') || '缺少可渲染的几何体。');
          patch = { shaderId: 'custom-3d', custom3dScene: checked.scene!, camera3dPatch: undefined };
        }
      } else {
        const previousId = draft.backgroundImage?.assetId;
        const imageId = args.assetId;
        const needsImage =
          tool === 'set_background_image' &&
          typeof imageId === 'string' &&
          previousId !== imageId &&
          compile.imageAsset;
        const source = needsImage ? { ...draft, backgroundImage: await needsImage(imageId) } : draft;
        patch = pureAction(source, action);
      }
      const providesVisual = is3d || isShader || tool === 'set_background_image';
      const candidate = reduceStage(draft, patch);
      if (is3d || tool === 'patch_3d_camera') {
        const result = await compile.scene(candidate);
        if (!result.ok) error(result.error ?? '3D 试绘失败。');
      }
      signal?.throwIfAborted();
      if (providesVisual) authored = true;
      const changed = JSON.stringify(candidate) !== JSON.stringify(draft);
      trace.push({
        tool,
        status: changed ? 'applied' : 'skipped',
        label: actionLabel(tool),
        detail: changed ? undefined : '与当前场景一致',
      });
      draft = candidate;
    } catch (reason) {
      signal?.throwIfAborted();
      const message = reason instanceof Error ? reason.message : '场景操作失败。';
      trace.push({ tool, status: 'rejected', label: actionLabel(tool), detail: message });
      addDiagnostic({
        kind: is3d || isShader ? 'artifact-compile' : 'action-validation',
        tool,
        artifactKey: key,
        message,
        repairSource: artifact?.content.slice(0, 12_000),
      });
    }
  }
  if ((intent === 'create' || requestedPreset) && !authored && !diagnostics.some((item) => item.artifactKey)) {
    const message =
      '请根据用户构想现场创作，返回一个完整的 glsl 或 scene-3d 围栏，标注 key=visual。仅返回产物，宿主会自动应用。';
    trace.push({ tool: 'visual', status: 'rejected', label: '缺少原创画面', detail: message });
    addDiagnostic({ kind: 'artifact-compile', artifactKey: 'visual', message });
  }
  if (output.truncated && !diagnostics.length) addDiagnostic({ kind: 'artifact-compile', message: '模型输出被截断。' });
  return { draft, diagnostics, trace };
};
