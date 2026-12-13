import { afterEach, expect, it, rs } from '@rstest/core';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prismreel/shared';
import type { DirectorSessionCall } from '@prismreel/shared';

import { describeTraceRows } from '../../src/components/business/director-action-trace/trace-display';
import { createDefaultStageParams } from '../../src/data/music-inspirations';
import type { MusicToolSetup } from '../../src/types';
import { formatHistoryTurnWithImages } from '../../src/views/music-visual/domain/music-tool-context';
import { createMusicToolExecutor } from '../../src/views/music-visual/domain/music-tool-executor';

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
      imageAssets: [photo('A'), photo('B'), photo('C')],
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
const bind = (extra: Record<string, unknown> = {}) => call('set_backdrop_image', { assetId: 'A', ...extra });
const effect = () => call('set_overlay_fx', { fragmentShader: source });
const full = () => call('set_custom_2d_shader', { fragmentShader: source });
const resize = () => call('set_backdrop_image', { scaleBy: 0.8 });

afterEach(() => {
  rs.unstubAllGlobals();
});

it('合并后的 set_backdrop_image 支持一步绑定+构图、后续相对缩放与光效调节，无需 framingRequest 原话背诵', async () => {
  const first = setup();
  const results = await first.execute([bind({ fitMode: 'cover', dim: 0.25, blur: 0.12, drift: 0.4 }), effect()]);
  expect(results.map((result) => result.ok)).toEqual([true, true]);
  expect(first.canCommit).toBe(true);
  expect(first.draft).toMatchObject({
    shaderId: 'image-backdrop',
    backgroundImage: {
      assetId: 'A',
      fitMode: 'cover',
      zoom: 1,
      dim: 0.25,
      blur: 0.12,
      drift: 0.4,
      overlayOpacity: 0.28,
    },
    customFragmentShader: source,
  });
  expect(JSON.stringify([results, first.context])).not.toMatch(/private|blob:|outColor/);

  // 下一轮省略 assetId 直接微调缩放，zoom < 1 自动回落 contain 完整显示
  const second = setup({ base: first.draft, images: [] });
  const [smaller] = await second.execute([resize()]);
  expect(smaller?.ok).toBe(true);
  expect(second.draft.backgroundImage).toMatchObject({ zoom: 0.8, fitMode: 'contain' });

  // 调节光效强度与开关不改写图片构图
  const third = setup({ base: second.draft, images: [] });
  const [dimmer] = await third.execute([call('set_overlay_fx', { overlayOpacity: 0.14 })]);
  expect(dimmer?.data?.changed).toEqual(['backgroundImage.overlayOpacity']);
  expect(third.draft.backgroundImage).toMatchObject({ zoom: 0.8, overlayOpacity: 0.14 });
  await third.execute([call('set_overlay_fx', { enabled: false })]);
  expect(third.draft.backgroundImage?.overlayOpacity).toBe(0);
  expect(third.draft.customFragmentShader).toBe(source);
});

it('同编号重投及同轮重发 scaleBy 均不会累乘，下一轮才使用新的起始值', async () => {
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

it('手选参考图（role="reference"）严禁设为背景或分镜图，但允许 inspect_stage 取色后创作全屏舞台', async () => {
  rs.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ drawImage: () => {}, getImageData: () => ({ data: [255, 0, 0, 255] }) }),
    }),
  });
  const session = setup({
    images: [{ assetId: 'B', name: 'B.png', role: 'reference' }],
    resolveImage: async () => ({}) as HTMLImageElement,
  });
  expect(session.context.turnImages).toEqual([
    { index: 1, assetId: 'B', fileName: 'B.png', width: 796, height: 796, role: 'reference' },
  ]);
  const [blockedBackdrop, sample, created] = await session.execute([
    call('set_backdrop_image', { assetId: 'B' }),
    call('inspect_stage', { assetId: 'B' }),
    full(),
  ]);
  expect(blockedBackdrop?.ok).toBe(false);
  expect(sample?.data?.reference).toMatchObject({ assetId: 'B', palette: { accent: '#ff4444' } });
  expect(created?.ok).toBe(true);
  expect(session.draft.shaderId).toBe('custom');
  expect(session.draft.backgroundImage).toBeUndefined();
});

it('光效编译失败保留刚绑定的图片，同轮修复即可通过；素材解码失败不泄露路径', async () => {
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
  expect(failed).toMatchObject({ ok: false, error: '试绘失败' });
  expect(session.canCommit).toBe(true);
  expect(session.draft.backgroundImage?.assetId).toBe('A');
  await session.execute([effect()]);
  expect(session.draft.customFragmentShader).toBe(source);

  const broken = setup({
    compile: {
      shader: () => ({ ok: true }),
      scene: async () => ({ ok: true }),
      imageAsset: async () => {
        throw new Error('file:///private/A.png');
      },
    },
  });
  const [bindErr] = await broken.execute([bind()]);
  expect(bindErr?.ok).toBe(false);
  expect(JSON.stringify(bindErr)).not.toContain('private');
  expect(broken.canCommit).toBe(false);
});

it('拒绝跨工程素材、非法字段和互斥参数，并保护取消后的异步解析不写入草稿', async () => {
  const base = { ...stage, shaderId: 'image-backdrop' as const, backgroundImage: photo('A') };
  const session = setup({ base });
  const results = await session.execute([
    call('inspect_stage', { assetId: 'X' }),
    call('set_backdrop_image', { overlayOpacity: 0.2 }),
    call('set_backdrop_image', { zoom: 0.5, scaleBy: 0.5 }),
    call('set_backdrop_image', { zoom: Number.NaN }),
    call('set_overlay_fx', { zoom: 1.5 }),
    call('set_overlay_fx', { fragmentShader: source, overlayOpacity: 0.9 }),
    call('set_backdrop_image', { assetId: 'B', url: 'file:///private' }),
    call('set_backdrop_image', { assetId: 'X' }),
  ]);
  expect(results.every((item) => !item.ok)).toBe(true);
  expect(session.draft).toBe(base);
  expect(session.canCommit).toBe(false);

  const controller = new AbortController();
  const aborted = setup({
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
  await expect(aborted.execute([bind()])).rejects.toThrow();
  expect(aborted.canCommit).toBe(false);
});

it('多图分镜上支持 set_overlay_fx 同步光效并保持全段可见', async () => {
  const session = setup();
  await session.execute([
    call('set_storyboard', {
      enabled: true,
      loop: true,
      sections: [
        { id: 's1', label: '第一张', startSec: 0, endSec: 5, visual: { type: 'image', assetId: 'A' } },
        { id: 's2', label: '第二张', startSec: 5, endSec: 10, visual: { type: 'image', assetId: 'B' } },
      ],
    }),
  ]);
  const [fx] = await session.execute([call('set_overlay_fx', { fragmentShader: source, overlayOpacity: 0.25 })]);
  expect(fx?.ok).toBe(true);
  expect(session.draft.customFragmentShader).toBe(source);
  expect(session.draft.storyboard?.imageAssets?.every((item) => item.overlayOpacity === 0.25)).toBe(true);
});

it('历史用户消息自动附加有序图片标签，支撑跨轮无附件自然指代', () => {
  const formatted = formatHistoryTurnWithImages(
    {
      role: 'user',
      content: '这三张图片轮播作为背景',
      imageInputs: [
        { assetId: 'A', role: 'auto' },
        { assetId: 'B', role: 'auto' },
        { assetId: 'C', role: 'auto' },
      ],
    },
    [
      { assetId: 'A', fileName: '01.jpg' },
      { assetId: 'B', fileName: '02.jpg' },
      { assetId: 'C', fileName: '03.jpg' },
    ]
  );
  expect(formatted.role).toBe('user');
  expect(formatted.content).toBe(
    '[本轮附带图片按选择顺序: 1=A(01.jpg, role=auto), 2=B(02.jpg, role=auto), 3=C(03.jpg, role=auto)]\n这三张图片轮播作为背景'
  );
});

it('前景 7 图层独立控制、拒绝未知图层与缺失素材宣称，且不泄露私密文案', async () => {
  const base = {
    ...stage,
    shaderId: 'custom' as const,
    customFragmentShader: source,
    trackTitle: '晚风',
    channelWatermark: '频道示例',
    audioFxPreset: '8d-orbit' as const,
    cover: { ...stage.cover, enabled: true, dataUrl: 'blob:private' },
  };
  const edit = setup({ base, images: [], context: { lyrics: { lineCount: 4 } } });
  const [res, ratio] = await edit.execute([
    call('set_foreground_visibility', {
      title: false,
      cover: false,
      lyrics: false,
      watermark: false,
      spatialRail: false,
    }),
    call('set_aspect_ratio', { aspectRatio: '1:1' }),
  ]);
  expect(res?.data?.changed).toEqual([
    'foreground.title',
    'foreground.cover',
    'foreground.lyrics',
    'foreground.watermark',
    'foreground.spatialRail',
  ]);
  expect(ratio?.data?.changed).toEqual(['aspectRatio']);
  expect(JSON.stringify([res, edit.context])).not.toMatch(/blob:private|频道示例/);

  const noAssets = setup({
    base: { ...stage, shaderId: 'custom', customFragmentShader: source },
    images: [],
    context: { lyrics: { lineCount: 0 } },
  });
  const blocked = await noAssets.execute([
    call('set_foreground_visibility', { cover: true }),
    call('set_foreground_visibility', { lyrics: true }),
  ]);
  expect(blocked.every((r) => !r.ok)).toBe(true);
});

it('三维动效追加一次通过，且同类失败重试通过折叠为 recovered 并保留首次诊断', async () => {
  const edit = setup({
    images: [],
    base: { ...stage, shaderId: 'custom-3d', custom3dScene: { nodes: [{ kind: 'box' }] } },
  });
  const [result] = await edit.execute([
    call('set_custom_3d_scene', {
      scene: {
        nodes: [
          {
            kind: 'group',
            children: [
              { kind: 'box', animate: { swayDeg: 8, swayFreq: 0.5 } },
              { kind: 'sphere', animate: { audioScale: 0.25 } },
              { kind: 'particles', geometry: { count: 20 }, animate: { riseSpeed: 0.5, beatBurst: 0.15 } },
            ],
          },
        ],
      },
    }),
  ]);
  expect(result?.ok).toBe(true);
  expect(edit.draft.custom3dScene?.nodes[0]?.children?.[2]?.geometry?.riseSpeed).toBe(0.5);

  const retryEdit = setup({ images: [] });
  const build = (animate: Record<string, unknown>) =>
    call('set_custom_3d_scene', { scene: { nodes: [{ kind: 'box', animate }] } });
  await retryEdit.execute([build({ invalid: 1 })]);
  expect(describeTraceRows(retryEdit.trace)[0]?.status).toBe('rejected');
  await retryEdit.execute([build({ swayDeg: 5 })]);
  const rows = describeTraceRows(retryEdit.trace);
  expect(rows.map((row) => row.status)).toEqual(['recovered', 'applied']);
  expect(rows[0]?.item.detail).toContain('animate.invalid');
});

it('首轮上下文保持精简，inspect_stage({ parts: ["lyrics"] }) 按需读取带时间戳同步歌词并支持超长采样', async () => {
  const sampleLines = Array.from({ length: 140 }, (_, i) => ({
    timeSec: i * 1.5,
    text: `第 ${i + 1} 行歌词内容 LEMONADE`,
  }));
  const session = setup({
    base: { ...stage, trackTitle: 'LEMONADE', artist: 'aespa' },
    images: [],
    context: {
      lyrics: { lineCount: sampleLines.length, lines: sampleLines },
    },
  });

  // 首轮上下文只包含 lineCount，不塞全文占上下文
  expect(session.context.lyrics).toEqual({ lineCount: 140 });

  const [inspected] = await session.execute([call('inspect_stage', { parts: ['lyrics'] })]);
  expect(inspected?.ok).toBe(true);
  const lyricsData = inspected?.data?.lyrics as {
    lineCount: number;
    returnedCount: number;
    truncated: boolean;
    lines: string[];
  };
  expect(lyricsData.lineCount).toBe(140);
  expect(lyricsData.truncated).toBe(true);
  expect(lyricsData.lines[0]).toBe('[00:00] 第 1 行歌词内容 LEMONADE');
  expect(lyricsData.lines.at(-1)).toContain('第 140 行歌词内容');
  expect(session.trace[0]).toMatchObject({ tool: 'inspect_stage', label: '查看同步歌词', status: 'skipped' });

  // web_search 与 inspect_stage 的 skipped 轨迹统一映射为只读完成态 read
  const rows = describeTraceRows([
    { tool: 'web_search', label: '联网检索参考资料', status: 'skipped', detail: '命中 5 条' },
    ...session.trace,
  ]);
  expect(rows.map((r) => r.status)).toEqual(['read', 'read']);
});
