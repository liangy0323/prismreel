import { expect, it } from '@rstest/core';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prismreel/shared';
import type { DirectorModelOutput } from '@prismreel/shared';
import { createDefaultStageParams } from '../../src/data/music-inspirations';
import { applySectionPatchToScene } from '../../src/engine/storyboard/storyboard-engine';
import { hasVisibleScene } from '../../src/engine/three/three-scene-renderer';
import { reviewStageActions } from '../../src/views/music-visual/domain/action-executor';
import { compileMusicDirection } from '../../src/views/music-visual/domain/music-direction';
import { toVisualScene } from '../../src/views/music-visual/domain/scene-reducer';

const base = createDefaultStageParams({ title: '原图', prompt: '创作', aspectRatio: '16:9' });
const source = '#version 300 es\nprecision highp float;\nout vec4 outColor;\nvoid main(){outColor=vec4(0.,0.,1.,1.);}';
const image = {
  ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  assetId: 'attached',
  fileName: 'photo.png',
  url: 'blob:test',
  width: 796,
  height: 796,
};
const stage = { ...base, shaderId: 'image-backdrop' as const, backgroundImage: image };
const compile = {
  imageAsset: async (id: string) => ({ ...image, assetId: id }),
  shader: () => ({ ok: true }),
  scene: async () => ({ ok: true }),
};
const setPhoto = { tool: 'set_background_image', args: { assetId: image.assetId, fitMode: 'contain' } };
const shader = { tool: 'set_custom_shader', args: { artifactKey: 'fx' } };
const binding = { assetId: 'attached', name: 'photo.png', role: 'auto' as const };
const combine = () => compileMusicDirection({ visual: 'overlay', photos: ['background'] }, base, [binding]);
const output: DirectorModelOutput = {
  replyText: '请确认',
  actions: [],
  artifacts: { fx: { fence: 'glsl', closed: true, meta: 'key=fx', content: source } },
};

it('规划已要求图片或光效时从唯一附件取得底图，保留明确的参考用途和冲突限制', () => {
  for (const visual of ['image', 'overlay']) {
    expect(compileMusicDirection({ visual }, base, [binding]).background?.assetId).toBe(binding.assetId);
    expect(() => compileMusicDirection({ visual }, base, [{ ...binding, role: 'reference' }])).toThrow(/参考图/);
    expect(() => compileMusicDirection({ visual }, stage, [{ ...binding, assetId: 'other' }])).toThrow(/背景/);
  }
  const reference = compileMusicDirection({ visual: 'shader', photos: ['reference'] }, base, [binding]);
  expect(reference.background).toBeUndefined();
  expect(reference.plan.visual).toBe('shader');
});

it('指定本轮素材时，缺失、乱序或错误的模型指派都不能挤掉原图，整曲分镜继承同一构图', async () => {
  const direction = combine();
  expect(direction).toMatchObject({
    background: { assetId: 'attached', fitMode: 'contain', zoom: 1 },
    local: false,
    plan: { visual: 'overlay' },
  });
  for (const actions of [
    [],
    [setPhoto, shader],
    [shader, setPhoto],
    [{ tool: setPhoto.tool, args: { assetId: 'other', fitMode: 'cover', zoom: 2, dim: 1 } }, shader],
  ]) {
    const { draft, diagnostics } = await reviewStageActions(
      { ...output, actions },
      base,
      compile,
      undefined,
      'create',
      direction
    );
    expect(diagnostics).toEqual([]);
    expect(draft).toMatchObject({
      shaderId: 'image-backdrop',
      customFragmentShader: source,
      backgroundImage: { ...image, overlayOpacity: 0.28 },
    });
    const section = applySectionPatchToScene(toVisualScene(draft), {
      shaderId: 'custom',
      backgroundImagePatch: { fitMode: 'cover', zoom: 1.25 },
    });
    expect(section).toMatchObject({
      shaderId: 'image-backdrop',
      customFragmentShader: source,
      backgroundImage: { ...image, overlayOpacity: 0.28 },
    });
  }
});
it('图片与特效分别修改，反思补交的单独着色器不替换底图', async () => {
  const direction = combine();
  const first = await reviewStageActions({ replyText: '', actions: [] }, base, compile, undefined, 'create', direction);
  expect(first.diagnostics[0]?.message).toContain('glsl');
  const repaired = await reviewStageActions(output, first.draft, compile, undefined, 'edit-original', direction);
  expect(repaired.diagnostics).toEqual([]);
  const after = await reviewStageActions(output, repaired.draft, compile);
  expect(after.draft.shaderId).toBe('image-backdrop');
  const zoomed = await reviewStageActions(
    { replyText: '', actions: [{ tool: setPhoto.tool, args: { fitMode: 'contain', zoom: 0.6 } }] },
    after.draft,
    compile
  );
  expect(zoomed.diagnostics).toEqual([]);
  expect(zoomed.draft.backgroundImage).toMatchObject({ zoom: 0.6, overlayOpacity: 0.28 });
  for (const args of [{ fitMode: 'stretch' }, { zoom: 0.05 }, { overlayOpacity: 1 }]) {
    const result = await reviewStageActions(
      { replyText: '', actions: [{ tool: setPhoto.tool, args }] },
      stage,
      compile
    );
    expect(result.diagnostics).toHaveLength(1);
    expect(result.draft).toEqual(stage);
  }
});
it('恢复历史工程中被覆盖的图片，接着缩小和铺满时只改变构图', async () => {
  const legacy = {
    ...stage,
    shaderId: 'custom' as const,
    customFragmentShader: source,
    backgroundImage: { ...image, fitMode: 'cover' as const, zoom: 1.08, dim: 0.52 },
  };
  const restore = compileMusicDirection({ visual: 'image' }, legacy, []);
  expect(restore).toMatchObject({
    local: true,
    background: { assetId: image.assetId, fitMode: 'contain', zoom: 1, overlayOpacity: 0.28 },
  });
  const { draft } = await reviewStageActions(
    { replyText: '', actions: [] },
    legacy,
    compile,
    undefined,
    'edit-original',
    restore
  );
  const smaller = compileMusicDirection({ visual: 'image', frame: { scaleBy: 0.74 } }, draft, []);
  expect(smaller).toMatchObject({ local: true, background: { zoom: 0.74 } });
  const applied = await reviewStageActions(output, draft, compile, undefined, 'edit-original', smaller);
  const retry = await reviewStageActions(output, applied.draft, compile, undefined, 'edit-original', smaller);
  expect(retry.draft).toEqual(applied.draft);
  expect(retry.draft.backgroundImage?.zoom).toBe(0.74);
  expect(compileMusicDirection({ visual: 'image', frame: { zoom: 0.65 } }, draft, [])).toMatchObject({
    local: true,
    background: { zoom: 0.65 },
  });
  expect(compileMusicDirection({ visual: 'image', frame: { fitMode: 'cover' } }, draft, [])).toMatchObject({
    local: true,
    background: { zoom: 1, fitMode: 'cover' },
  });
});
it('用户锁定的素材角色优先，计划不能猜测漏标图片或注入资产标识', () => {
  expect(
    compileMusicDirection({ visual: 'shader', photos: ['reference', 'background'] }, base, [
      { ...binding, role: 'background' },
      { ...binding, assetId: 'other' },
    ])
  ).toMatchObject({
    plan: { visual: 'overlay', photos: ['background', 'reference'] },
    background: { assetId: 'attached' },
  });
  expect(() =>
    compileMusicDirection({ visual: 'image', photos: ['background'] }, base, [{ ...binding, role: 'reference' }])
  ).toThrow(/参考图/);
  expect(() => compileMusicDirection({ visual: 'image', photos: ['background'] }, base, [binding, binding])).toThrow(
    /用途/
  );
  expect(() => compileMusicDirection({ visual: 'scene-3d' }, stage, [])).toThrow(/替换/);
  for (const plan of [
    { visual: 'image', frame: { assetId: 'fake' } },
    { visual: 'image', frame: { zoom: 1, scaleBy: 1 } },
    { visual: 'image', frame: { zoom: 9 } },
    { visual: 'answer', tools: ['set_palette'] },
    { visual: 'keep', tools: ['set_background_image'] },
  ]) {
    expect(() => compileMusicDirection(plan, stage, [])).toThrow(/未能解析/);
  }
});
it('只允许歌词或问答时，任何顺序的资产更换、独立围栏和越权工具都无法改写舞台', async () => {
  const actions = [
    { tool: 'set_background_image', args: { assetId: 'other' } },
    { tool: 'set_stage_params', args: { speed: 1.7 } },
    { tool: 'set_lyrics_style', args: { scale: 1.2 } },
  ];
  for (const raw of [{ visual: 'keep', tools: ['set_lyrics_style'] }, { visual: 'answer' }]) {
    const plan = compileMusicDirection(raw, stage, []);
    const result = await reviewStageActions({ ...output, actions }, stage, compile, undefined, 'edit-original', plan);
    expect(result.draft).toEqual(raw.visual === 'answer' ? stage : { ...stage, lyricScale: 1.2 });
    expect(result.trace.some(({ status }) => status === 'skipped')).toBe(true);
  }
});
it('计划要求的新光效不能由旧光效或无改动的产物交差', async () => {
  const previous = { ...stage, customFragmentShader: source, backgroundImage: { ...image, overlayOpacity: 0.3 } };
  const plan = compileMusicDirection({ visual: 'overlay' }, previous, []);
  for (const attempt of [output, { actions: [], replyText: '已成功' }]) {
    const result = await reviewStageActions(attempt, previous, compile, undefined, 'edit-original', plan);
    expect(result.diagnostics[0]?.kind).toBe('artifact-compile');
    expect(result.draft).toEqual(previous);
  }
});
it('明确要求 3D 时拒绝用二维产物交差，纯色和单个噪点不能通过试绘', async () => {
  const direction = compileMusicDirection({ visual: 'scene-3d' }, base, []);
  const result = await reviewStageActions(output, base, compile, undefined, 'create', direction);
  expect(result.diagnostics[0]?.message).toContain('scene-3d');
  expect(result.draft.shaderId).toBeNull();
  const pixels = new Uint8Array(4000).fill(25);
  expect(hasVisibleScene(pixels)).toBe(false);
  pixels[0] = 255;
  expect(hasVisibleScene(pixels)).toBe(false);
  pixels.fill(120, 1000, 2000);
  expect(hasVisibleScene(pixels)).toBe(true);
});
