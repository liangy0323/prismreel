import { expect, it, rs } from '@rstest/core';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, MUSIC_VISUAL_FLAGSHIPS } from '@prismreel/shared';
import type { Custom3DSceneSpec, DirectorSessionCall } from '@prismreel/shared';
import { createDefaultStageParams } from '../../src/data/music-inspirations';
import type { MusicStageParams, MusicToolSetup } from '../../src/types';
import { createPostFxForPreset, isPostFxActive, resolvePostFxConfig } from '../../src/engine/webgl/post-fx';
import { resolveAudioFxState, computeAudioFxDspParameters } from '../../src/engine/audio/audio-fx-graph';
import {
  applySectionPatchToScene,
  buildRuleBasedStoryboard,
  createStoryboardEvaluator,
} from '../../src/engine/storyboard/storyboard-engine';
import { toVisualScene } from '../../src/views/music-visual/domain/scene-reducer';
import { createMusicToolExecutor } from '../../src/views/music-visual/domain/music-tool-executor';

const aurora = createDefaultStageParams({ title: '极光', aspectRatio: '16:9' });
const photo: MusicStageParams = {
  ...aurora,
  shaderId: 'image-backdrop',
  backgroundImage: {
    ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
    assetId: 'A',
    fileName: 'A.png',
    url: 'blob:private',
    width: 796,
    height: 796,
  },
};
const scene: Custom3DSceneSpec = { camera: { fov: 44 }, nodes: [{ id: '舞台', kind: 'box' }] };
const custom: MusicStageParams = { ...aurora, shaderId: 'custom-3d', custom3dScene: scene };
const setup = (base: MusicStageParams, options: Partial<MusicToolSetup> = {}) => {
  const probe = rs.fn<MusicToolSetup['compile']['scene']>().mockResolvedValue({ ok: true });
  const edit = createMusicToolExecutor({
    base,
    images: [],
    context: {},
    compile: { shader: () => ({ ok: true }), scene: probe },
    signal: new AbortController().signal,
    ...options,
  });
  return { edit, probe };
};
const call = (tool: string, args: Record<string, unknown>): DirectorSessionCall => ({
  tool,
  args,
  callId: crypto.randomUUID(),
});
const preset = { shaderId: 'starry-piano-3d' };
const hideProgress = () => call('set_foreground_visibility', { progress: false });

it.each([aurora, custom])('在 $shaderId 上移除进度条只改变前景，不替换舞台或重绘三维场景', async (base) => {
  const { edit, probe } = setup(base);
  const [hidden] = await edit.execute([hideProgress()]);
  expect(hidden?.data?.changed).toEqual(['foreground.progress']);
  expect(hidden?.data?.stage).toMatchObject({ mode: base.shaderId, foreground: { progress: { visible: false } } });
  expect(edit.draft).toEqual({ ...base, foreground: { progress: false } });
  expect(edit.canCommit).toBe(true);
  const [restored] = await edit.execute([call('set_foreground_visibility', { progress: true })]);
  expect(restored?.data?.changed).toEqual(['foreground.progress']);
  expect(edit.canCommit).toBe(false);
  expect(probe).not.toHaveBeenCalled();
});

it('只有开放内置选择的工程能切换旗舰，校验可选名单并沿用旗舰定稿色板', async () => {
  const original = setup(aurora).edit;
  const [blocked] = await original.execute([call('set_shader', preset)]);
  expect(blocked?.ok).toBe(false);
  expect(original.canCommit).toBe(false);
  const { edit } = setup(aurora, { allowPresets: true });
  const rejected = await edit.execute(
    ['moon-tide', 'custom-3d', 'image-backdrop'].map((shaderId) => call('set_shader', { shaderId }))
  );
  expect(rejected.every((result) => !result.ok)).toBe(true);
  expect(edit.draft).toBe(aurora);
  const [selected] = await edit.execute([call('set_shader', preset)]);
  expect(selected?.ok).toBe(true);
  expect(edit.draft).toMatchObject({ ...preset, palette: MUSIC_VISUAL_FLAGSHIPS['starry-piano-3d'].palette });
});

it.each([
  { tool: 'set_shader', args: preset, mode: preset.shaderId },
  { tool: 'set_custom_3d_scene', args: { scene }, mode: 'custom-3d' },
])('$tool 替换已有底图需要明确授权，也不能覆盖本轮手选背景', async ({ tool, args, mode }) => {
  const { edit } = setup(photo, { allowPresets: true });
  const invalid = await edit.execute([call(tool, args), call(tool, { ...args, replaceCurrentImage: 'true' })]);
  expect(invalid.every((result) => !result.ok)).toBe(true);
  expect(edit.draft).toBe(photo);
  const replace = () => call(tool, { ...args, replaceCurrentImage: true });
  const [switched] = await edit.execute([replace()]);
  expect(switched?.ok).toBe(true);
  expect(edit.draft.shaderId).toBe(mode);
  expect(edit.draft.backgroundImage).toBeUndefined();
  expect(edit.canCommit).toBe(true);
  const pinned = setup(photo, {
    allowPresets: true,
    images: [{ assetId: 'A', name: 'A.png', role: 'background' }],
  }).edit;
  const [blocked] = await pinned.execute([replace()]);
  expect(blocked?.ok).toBe(false);
  expect(pinned.draft).toBe(photo);
});

it('分镜沿用区间、分类和参数校验，失败时保留上一份合法分镜', async () => {
  const { edit } = setup(aurora);
  const intro = {
    id: 'a',
    kind: 'intro',
    label: '前奏',
    startSec: 0,
    endSec: 4,
    transition: 'crossfade',
    patch: { speed: 0.7 },
  };
  const [ok] = await edit.execute([call('set_storyboard', { enabled: true, sections: [intro] })]);
  expect(ok?.data?.changed).toEqual(['storyboard']);
  expect(edit.draft.storyboard).toMatchObject({ enabled: true, sections: [{ id: 'a', scenePatch: intro.patch }] });
  const [read] = await edit.execute([call('inspect_stage', { parts: ['storyboard'] })]);
  expect(read?.data?.sections).toMatchObject([intro]);
  const saved = edit.draft;
  const results = await edit.execute([
    call('set_storyboard', { sections: [intro, { ...intro, id: 'b', startSec: 3, endSec: 7 }] }),
    call('set_storyboard', { sections: [{ ...intro, kind: 'unknown' }] }),
    call('set_storyboard', { sections: [{ ...intro, patch: { speed: 9 } }] }),
  ]);
  expect(results.every((result) => !result.ok)).toBe(true);
  expect(edit.draft).toBe(saved);
  expect(edit.canCommit).toBe(true);
});

it('三维场景先校验 JSON 和节点，再试绘完整草稿，失败不影响已通过的前景调整', async () => {
  const { edit, probe } = setup(aurora);
  const invalid = await edit.execute([
    call('set_custom_3d_scene', { scene: JSON.stringify(scene) }),
    call('set_custom_3d_scene', { scene: { nodes: [] } }),
    call('set_custom_3d_scene', { scene: { ...scene, camera: { fov: 1000 } } }),
  ]);
  expect(invalid.every((result) => !result.ok)).toBe(true);
  expect(probe).not.toHaveBeenCalled();
  probe.mockResolvedValueOnce({ ok: false, error: '场景试绘失败' });
  const create = () => call('set_custom_3d_scene', { scene });
  const [, failed] = await edit.execute([hideProgress(), create()]);
  expect(failed).toMatchObject({ ok: false, error: '场景试绘失败' });
  expect(edit.draft).toEqual({ ...aurora, foreground: { progress: false } });
  const [valid] = await edit.execute([create()]);
  expect(valid?.ok).toBe(true);
  expect(edit.draft).toMatchObject({ shaderId: 'custom-3d', custom3dScene: scene, foreground: { progress: false } });
  expect(probe).toHaveBeenCalledTimes(2);
  expect(probe).toHaveBeenLastCalledWith(edit.draft);
});

it('覆盖已有三维场景前必须先收到完整场景，不能与读取操作在同一批重写', async () => {
  const { edit, probe } = setup(custom);
  const next = { ...scene, nodes: [{ kind: 'sphere' }] };
  const replace = () => call('set_custom_3d_scene', { scene: next });
  const [blocked, inspected, early] = await edit.execute([
    replace(),
    call('inspect_stage', { parts: ['scene3d'] }),
    replace(),
  ]);
  expect(blocked?.ok).toBe(false);
  expect(inspected?.data?.scene3d).toEqual(scene);
  expect(early?.ok).toBe(false);
  expect(edit.draft).toBe(custom);
  expect(probe).not.toHaveBeenCalled();
  const [applied] = await edit.execute([replace()]);
  expect(applied?.data?.changed).toEqual(['custom3dScene']);
  const [stale] = await edit.execute([call('set_custom_3d_scene', { scene })]);
  expect(stale?.ok).toBe(false);
  expect(edit.draft.custom3dScene).toEqual(next);
  expect(probe).toHaveBeenCalledTimes(1);
});

it('镜头局部修改不需重写几何体，非法参数与试绘失败均不提交', async () => {
  const { edit, probe } = setup(custom);
  const [invalid] = await edit.execute([call('patch_3d_camera', { fov: 'wide' })]);
  expect(invalid?.ok).toBe(false);
  expect(probe).not.toHaveBeenCalled();
  const move = () => call('patch_3d_camera', { fov: 60 });
  probe.mockResolvedValueOnce({ ok: false, error: '镜头试绘失败' });
  const [failed] = await edit.execute([move()]);
  expect(failed).toMatchObject({ ok: false, error: '镜头试绘失败' });
  expect(edit.draft).toBe(custom);
  expect(edit.canCommit).toBe(false);
  const [moved] = await edit.execute([move()]);
  expect(moved?.data?.changed).toEqual(['camera']);
  expect(edit.draft).toEqual({ ...custom, custom3dScene: { ...scene, camera: { fov: 60 } } });
  expect(probe).toHaveBeenCalledTimes(2);
  expect(probe).toHaveBeenLastCalledWith(edit.draft);
});

it('自动分镜在副歌沿用原创三维场景的镜头，不追加跟拍和闪切', () => {
  const base = toVisualScene(custom);
  const storyboard = buildRuleBasedStoryboard(base, [
    { id: '1', kind: 'chorus', label: '副歌', startSec: 0, endSec: 12, avgEnergy: 1, peakBass: 1 },
  ]);
  const section = storyboard.sections[0]!;
  expect(section.transition).toBe('crossfade');
  expect(section.scenePatch.camera3dPatch?.motion).toBeUndefined();
  expect(section.scenePatch.shaderId).toBe('custom-3d');
});

it('全局后期忽略历史跟拍参数，导演不能通过旧字段重新开启', async () => {
  const postFx = { ...createPostFxForPreset('cinema'), bloom: 0, grain: 0 };
  const legacy = { ...postFx, cameraPunch: 1, chromaticOnBeat: 1 };
  expect(resolvePostFxConfig(legacy)).toEqual(postFx);
  expect(isPostFxActive(legacy)).toBe(false);
  const { edit } = setup({ ...aurora, postFx });
  const results = await edit.execute([
    call('set_post_fx', { cameraPunch: 1 }),
    call('set_post_fx', { chromaticOnBeat: 1 }),
  ]);
  expect(results.every((result) => !result.ok)).toBe(true);
  expect(edit.draft.postFx).toEqual(postFx);
});

it('切换后期与声场按预设初始化，显式值优先且引擎实际启用', async () => {
  const { edit } = setup({ ...aurora, postFx: createPostFxForPreset('clean'), audioFxIntensity: 0, playbackRate: 1 });
  await edit.execute([
    call('set_post_fx', { preset: 'cinema', grain: 0.2 }),
    call('set_audio_fx', { preset: 'slowed-reverb' }),
  ]);
  expect(edit.draft.postFx).toEqual({ ...createPostFxForPreset('cinema'), grain: 0.2 });
  expect(isPostFxActive(edit.draft.postFx)).toBe(true);
  const audio = () =>
    computeAudioFxDspParameters(
      resolveAudioFxState({
        preset: edit.draft.audioFxPreset,
        intensity: edit.draft.audioFxIntensity,
        playbackRate: edit.draft.playbackRate,
      })
    );
  expect(audio().effectivePlaybackRate).toBe(0.86);
  expect(audio().wetGain).toBeGreaterThan(0);
  await edit.execute([call('set_post_fx', { preset: 'cinema', bloom: 0.45 }), call('set_audio_fx', { preset: 'off' })]);
  expect(edit.draft.postFx.grain).toBe(0.2);
  expect(edit.draft).toMatchObject({ audioFxIntensity: 0, playbackRate: 1 });
  expect(audio().effectivePlaybackRate).toBe(1);
  expect(audio().wetGain).toBe(0);
  const invalid = await edit.execute([
    call('set_stage_params', { exposure: 31 }),
    call('set_audio_fx', { playbackRate: 1.4 }),
    call('set_storyboard', { enabled: true }),
  ]);
  expect(invalid.every((r) => !r.ok)).toBe(true);
});

it('手动锚点覆盖旧的智能位置，验证最终渲染坐标', async () => {
  const { edit } = setup({
    ...aurora,
    cover: { ...aurora.cover, enabled: true, position: { xRatio: 0.28, yRatio: 0.56 } },
  });
  await edit.execute([call('set_cover_overlay', { anchor: 'top-right' })]);
  expect(edit.draft.cover.placementMode).toBe('manual');
  expect(edit.draft.cover.position).toBeUndefined();
  const placement = toVisualScene(edit.draft).cover!.placement;
  expect(placement.xRatio).toBeGreaterThan(0.5);
  expect(placement.yRatio).toBeLessThan(0.5);
});

it('同轮隐藏声场光轨与开启 8D 不依赖工具顺序', async () => {
  const calls = [
    call('set_foreground_visibility', { spatialRail: false }),
    call('set_audio_fx', { preset: '8d-orbit' }),
  ];
  for (const batch of [calls, [...calls].reverse()]) {
    const { edit } = setup(aurora);
    await edit.execute(batch);
    expect(edit.draft).toMatchObject({ audioFxPreset: '8d-orbit', foreground: { spatialRail: false } });
  }
});

it('旧分镜不能盖住切换后的主舞台，纯节奏分镜保留', async () => {
  const { edit } = setup(aurora, { allowPresets: true });
  await edit.execute([
    call('set_storyboard', {
      enabled: true,
      sections: [
        {
          id: 'a',
          label: '前奏',
          kind: 'intro',
          startSec: 0,
          endSec: 3,
          transition: 'crossfade',
          patch: { speed: 0.9 },
        },
      ],
    }),
  ]);
  const board = edit.draft.storyboard!;
  const section = board.sections[0]!;
  const old = setup(
    { ...edit.draft, storyboard: { ...board, sections: [{ ...section, scenePatch: { shaderId: 'prism-aurora' } }] } },
    { allowPresets: true }
  ).edit;
  await old.execute([call('set_shader', preset)]);
  expect(old.draft.storyboard?.enabled).toBe(false);
  expect(createStoryboardEvaluator(toVisualScene(old.draft))(1).activeScene.shaderId).toBe(preset.shaderId);
  expect(old.draft.storyboard?.sections.length).toBe(1);
  await edit.execute([call('set_shader', preset)]);
  expect(edit.draft.storyboard?.enabled).toBe(true);
  const view = applySectionPatchToScene(toVisualScene(edit.draft), section.scenePatch);
  expect(view).toMatchObject({ ...preset, speed: 0.9 });
});

it('频谱、空间游标和实际音效三个开关互相独立，纯净预设接受显式归零', async () => {
  const { edit } = setup(aurora);
  const results = await edit.execute([
    call('set_foreground_visibility', { spectrum: true, spatialRail: false }),
    call('set_audio_fx', { preset: '8d-orbit', playbackRate: 1 }),
    call('set_post_fx', { preset: 'clean', grain: 0, bloom: 0 }),
  ]);
  expect(results.every((r) => r.ok)).toBe(true);
  expect(edit.draft).toMatchObject({
    enableSoundRail: true,
    foreground: { spatialRail: false },
    audioFxPreset: '8d-orbit',
    postFx: createPostFxForPreset('clean'),
  });
  expect(toVisualScene(edit.draft).foregroundMode).toBe('sound-rail');
});
