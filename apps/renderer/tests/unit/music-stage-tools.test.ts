import { expect, it, rs } from '@rstest/core';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, MUSIC_VISUAL_FLAGSHIPS } from '@prismreel/shared';
import type { Custom3DSceneSpec, DirectorSessionCall } from '@prismreel/shared';

import { createDefaultStageParams } from '../../src/data/music-inspirations';
import { computeAudioFxDspParameters, resolveAudioFxState } from '../../src/engine/audio/audio-fx-graph';
import {
  applySectionPatchToScene,
  buildRuleBasedStoryboard,
  createStoryboardEvaluator,
} from '../../src/engine/storyboard/storyboard-engine';
import { createPostFxForPreset, isPostFxActive, resolvePostFxConfig } from '../../src/engine/webgl/post-fx';
import type { MusicStageParams, MusicToolSetup } from '../../src/types';
import {
  describeStoryboardStage,
  formatAssetDisplayName,
} from '../../src/views/music-visual/domain/music-stage-controls';
import { createMusicToolExecutor } from '../../src/views/music-visual/domain/music-tool-executor';
import { toVisualScene } from '../../src/views/music-visual/domain/scene-reducer';

const aurora = createDefaultStageParams({ title: '极光', aspectRatio: '16:9' });
const photo = (assetId: string): NonNullable<MusicStageParams['backgroundImage']> => ({
  ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  assetId,
  fileName: assetId + '.png',
  url: 'blob:private',
  width: 1280,
  height: 720,
});
const photoStage: MusicStageParams = { ...aurora, shaderId: 'image-backdrop', backgroundImage: photo('A') };
const scene: Custom3DSceneSpec = { camera: { fov: 44 }, nodes: [{ id: '舞台', kind: 'box' }] };
const custom: MusicStageParams = { ...aurora, shaderId: 'custom-3d', custom3dScene: scene };

const setup = (base: MusicStageParams, options: Partial<MusicToolSetup> = {}) => {
  const probe = rs.fn<MusicToolSetup['compile']['scene']>().mockResolvedValue({ ok: true });
  const edit = createMusicToolExecutor({
    base,
    images: [],
    context: { imageAssets: [photo('A'), photo('B'), photo('C')] },
    compile: { shader: () => ({ ok: true }), scene: probe, imageAsset: async (id) => photo(id) },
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

it('全场景可直接调用 set_builtin_stage 切换内置舞台，无需 replaceCurrentImage 锁，同时校验合法名单', async () => {
  const { edit } = setup(photoStage);
  const rejected = await edit.execute(
    ['moon-tide', 'custom-3d', 'image-backdrop'].map((shaderId) => call('set_builtin_stage', { shaderId }))
  );
  expect(rejected.every((result) => !result.ok)).toBe(true);
  expect(edit.draft).toBe(photoStage);
  const [selected] = await edit.execute([call('set_builtin_stage', preset)]);
  expect(selected?.ok).toBe(true);
  expect(edit.draft).toMatchObject({ ...preset, palette: MUSIC_VISUAL_FLAGSHIPS['starry-piano-3d'].palette });
  expect(edit.draft.backgroundImage).toBeUndefined();
});

it('ISSUE-002 闭环：空舞台一步 set_storyboard 完成三图循环轮播，自动兜底主舞台且不被 scene-reducer 误杀', async () => {
  const empty = createDefaultStageParams({
    title: '三图轮播',
    prompt: '这三张图片轮播作为场景的背景',
    aspectRatio: '16:9',
  });
  const { edit } = setup(empty, {
    images: [
      { assetId: 'A', name: 'A.png', role: 'auto' },
      { assetId: 'B', name: 'B.png', role: 'auto' },
      { assetId: 'C', name: 'C.png', role: 'auto' },
    ],
  });
  const [res] = await edit.execute([
    call('set_storyboard', {
      enabled: true,
      loop: true,
      transition: 'crossfade',
      sections: [
        { id: 's1', label: '图1', startSec: 0, endSec: 4, visual: { type: 'image', assetId: 'A', fitMode: 'contain' } },
        { id: 's2', label: '图2', startSec: 4, endSec: 8, visual: { type: 'image', assetId: 'B', fitMode: 'contain' } },
        {
          id: 's3',
          label: '图3',
          startSec: 8,
          endSec: 12,
          visual: { type: 'image', assetId: 'C', fitMode: 'contain' },
        },
      ],
    }),
  ]);
  expect(res?.ok).toBe(true);
  expect(edit.canCommit).toBe(true);
  expect(edit.draft.shaderId).toBe('image-backdrop');
  expect(edit.draft.backgroundImage?.assetId).toBe('A');
  expect(edit.draft.storyboard?.enabled).toBe(true);
  expect(edit.draft.storyboard?.loop).toBe(true);
  expect(edit.draft.storyboard?.imageAssets?.map((i) => i.assetId)).toEqual(['A', 'B', 'C']);

  // 真实求值采样：1s→A, 5s→B, 9s→C, 13s→A（循环回绕）
  const evalAt = createStoryboardEvaluator(toVisualScene(edit.draft));
  expect(evalAt(1).activeScene.backgroundImage?.assetId).toBe('A');
  expect(evalAt(5).activeScene.backgroundImage?.assetId).toBe('B');
  expect(evalAt(9).activeScene.backgroundImage?.assetId).toBe('C');
  expect(evalAt(13).activeScene.backgroundImage?.assetId).toBe('A');

  // 诚实回执：如实写出素材顺序与循环周期；UUID 长文件名自动展示简洁标签或缩略形式
  const summary = describeStoryboardStage(edit.draft.storyboard);
  expect(summary).toContain('循环分镜');
  expect(summary).toContain('A.png → B.png → C.png');
  expect(summary).toContain('12s');
  expect(formatAssetDisplayName('1b95bf03-cbb9-4448-963d-b039f53cf3db.png', '图1')).toBe('图1');
  expect(formatAssetDisplayName('1b95bf03-cbb9-4448-963d-b039f53cf3db.png')).toBe('1b95bf…f3db.png');
  expect(edit.trace[0]?.detail).toBe('3 段 · 12s 循环');
});

it('分镜校验区间、参考图保护与参数范围，失败时保留上一份合法分镜', async () => {
  const { edit } = setup(aurora, { images: [{ assetId: 'B', name: 'B.png', role: 'reference' }] });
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
  const [read] = await edit.execute([call('inspect_stage', { parts: ['storyboard'] })]);
  expect(read?.data?.storyboard).toMatchObject({ enabled: true, loop: false });

  const saved = edit.draft;
  const results = await edit.execute([
    call('set_storyboard', { sections: [intro, { ...intro, id: 'b', startSec: 3, endSec: 7 }] }),
    call('set_storyboard', { sections: [{ ...intro, kind: 'unknown' }] }),
    call('set_storyboard', { sections: [{ ...intro, patch: { speed: 9 } }] }),
    // 参考图保护：不允许在分镜中把 role='reference' 的 B 设为图片段
    call('set_storyboard', {
      sections: [{ id: 'ref', label: '参考', startSec: 0, endSec: 4, visual: { type: 'image', assetId: 'B' } }],
    }),
    // 跨工程未知素材编号拒绝
    call('set_storyboard', {
      sections: [{ id: 'bad', label: '越界', startSec: 0, endSec: 4, visual: { type: 'image', assetId: 'UNKNOWN' } }],
    }),
  ]);
  expect(results.every((result) => !result.ok)).toBe(true);
  expect(edit.draft).toBe(saved);
  expect(edit.canCommit).toBe(true);
});

it('三维场景先校验结构再试绘完整草稿，支持直接新建或推倒重做而无需强卡 inspect_stage', async () => {
  const { edit, probe } = setup(custom);
  const invalid = await edit.execute([
    call('set_custom_3d_scene', { scene: JSON.stringify(scene) }),
    call('set_custom_3d_scene', { scene: { nodes: [] } }),
    call('set_custom_3d_scene', { scene: { ...scene, camera: { fov: 1000 } } }),
  ]);
  expect(invalid.every((result) => !result.ok)).toBe(true);
  expect(probe).not.toHaveBeenCalled();

  const next = { ...scene, nodes: [{ id: 'new-sphere', kind: 'sphere' }] };
  probe.mockResolvedValueOnce({ ok: false, error: '场景试绘失败' });
  const [, failed] = await edit.execute([hideProgress(), call('set_custom_3d_scene', { scene: next })]);
  expect(failed).toMatchObject({ ok: false, error: '场景试绘失败' });
  expect(edit.draft).toEqual({ ...custom, foreground: { progress: false } });

  const [valid] = await edit.execute([call('set_custom_3d_scene', { scene: next })]);
  expect(valid?.ok).toBe(true);
  expect(edit.draft).toMatchObject({ shaderId: 'custom-3d', custom3dScene: next, foreground: { progress: false } });
  expect(probe).toHaveBeenCalledTimes(2);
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
  const [moved] = await edit.execute([move()]);
  expect(moved?.data?.changed).toEqual(['camera']);
  expect(edit.draft).toEqual({ ...custom, custom3dScene: { ...scene, camera: { fov: 60 } } });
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
  const invalid = await edit.execute([
    call('set_stage_params', { exposure: 31 }),
    call('set_audio_fx', { playbackRate: 1.8 }),
    call('set_storyboard', { enabled: true }),
  ]);
  expect(invalid.every((r) => !r.ok)).toBe(true);

  // 开放声场：自由组合 1.15x 加速 + 10s 环绕 + 雨声 + 人声 EQ，再通过 inspect_stage('audio') 完整回读
  const openRes = await edit.execute([
    call('set_audio_fx', {
      preset: '8d-orbit',
      playbackRate: 1.15,
      patch: {
        spatial: { periodSec: 10 },
        eq: { add: [{ id: 'vocal', type: 'peaking', freqHz: 3200, gainDb: 2, q: 1.2 }] },
        ambience: {
          add: [
            {
              id: 'rain',
              kind: 'rain-window',
              levelDb: -26,
              lowCutHz: 180,
              highCutHz: 9000,
              stereoWidth: 0.9,
              seed: 7,
            },
          ],
        },
      },
    }),
    call('inspect_stage', { parts: ['audio'] }),
  ]);
  expect(openRes.every((r) => r.ok)).toBe(true);
  expect(edit.draft.playbackRate).toBe(1.15);
  expect(edit.draft.audioDsp?.spatial.periodSec).toBe(10);
  expect(edit.draft.audioDsp?.eq.some((b) => b.id === 'vocal')).toBe(true);
  expect(edit.draft.audioDsp?.ambience.some((a) => a.id === 'rain')).toBe(true);
  const inspectedAudio = (openRes[1]?.data as Record<string, unknown>)?.audio as Record<string, unknown>;
  expect(inspectedAudio?.isIdentityBypass).toBe(false);
  expect((inspectedAudio?.telemetry as Record<string, unknown>)?.status).toBe('unmeasured');
});

it('手动锚点覆盖旧的智能位置，同轮隐藏声场光轨与开启 8D 不依赖顺序', async () => {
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

  const calls = [
    call('set_foreground_visibility', { spatialRail: false }),
    call('set_audio_fx', { preset: '8d-orbit' }),
  ];
  for (const batch of [calls, [...calls].reverse()]) {
    const { edit: sub } = setup(aurora);
    await sub.execute(batch);
    expect(sub.draft).toMatchObject({ audioFxPreset: '8d-orbit', foreground: { spatialRail: false } });
  }
});

it('旧分镜指定了别的主体时切换主舞台会暂停旧分镜，纯节奏分镜保留', async () => {
  const { edit } = setup(aurora);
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
  const old = setup({
    ...edit.draft,
    storyboard: { ...board, sections: [{ ...section, scenePatch: { shaderId: 'prism-aurora' } }] },
  }).edit;
  await old.execute([call('set_builtin_stage', preset)]);
  expect(old.draft.storyboard?.enabled).toBe(false);
  expect(createStoryboardEvaluator(toVisualScene(old.draft))(1).activeScene.shaderId).toBe(preset.shaderId);

  await edit.execute([call('set_builtin_stage', preset)]);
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

it('程序化 3D 工具支持新建、受控纹理槽校验、版本化参数与源码局部修改及 script 相机保护', async () => {
  const { edit } = setup(aurora, {
    images: [
      { assetId: 'img-cover', name: 'cover.png', role: 'auto' },
      { assetId: 'img-ref', name: 'ref.png', role: 'reference' },
    ],
    context: {
      imageAssets: [photo('img-cover'), photo('img-ref')],
    },
  });

  const code = [
    'function build(api) {',
    "  const tex = api.useTextureSlot('cover');",
    '  const g = api.createSphereGeometry({ radius: 1 });',
    '  const m = api.createStandardMaterial({ map: tex });',
    "  api.addMesh({ id: 'orb', geometry: g, material: m });",
    '  return { update(frame) { api.setTransform("orb", { rotation: [0, frame.time, 0] }); } };',
    '}',
  ].join('\n');

  // 1. 严禁把 role="reference" 图片绑定到 3D 纹理槽
  const refBlocked = await edit.execute([
    call('set_custom_3d_scene', {
      code,
      textureSlots: { cover: 'img-ref' },
    }),
  ]);
  expect(refBlocked[0]?.ok).toBe(false);
  expect(refBlocked[0]?.error).toMatch(/参考图/);

  // 2. 使用合法素材槽创建程序化 3D 作品，清除旧 JSON 载荷
  const created = await edit.execute([
    call('set_custom_3d_scene', {
      code,
      seed: 17,
      parameters: { strandLength: { type: 'number', value: 1.0, min: 0.4, max: 2.5 } },
      textureSlots: { cover: 'img-cover' },
      cameraControl: 'host',
    }),
  ]);
  expect(created[0]?.ok).toBe(true);
  expect(edit.draft.shaderId).toBe('custom-3d');
  expect(edit.draft.custom3dScene).toBeUndefined();
  const rev1 = edit.draft.custom3dProgram!.digest;

  // 3. 按行范围 inspect_stage 回读源码与参数
  const inspected = await edit.execute([call('inspect_stage', { parts: ['scene3d'], lineStart: 2, lineEnd: 4 })]);
  expect(inspected[0]?.ok).toBe(true);
  const scene3dData = (inspected[0]?.data as Record<string, unknown>)?.scene3d as Record<string, unknown>;
  expect(scene3dData?.revision).toBe(rev1);
  expect(scene3dData?.lineRange).toEqual([2, 4]);
  expect(String(scene3dData?.code)).toContain("useTextureSlot('cover')");

  // 4. 版本化局部参数微调保留源码与纹理槽不变，且 host 模式支持 patch_3d_camera
  const patched = await edit.execute([
    call('set_custom_3d_scene', {
      baseRevision: rev1,
      patch: { parameters: { strandLength: 1.4 } },
    }),
    call('patch_3d_camera', { position: [0, 2, 7], fov: 38 }),
  ]);
  expect(patched.every((r) => r.ok)).toBe(true);
  expect(edit.draft.custom3dProgram!.parameters.strandLength!.value).toBe(1.4);
  expect(edit.draft.custom3dProgram!.code).toBe(code);
  expect(edit.draft.camera3dPatch?.fov).toBe(38);

  // 5. 切换为 script 相机控制权后，patch_3d_camera 必须明确拒绝而非谎报成功
  const rev2 = edit.draft.custom3dProgram!.digest;
  const toScript = await edit.execute([
    call('set_custom_3d_scene', {
      baseRevision: rev2,
      patch: { cameraControl: 'script' },
    }),
    call('patch_3d_camera', { fov: 50 }),
  ]);
  expect(toScript[0]?.ok).toBe(true);
  expect(toScript[1]?.ok).toBe(false);
  expect(toScript[1]?.error).toMatch(/cameraControl="script"/);
});
