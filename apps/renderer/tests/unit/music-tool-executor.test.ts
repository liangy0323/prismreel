import { afterEach, expect, it, rs } from '@rstest/core';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prismreel/shared';
import type { DirectorSessionCall } from '@prismreel/shared';
import { createDefaultStageParams } from '../../src/data/music-inspirations';
import { createMusicToolExecutor } from '../../src/views/music-visual/domain/music-tool-executor';
import type { MusicToolSetup } from '../../src/types';

const source = '#version 300 es\nprecision highp float; out vec4 outColor; void main(){outColor=vec4(1.0);}';
const photo = (assetId: string) => ({
  ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  assetId,
  fileName: assetId + '.png',
  url: 'blob:private',
  width: 796,
  height: 796,
});
const stage = createDefaultStageParams({ title: 'test', prompt: 'test', aspectRatio: '16:9' });
const input = { assetId: 'A', name: 'A.png', role: 'auto' } as const;
const setup = (options: Partial<MusicToolSetup> = {}) =>
  createMusicToolExecutor({
    base: stage,
    images: [input],
    compile: { shader: () => ({ ok: true }), scene: async () => ({ ok: true }), imageAsset: async (id) => photo(id) },
    context: {
      imageAssets: [photo('A'), photo('B')],
      audio: { title: '/private/song.wav', bpm: 92, sections: [{ kind: 'chorus', lyricExcerpt: 'private' }] },
    },
    signal: new AbortController().signal,
    ...options,
  });
const call = (tool: string, args: Record<string, unknown>): DirectorSessionCall => ({
  tool,
  args,
  callId: crypto.randomUUID(),
});
const bind = () => call('set_backdrop_image', { assetId: 'A' });
const effect = () => call('set_overlay_fx', { fragmentShader: source });
const full = () => call('create_2d_shader_stage', { fragmentShader: source, replaceCurrentImage: true });
const resize = () => call('update_backdrop_framing', { scaleBy: 0.8 });

afterEach(() => {
  rs.unstubAllGlobals();
});

it('方图首轮完整显示并叠加光效，后续图片缩放、光效强度互不改写', async () => {
  const first = setup();
  const results = await first.execute([bind(), effect()]);
  expect(results.map((result) => result.ok)).toEqual([true, true]);
  expect(results[0]?.data?.stage).toMatchObject({
    backdrop: { fitMode: 'contain', zoom: 1, visibleHeightRatio: 1, visibleWidthRatio: 1, stageCoverage: 0.563 },
  });
  expect(first.canCommit).toBe(true);
  expect(first.draft).toMatchObject({
    shaderId: 'image-backdrop',
    backgroundImage: { ...photo('A'), overlayOpacity: 0.28 },
    customFragmentShader: source,
  });
  expect(stage.shaderId).toBeNull();
  expect(JSON.stringify([results, first.context])).not.toMatch(/private|blob:|outColor/);
  const second = setup({ base: first.draft, images: [] });
  const [smaller] = await second.execute([resize()]);
  expect(smaller?.data?.changed).toEqual(['backgroundImage.zoom']);
  expect(second.draft.backgroundImage?.zoom).toBe(0.8);
  const third = setup({ base: second.draft, images: [] });
  const [dimmer] = await third.execute([call('set_overlay_fx', { overlayOpacity: 0.14 })]);
  expect(dimmer?.data?.changed).toEqual(['backgroundImage.overlayOpacity']);
  expect(third.draft.backgroundImage).toMatchObject({ zoom: 0.8, overlayOpacity: 0.14 });
  expect(third.draft.customFragmentShader).toBe(source);
  await third.execute([call('set_overlay_fx', { enabled: false })]);
  expect(third.draft.backgroundImage?.overlayOpacity).toBe(0);
  expect(third.draft.customFragmentShader).toBe(source);
});

it('重传旧光效不会隐式切换混合方式，也不产生新版本', async () => {
  const session = setup({
    base: {
      ...stage,
      shaderId: 'image-backdrop',
      backgroundImage: { ...photo('A'), overlayOpacity: 0.3 },
      customFragmentShader: source,
    },
  });
  await session.execute([call('inspect_stage', { parts: ['shader'] })]);
  const [same] = await session.execute([call('set_overlay_fx', { fragmentShader: '\n' + source + '\n' })]);
  expect(same?.data?.changed).toEqual([]);
  expect(session.canCommit).toBe(false);
  expect(session.draft.backgroundImage?.overlayBlendMode).toBeUndefined();
});

it('重新绑定同一素材时默认恢复完整显示，不继承图库旧裁切或其他光效', async () => {
  const historical = { ...photo('A'), fitMode: 'cover' as const, zoom: 1.8, overlayOpacity: 0.42 };
  const session = setup({
    base: {
      ...stage,
      shaderId: 'image-backdrop',
      backgroundImage: { ...historical, overlayOpacity: 0.22 },
      customFragmentShader: source,
    },
    compile: { shader: () => ({ ok: true }), scene: async () => ({ ok: true }), imageAsset: async () => historical },
  });
  await session.execute([bind()]);
  expect(session.draft.backgroundImage).toMatchObject({ zoom: 1, fitMode: 'contain', overlayOpacity: 0.22 });
  expect(session.draft.customFragmentShader).toBe(source);
});

it('绑定工具不接受模型擅自增加的裁切和倍率，改用图片编号即可完整展示', async () => {
  const session = setup();
  const [rejected] = await session.execute([call('set_backdrop_image', { assetId: 'A', zoom: 1.05 })]);
  expect(rejected?.ok).toBe(false);
  expect(session.canCommit).toBe(false);
  await session.execute([bind()]);
  const [crop, fx] = await session.execute([
    call('update_backdrop_framing', { fitMode: 'cover', zoom: 1.06 }),
    effect(),
  ]);
  expect(crop?.ok).toBe(false);
  expect(fx?.ok).toBe(true);
  expect(session.draft.backgroundImage).toMatchObject({ fitMode: 'contain', zoom: 1 });
});

it('同编号重投及不同编号重发均不会重复缩放，明确下一轮才使用新的起始值', async () => {
  const session = setup({
    base: { ...stage, shaderId: 'image-backdrop', backgroundImage: { ...photo('A'), zoom: 0.9 } },
  });
  const first = resize();
  await session.execute([first]);
  const [duplicate, retry] = await session.execute([first, resize()]);
  expect(duplicate?.ok).toBe(false);
  expect(retry?.data?.changed).toEqual([]);
  expect(session.draft.backgroundImage?.zoom).toBe(0.72);
  const next = setup({ base: session.draft });
  await next.execute([resize()]);
  expect(next.draft.backgroundImage?.zoom).toBe(0.576);
});

it('实况区分原图露出与舞台覆盖，切回完整显示后露出整张图', async () => {
  const session = setup({ base: { ...stage, shaderId: 'image-backdrop', backgroundImage: photo('A') } });
  const [cover, contain] = await session.execute([
    call('update_backdrop_framing', { fitMode: 'cover', zoom: 1.08 }),
    call('update_backdrop_framing', { fitMode: 'contain' }),
  ]);
  expect(cover?.data?.stage).toMatchObject({ backdrop: { visibleHeightRatio: 0.521, stageCoverage: 1 } });
  expect(contain?.data?.stage).toMatchObject({ backdrop: { visibleHeightRatio: 1, zoom: 1 } });
});

it('保留用户选择顺序，拒绝把手选参考设为底图，也不允许覆盖指定背景', async () => {
  const session = setup({
    images: [
      { ...input, assetId: 'B', role: 'reference' },
      { ...input, role: 'background' },
    ],
  });
  expect(session.context.turnImages).toEqual([
    { assetId: 'B', role: 'reference' },
    { assetId: 'A', role: 'background' },
  ]);
  const results = await session.execute([full(), call('set_backdrop_image', { assetId: 'B' })]);
  expect(results.every((result) => !result.ok)).toBe(true);
  expect(session.canCommit).toBe(false);
  const [bound, blocked] = await session.execute([bind(), full()]);
  expect(bound?.ok).toBe(true);
  expect(blocked?.ok).toBe(false);
  expect(session.draft.backgroundImage?.assetId).toBe('A');
  expect(session.canCommit).toBe(true);
});

it('只列出图库不算读取素材，自动图被遗漏时每轮只附加一次提醒', async () => {
  const session = setup();
  const [list] = await session.execute([call('inspect_stage', { parts: ['assets'] })]);
  expect(list?.summary).not.toContain('尚未使用');
  expect(session.canCommit).toBe(false);
  const [first] = await session.execute([full()]);
  const [second] = await session.execute([full()]);
  expect(first?.summary).toContain('尚未使用');
  expect(second?.summary).not.toContain('尚未使用');
  expect(session.canCommit).toBe(true);
});

it('真实取色函数处理本地像素后允许全屏创作，下一轮仍能直接绑定图库原图', async () => {
  rs.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ drawImage: () => {}, getImageData: () => ({ data: [255, 0, 0, 255] }) }),
    }),
  });
  const session = setup({ resolveImage: async () => ({}) as HTMLImageElement });
  const [sample] = await session.execute([call('inspect_stage', { assetId: 'A' })]);
  expect(sample?.data?.reference).toMatchObject({ assetId: 'A', palette: { accent: '#ff4444' } });
  expect(session.canCommit).toBe(false);
  const [created] = await session.execute([full()]);
  expect(created?.summary).not.toContain('尚未使用');
  expect(session.draft.shaderId).toBe('custom');
  expect(session.draft.backgroundImage).toBeUndefined();
  const next = setup({ base: session.draft, images: [] });
  await next.execute([bind()]);
  expect(next.draft.backgroundImage?.assetId).toBe('A');
  expect(next.draft.customFragmentShader).toBeUndefined();
});

it('光效编译失败保留刚绑定的图片，修复后可以继续编辑', async () => {
  const session = setup({
    compile: {
      shader: rs
        .fn<MusicToolSetup['compile']['shader']>()
        .mockReturnValueOnce({ ok: false, error: '试绘失败' })
        .mockReturnValue({ ok: true }),
      scene: async () => ({ ok: true }),
      imageAsset: async (id) => photo(id),
    },
  });
  const [, failed] = await session.execute([bind(), effect()]);
  expect(failed?.ok).toBe(false);
  expect(failed?.error).toBe('试绘失败');
  expect(session.canCommit).toBe(true);
  expect(session.draft.backgroundImage).toEqual(photo('A'));
  expect(session.draft.customFragmentShader).toBeUndefined();
  await session.execute([effect()]);
  expect(session.draft.customFragmentShader).toBe(source);
});

it('素材记录存在但解码失败时，既不回传本地路径，也不让光效变成全屏画面', async () => {
  const session = setup({
    compile: {
      shader: () => ({ ok: true }),
      scene: async () => ({ ok: true }),
      imageAsset: async () => {
        throw new Error('file:///private/A.png');
      },
    },
  });
  const results = await session.execute([bind(), effect(), full()]);
  expect(results.every((result) => !result.ok)).toBe(true);
  expect(JSON.stringify(results)).not.toContain('private');
  expect(session.draft).toBe(stage);
  expect(session.canCommit).toBe(false);
});

it('拒绝跨工程素材、越界字段和非法倍率，绑定失败后的光效不能污染旧底图', async () => {
  const base = { ...stage, shaderId: 'image-backdrop' as const, backgroundImage: photo('A') };
  const session = setup({ base });
  const results = await session.execute([
    call('inspect_stage', { assetId: 'X' }),
    call('update_backdrop_framing', { overlayOpacity: 0.2 }),
    call('update_backdrop_framing', { zoom: 0.5, scaleBy: 0.5 }),
    call('update_backdrop_framing', { zoom: Number.NaN }),
    call('set_overlay_fx', { zoom: 1.5 }),
    call('set_overlay_fx', { fragmentShader: source, overlayOpacity: 0.9 }),
    call('set_backdrop_image', { assetId: 'B', url: 'file:///private' }),
    call('set_backdrop_image', { assetId: 'X' }),
    effect(),
  ]);
  expect(results.every((item) => !item.ok)).toBe(true);
  expect(session.draft).toBe(base);
  expect(session.canCommit).toBe(false);
});

it('取消后到达的图片解析结果不会进入草稿', async () => {
  const controller = new AbortController();
  const session = setup({
    signal: controller.signal,
    compile: {
      shader: () => ({ ok: true }),
      scene: async () => ({ ok: true }),
      imageAsset: async (id) => {
        controller.abort();
        return photo(id);
      },
    },
  });
  await expect(session.execute([bind()])).rejects.toThrow();
  expect(session.draft).toBe(stage);
  expect(session.canCommit).toBe(false);
});

it('将成片前景与暗底光效分开，修改进度条不碰图片和着色器，重复操作没有新差异', async () => {
  const base = {
    ...stage,
    shaderId: 'image-backdrop' as const,
    aspectRatio: '9:16' as const,
    customFragmentShader: source,
    backgroundImage: { ...photo('A'), overlayOpacity: 0.3 },
  };
  const edit = setup({ base, images: [] });
  expect(edit.context.stage).toMatchObject({
    foreground: { progress: { enabled: true, visible: true } },
    overlayFx: { enabled: true },
  });
  const hide = () => call('set_foreground_visibility', { progress: false });
  const [changed] = await edit.execute([hide()]);
  expect(changed?.data?.changed).toEqual(['foreground.progress']);
  expect(changed?.data?.stage).toMatchObject({ foreground: { progress: { enabled: false, visible: false } } });
  expect(edit.draft).toEqual({ ...base, foreground: { progress: false } });
  const repeated = setup({ base: edit.draft, images: [] });
  await repeated.execute([hide()]);
  expect(repeated.canCommit).toBe(false);
  const [restored] = await repeated.execute([call('set_foreground_visibility', { progress: true })]);
  expect(restored?.data?.changed).toEqual(['foreground.progress']);
  expect(repeated.draft).toEqual({ ...base, foreground: { progress: true } });
});

it('同一套前景控制可组合，拒绝未知图层、错误类型与越权字段，不清除素材', async () => {
  const base = {
    ...stage,
    shaderId: 'custom' as const,
    customFragmentShader: source,
    trackTitle: '晚风',
    cover: { ...stage.cover, enabled: true, dataUrl: 'blob:private' },
  };
  const edit = setup({ base, images: [], context: { lyrics: { lineCount: 4 } } });
  for (const args of [
    {},
    { title: 'false' },
    { lyrics: false, speed: 1 },
    { foreground: false },
    { progress: false, overlayOpacity: 0.4 },
  ]) {
    const [r] = await edit.execute([call('set_foreground_visibility', args)]);
    expect(r?.ok).toBe(false);
    expect(edit.draft).toBe(base);
  }
  const [response, ratio] = await edit.execute([
    call('set_foreground_visibility', { title: false, cover: false, lyrics: false }),
    call('set_aspect_ratio', { aspectRatio: '1:1' }),
  ]);
  expect(response?.data?.changed).toEqual(['foreground.title', 'foreground.cover', 'foreground.lyrics']);
  expect(JSON.stringify([response, ratio])).not.toContain('blob:private');
  expect(ratio?.data?.changed).toEqual(['aspectRatio']);
  expect(edit.draft).toEqual({
    ...base,
    foreground: { title: false },
    cover: { ...base.cover, enabled: false },
    lyricStyle: 'hidden',
    lastLyricStyle: base.lyricStyle,
    aspectRatio: '1:1',
  });
  await edit.execute([
    call('set_lyrics_style', { style: 'cinema-line' }),
    call('set_cover_overlay', { enabled: true }),
  ]);
  expect(edit.draft.lyricStyle).toBe('cinema-line');
  expect(edit.draft.cover.enabled).toBe(true);
  await edit.execute([
    call('set_foreground_visibility', { lyrics: false, cover: false }),
    call('set_foreground_visibility', { lyrics: true, cover: true }),
  ]);
  expect(edit.draft.lyricStyle).toBe('cinema-line');
  expect(edit.draft.cover).toEqual(base.cover);
});

it('未读源的模型不能把已有特效重写作为局部调整，读源必须完成一次工具回传', async () => {
  const base = {
    ...stage,
    shaderId: 'image-backdrop' as const,
    backgroundImage: { ...photo('A'), overlayOpacity: 0.3 },
    customFragmentShader: source,
  };
  const edit = setup({ base, images: [] });
  const rewrite = () => call('set_overlay_fx', { fragmentShader: source.replace('1.0', '0.3') });
  const [, wrong] = await edit.execute([call('inspect_stage', { parts: ['foreground'] }), rewrite()]);
  expect(wrong?.ok).toBe(false);
  expect(edit.draft).toBe(base);
  const [read, early] = await edit.execute([call('inspect_stage', { parts: ['shader'] }), rewrite()]);
  expect(read?.data?.fragmentShader).toBe(source);
  expect(early?.ok).toBe(false);
  expect(edit.canCommit).toBe(false);
  const [valid] = await edit.execute([rewrite()]);
  expect(valid?.data?.changed).toEqual(['customFragmentShader', 'backgroundImage.overlayBlendMode']);
  expect(edit.draft.backgroundImage).toEqual({ ...base.backgroundImage, overlayBlendMode: 'screen' });
});

it('音画参数可分别修改，非法输入和无效镜头不能扩大写入范围', async () => {
  const base = { ...stage, shaderId: 'custom' as const, customFragmentShader: source };
  const edit = setup({ base, images: [] });
  const results = await edit.execute([
    call('set_stage_params', { speed: 1.45, enableSoundRail: false }),
    call('set_palette', { accent: '#b71540' }),
    call('set_audio_fx', { playbackRate: 0.87 }),
    call('set_post_fx', { grain: 0.7 }),
    call('set_lyrics_style', { scale: 1.22 }),
    call('set_stage_params', { speed: 9 }),
    call('patch_3d_camera', { fov: 60 }),
  ]);
  expect(results.map((r) => r.ok)).toEqual([true, true, true, true, true, false, false]);
  expect(edit.draft).toMatchObject({
    speed: 1.45,
    enableSoundRail: false,
    palette: { accent: '#b71540' },
    playbackRate: 0.87,
    postFx: { grain: 0.7 },
    lyricScale: 1.22,
    customFragmentShader: source,
  });
});

it('频道水印与空间音轨只控制画面，不删除频道文案或停用声音', async () => {
  const base = {
    ...stage,
    shaderId: 'custom' as const,
    customFragmentShader: source,
    channelWatermark: '频道示例',
    audioFxPreset: '8d-orbit' as const,
  };
  const edit = setup({ base, images: [] });
  const [result] = await edit.execute([call('set_foreground_visibility', { watermark: false, spatialRail: false })]);
  expect(result?.data?.changed).toEqual(['foreground.watermark', 'foreground.spatialRail']);
  expect(edit.draft).toEqual({ ...base, foreground: { watermark: false, spatialRail: false } });
  expect(result?.data?.stage).toMatchObject({
    foreground: { watermark: { visible: false, available: true }, spatialRail: { visible: false, available: true } },
  });
  expect(JSON.stringify(edit.context)).not.toContain('频道示例');
});

it('未提供素材时不能宣称显示了封面或歌词，已有光效只改强度沿用旧混合逻辑', async () => {
  const base = {
    ...stage,
    shaderId: 'image-backdrop' as const,
    customFragmentShader: source,
    backgroundImage: { ...photo('A'), overlayOpacity: 0.32 },
  };
  const edit = setup({ base, images: [], context: { lyrics: { lineCount: 0 } } });
  const calls = await edit.execute([
    call('set_foreground_visibility', { cover: true }),
    call('set_foreground_visibility', { lyrics: true }),
  ]);
  expect(calls.every(({ ok }) => !ok)).toBe(true);
  expect(edit.canCommit).toBe(false);
  await edit.execute([call('set_overlay_fx', { overlayOpacity: 0.15 })]);
  expect(edit.draft.backgroundImage?.overlayBlendMode).toBeUndefined();
});

it('首轮可直接调氛围和运动，明确要求铺满时提供可核对的原文', async () => {
  const first = setup({ prompt: '用这张图铺满全屏，压暗些，随节奏呼吸' });
  const results = await first.execute([
    bind(),
    call('update_backdrop_framing', { dim: 0.25, blur: 0.12, drift: 0.4, beatZoom: 0.25 }),
    call('update_backdrop_framing', { fitMode: 'cover', framingRequest: '冒充的指令' }),
    call('update_backdrop_framing', { fitMode: 'cover', framingRequest: '铺满全屏' }),
  ]);
  expect(results.map((r) => r.ok)).toEqual([true, true, false, true]);
  expect(first.draft.backgroundImage).toMatchObject({
    fitMode: 'cover',
    zoom: 1,
    dim: 0.25,
    drift: 0.4,
    beatZoom: 0.25,
  });
});
