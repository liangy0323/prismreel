import { beforeEach, afterEach, expect, it, rs } from '@rstest/core';
import { createRenderer, ref } from 'vue';
import { createPinia } from 'pinia';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prismreel/shared';
import type { CommitMusicDirectorTurnInput, StudioTaskResult, StudioTurnResult } from '@prismreel/shared';
import { requestTask, requestTurn, UnsupportedToolsError } from '../../src/agent';
import { compileMusicDirection } from '../../src/views/music-visual/domain/music-direction';
import { createDefaultStageParams } from '../../src/data/music-inspirations';
import { useMusicDirector } from '../../src/views/music-visual/composables/use-music-director';

rs.mock('../../src/agent/modules/agent-client', () => ({
  requestTask: rs.fn(),
  requestTurn: rs.fn(),
  closeToolSession: rs.fn(),
  UnsupportedToolsError: class extends Error {},
}));

const plan = (payload: unknown): StudioTaskResult => ({
  type: 'task-result',
  taskType: 'plan-music-edit',
  requestId: 'plan',
  studioId: 'music-visual',
  modelName: '测试',
  durationMs: 1,
  payload,
});
beforeEach(() => {
  rs.mocked(requestTask).mockImplementation(async ({ payload }) => {
    if (Array.isArray(payload?.images) && payload.images.length)
      return plan({ visual: 'overlay', photos: ['background'] });
    return plan(
      payload?.visualIntent === 'create' ? { visual: 'original' } : { visual: 'keep', tools: ['set_stage_params'] }
    );
  });
});
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const response = (): StudioTurnResult => ({
  type: 'turn-result',
  requestId: 'test',
  studioId: 'music-visual',
  modelName: '本地测试',
  durationMs: 1,
  mode: 'turn',
  output: { replyText: '调整舞台', actions: [{ tool: 'set_stage_params', args: { speed: 2, intensity: 1.5 } }] },
});
const submit = { modelId: null, prompt: '调速并增强强度', attachments: [] };
// 服务端渲染在输出字符串后即停止同步监听。挂载无 DOM 的客户端以覆盖整个提交生命周期。
const { createApp } = createRenderer<object, object>({
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  patchProp: () => {},
  insert: () => {},
  remove: () => {},
  setText: () => {},
  setElementText: () => {},
  parentNode: () => null,
  nextSibling: () => null,
});
const cleanup: (() => void)[] = [];
const setup = async (
  api: object,
  flushEdits = async () => {},
  prepareContext?: () => Promise<void | string[]>,
  imageAssets: { assetId: string; fileName: string }[] = [],
  useNativeTools?: boolean
) => {
  rs.stubGlobal('window', { electronAPI: { musicVisual: api } });
  const stage = ref(createDefaultStageParams({ title: 'test', aspectRatio: '9:16' }));
  let director!: ReturnType<typeof useMusicDirector>;
  const app = createApp({
    setup() {
      director = useMusicDirector({
        projectId: 'old',
        original: true,
        useNativeTools,
        stage,
        context: () => ({ imageAssets }),
        flushEdits,
        prepareContext,
        compile: {
          shader: () => ({ ok: true }),
          scene: async () => ({ ok: true }),
          imageAsset: async (assetId) => ({
            ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
            assetId,
            fileName: 'square.png',
            url: 'blob:test',
            width: 796,
            height: 796,
          }),
        },
      });
      return () => null;
    },
  });
  app.use(createPinia());
  app.mount({});
  cleanup.push(() => app.unmount());
  return { stage, director };
};
afterEach(() => {
  for (const unmount of cleanup.splice(0)) unmount();
  rs.unstubAllGlobals();
  rs.clearAllMocks();
});

it('等素材就绪后读取请求上下文和合并基线，准备期间不重复提交', async () => {
  const ready = deferred<void>();
  const { stage, director } = await setup({ commitMusicDirectorTurn: async () => {} }, undefined, () => ready.promise);
  rs.mocked(requestTurn).mockResolvedValue(response());
  const result = director.submit(submit);
  expect(director.isGenerating.value).toBe(true);
  await director.submit(submit);
  expect(requestTurn).not.toHaveBeenCalled();
  stage.value = { ...stage.value, trackTitle: '已导入的歌', speed: 1.3 };
  ready.resolve();
  await result;
  expect(requestTurn).toHaveBeenCalledTimes(1);
  expect(rs.mocked(requestTurn).mock.calls[0]?.[0]).toMatchObject({
    context: { scene: { trackTitle: '已导入的歌', speed: 1.3 } },
  });
  expect(stage.value).toMatchObject({ trackTitle: '已导入的歌', speed: 2 });
});

it('准备素材时停止或切换工程，迟到的结果不会发出模型请求', async () => {
  const ready = deferred<void>();
  const append = rs.fn(async () => {});
  const { director } = await setup({ appendMessages: append }, undefined, () => ready.promise);
  const first = director.submit(submit);
  director.stop();
  const second = director.submit(submit);
  director.loadHistory([], null);
  ready.resolve();
  await Promise.all([first, second]);
  expect(requestTurn).not.toHaveBeenCalled();
  expect(append).toHaveBeenCalledTimes(1);
  expect(director.messages.value).toHaveLength(0);
  expect(director.isGenerating.value).toBe(false);
});

it('在刷盘等待和事务确认两个时间窗分别合并手动修改，保留音轨标题', async () => {
  const flushing = deferred<void>(),
    firstWrite = deferred<void>(),
    sent = deferred<CommitMusicDirectorTurnInput>(),
    acknowledged = deferred<void>();
  const { stage, director } = await setup(
    {
      commitMusicDirectorTurn: async (input: CommitMusicDirectorTurnInput) => {
        sent.resolve(input);
        await acknowledged.promise;
      },
    },
    async () => {
      flushing.resolve();
      await firstWrite.promise;
    }
  );
  rs.mocked(requestTurn).mockResolvedValue(response());
  const result = director.submit(submit);
  await flushing.promise;
  stage.value = { ...stage.value, intensity: 1.3, trackTitle: '新音轨' };
  firstWrite.resolve();
  const input = await sent.promise;
  expect(input.stage).toMatchObject({ intensity: 1.3, speed: 2, trackTitle: '新音轨' });
  stage.value = { ...stage.value, speed: 1.4 };
  acknowledged.resolve();
  await result;
  expect(stage.value).toMatchObject({ intensity: 1.3, speed: 1.4, trackTitle: '新音轨' });
  expect(director.messages.value.at(-1)?.snapshot).toMatchObject({ intensity: 1.3, speed: 2 });
});

it('停止只保存明确的终态消息对；切换工程后丢弃仍在传输中的旧回包', async () => {
  const append = rs.fn(async () => {}),
    commit = rs.fn(async () => {});
  const { director } = await setup({ appendMessages: append, commitMusicDirectorTurn: commit });
  const late = deferred<StudioTurnResult>();
  const sending = deferred<void>();
  rs.mocked(requestTurn).mockImplementation(() => {
    sending.resolve();
    return late.promise;
  });
  const stopped = director.submit(submit);
  await sending.promise;
  director.stop();
  late.resolve(response());
  await stopped;
  expect(append).toHaveBeenCalledTimes(1);
  expect(append).toHaveBeenCalledWith('old', [
    expect.objectContaining({ role: 'user' }),
    expect.objectContaining({ role: 'director', content: '已取消本轮生成。' }),
  ]);
  const next = deferred<StudioTurnResult>();
  const switching = deferred<void>();
  rs.mocked(requestTurn).mockImplementation(() => {
    switching.resolve();
    return next.promise;
  });
  const switched = director.submit(submit);
  await switching.promise;
  director.loadHistory([], null);
  next.resolve(response());
  await switched;
  expect(append).toHaveBeenCalledTimes(1);
  expect(commit).not.toHaveBeenCalled();
  expect(director.messages.value).toHaveLength(0);
});

it('首次原创不能用成品或纯参数交差，补交完整画面才生成版本', async () => {
  const { stage, director } = await setup({ commitMusicDirectorTurn: async () => {} });
  const prompt = '烟雨江南';
  stage.value = createDefaultStageParams({ title: prompt, prompt, aspectRatio: '16:9' });
  const initial = response();
  initial.output.actions = [{ tool: 'set_visual_preset', args: { preset: 'jiangnan-rain' } }];
  const repair = response();
  repair.output = {
    replyText: '青石桥',
    actions: [],
    artifacts: {
      visual: {
        fence: 'scene-3d',
        meta: 'key=visual',
        content: JSON.stringify({ nodes: [{ kind: 'box' }] }),
        closed: true,
      },
    },
  };
  rs.mocked(requestTurn).mockResolvedValueOnce(initial).mockResolvedValueOnce(repair);
  await director.submit({ ...submit, prompt });
  const requests = rs.mocked(requestTurn).mock.calls.map(([value]) => value);
  expect(requests).toHaveLength(2);
  expect(requests[0]).toMatchObject({ type: 'studio-turn', context: { visualIntent: 'create' } });
  expect(JSON.stringify(requests)).not.toMatch(/prism-aurora|jiangnan-rain/);
  expect(requests[1]).toMatchObject({ type: 'studio-reflect', diagnostics: [{ artifactKey: 'visual' }] });
  expect(stage.value).toMatchObject({ shaderId: 'custom-3d' });
  expect(director.messages.value.at(-1)).toMatchObject({ versionLabel: 'v1', content: '青石桥' });
  rs.mocked(requestTurn).mockResolvedValue(response());
  await director.submit(submit);
  expect(rs.mocked(requestTurn).mock.calls[2]?.[0]).toMatchObject({ context: { visualIntent: 'edit-original' } });
  expect(stage.value.speed).toBe(2);
});
it('首轮仅给参数且未能补交画面时不产生版本，保留空舞台与重试提示', async () => {
  const { stage, director } = await setup({ commitMusicDirectorTurn: async () => {} });
  stage.value = createDefaultStageParams({ title: 'test', prompt: '自创一个合适的背景', aspectRatio: '16:9' });
  const before = JSON.stringify(stage.value);
  const empty = response();
  empty.output.actions = [];
  rs.mocked(requestTurn).mockResolvedValueOnce(response()).mockResolvedValue(empty);
  await director.submit(submit);
  expect(JSON.stringify(stage.value)).toBe(before);
  expect(stage.value.shaderId).toBeNull();
  expect(director.messages.value.at(-1)?.snapshot).toBeUndefined();
  expect(director.messages.value.at(-1)?.content).toContain('没有生成可用画面');
});

it.each(['未给修复', '网络中断'])('分镜越界且反思%s时仍交付已通过检查的原创画面及首轮说明', async (reason) => {
  const { stage, director } = await setup({ commitMusicDirectorTurn: async () => {} });
  stage.value = createDefaultStageParams({ title: 'test', aspectRatio: '16:9', prompt: '自创' });
  const initial = response();
  initial.output = {
    replyText: '设计完成',
    actions: [
      {
        tool: 'set_storyboard',
        args: {
          sections: [
            {
              id: 'a',
              kind: 'intro',
              label: '起',
              startSec: 0,
              endSec: 3,
              transition: 'crossfade',
              patch: { speed: 9 },
            },
          ],
        },
      },
    ],
    artifacts: {
      visual: { fence: 'scene-3d', content: '{"nodes":[{"kind":"box"}]}', closed: true, meta: 'key=visual' },
    },
  };
  const empty = response();
  empty.output = { replyText: '', actions: [] };
  rs.mocked(requestTask).mockResolvedValueOnce(plan({ visual: 'original', tools: ['set_storyboard'] }));
  const transport = rs.mocked(requestTurn).mockResolvedValueOnce(initial);
  if (reason === '网络中断') transport.mockRejectedValue(new Error('offline'));
  else transport.mockResolvedValue(empty);
  await director.submit(submit);
  expect(stage.value.shaderId).toBe('custom-3d');
  expect(stage.value.storyboard?.enabled).toBeFalsy();
  const message = director.messages.value.at(-1);
  expect(message?.versionLabel).toBe('v1');
  expect(message?.content).toContain('设计完成');
  expect(message?.content).toContain('已跳过');
});

it('创作断线保留已绑定的图片，后续结构化缩放无需生成着色器，重复指令不创建版本', async () => {
  let ids = ['photo'];
  const { stage, director } = await setup({ commitMusicDirectorTurn: async () => {} }, undefined, async () => ids);
  const prompt = '用这张图做背景，加一点符合当前歌曲意境的元素';
  stage.value = createDefaultStageParams({ title: 'test', prompt, aspectRatio: '16:9' });
  rs.mocked(requestTurn).mockRejectedValue(new Error('offline'));
  await director.submit({ ...submit, prompt });
  expect(stage.value).toMatchObject({
    shaderId: 'image-backdrop',
    backgroundImage: { assetId: 'photo', fitMode: 'contain', zoom: 1 },
  });
  expect(director.messages.value.at(-1)?.content).toContain('模型请求失败');
  ids = [];
  rs.mocked(requestTask)
    .mockResolvedValueOnce(plan({ visual: 'image', frame: { scaleBy: 0.85 } }))
    .mockResolvedValueOnce(plan({ visual: 'image', frame: { zoom: 0.85 } }));
  await director.submit({ ...submit, prompt: 'Reduce the framing a little' });
  expect(stage.value.backgroundImage?.zoom).toBe(0.85);
  expect(director.messages.value.at(-1)?.content).toContain('85%');
  await director.submit({ ...submit, prompt: '把图片缩放到85%' });
  expect(director.messages.value.at(-1)?.snapshot).toBeUndefined();
  expect(director.messages.value.at(-1)?.content).toContain('没有改变');
  expect(requestTurn).toHaveBeenCalledTimes(1);
  expect(requestTask).toHaveBeenCalledTimes(3);
});
it('用户主动停止生成时不能因模型中断回写底图', async () => {
  const commitMusicDirectorTurn = rs.fn();
  const { stage, director } = await setup(
    { commitMusicDirectorTurn, appendMessages: async () => {} },
    undefined,
    async () => ['photo']
  );
  const prompt = '用这张图做背景，加一点光效';
  stage.value = createDefaultStageParams({ title: 'test', prompt, aspectRatio: '16:9' });
  const ready = deferred<void>();
  rs.mocked(requestTurn).mockImplementationOnce(async (_request, signal) => {
    ready.resolve();
    await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
    throw new Error('aborted');
  });
  const pending = director.submit({ ...submit, prompt });
  await ready.promise;
  director.stop();
  await pending;
  expect(stage.value.shaderId).toBeNull();
  expect(commitMusicDirectorTurn).not.toHaveBeenCalled();
});

const square = {
  id: 'upload',
  kind: 'image' as const,
  name: 'square.png',
  size: 100,
  mimeType: 'image/png',
  localPath: 'D:/local/square.png',
  file: null,
};
const withPhoto = {
  ...submit,
  prompt: '用这张图片作为场景的背景，然后叠加一些符合当前歌曲的元素',
  attachments: [square],
};
const blankStage = () => createDefaultStageParams({ title: 'test', prompt: withPhoto.prompt, aspectRatio: '16:9' });
const overlay = () => ({
  ...response(),
  output: {
    replyText: '生成光效',
    actions: [{ tool: 'set_stage_params', args: { speed: 2 } }],
    artifacts: {
      fx: {
        fence: 'glsl',
        meta: 'key=fx',
        closed: true,
        content: '#version 300 es\nprecision highp float;\nout vec4 outColor;\nvoid main(){outColor=vec4(1.);}',
      },
    },
  },
});
it('空舞台单图的规划结果损坏，继续用原图生成叠加层，越权修改不会生效', async () => {
  const commit = rs.fn(async (_input: CommitMusicDirectorTurnInput) => {});
  const { stage, director } = await setup({ commitMusicDirectorTurn: commit }, undefined, async () => ['img-a']);
  stage.value = blankStage();
  rs.mocked(requestTask).mockResolvedValueOnce(plan(null));
  rs.mocked(requestTurn).mockResolvedValue(overlay());
  await director.submit(withPhoto);
  expect(requestTask).toHaveBeenCalledTimes(1);
  expect(requestTurn).toHaveBeenCalledTimes(1);
  expect(rs.mocked(requestTurn).mock.calls[0]?.[0]).toMatchObject({
    prompt: withPhoto.prompt,
    context: {
      selectedImageIds: ['img-a'],
      editPlan: { visual: 'overlay', tools: [] },
      backgroundRequest: { assetId: 'img-a', fitMode: 'contain', zoom: 1 },
    },
  });
  expect(stage.value).toMatchObject({
    shaderId: 'image-backdrop',
    backgroundImage: { assetId: 'img-a', overlayOpacity: 0.28 },
    customFragmentShader: overlay().output.artifacts.fx.content,
    speed: 1,
  });
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0]?.[0].messages[0]?.imageInputs).toEqual([{ assetId: 'img-a', role: 'auto' }]);
  expect(JSON.stringify(commit.mock.calls)).not.toContain('D:/local');
  expect(director.messages.value.at(-1)?.content).not.toMatch(/精调|手动调整|未能解析/);
});

it('模型离线先保留单图，重开工程再生成只复用原素材，不重传或选中其他图库照片', async () => {
  const api = { commitMusicDirectorTurn: async () => {} };
  const first = await setup(api, undefined, async () => ['img-a']);
  first.stage.value = blankStage();
  rs.mocked(requestTask).mockRejectedValueOnce(new Error('offline'));
  await first.director.submit(withPhoto);
  expect(requestTurn).not.toHaveBeenCalled();
  expect(first.stage.value.backgroundImage?.assetId).toBe('img-a');
  expect(first.director.messages.value.at(-1)?.content).toContain('模型请求失败');
  const imports = rs.fn(async () => []);
  const next = await setup(api, undefined, imports, [
    { assetId: 'other', fileName: 'other.png' },
    { assetId: 'img-a', fileName: square.name },
  ]);
  next.stage.value = first.stage.value;
  next.director.loadHistory(first.director.messages.value, first.director.activeVersionId.value);
  rs.mocked(requestTask).mockResolvedValueOnce(plan(null));
  rs.mocked(requestTurn).mockResolvedValue(overlay());
  await next.director.submit({ ...withPhoto, attachments: [] }, true);
  expect(imports).toHaveBeenCalledWith([]);
  expect(rs.mocked(requestTask).mock.calls.at(-1)?.[0].payload?.images).toEqual([{ name: square.name, role: 'auto' }]);
  expect(next.stage.value.backgroundImage).toMatchObject({ assetId: 'img-a', overlayOpacity: 0.28 });
});

it('旧工程首轮没有附件记录，重新生成时沿用已手动放回的背景', async () => {
  const { stage, director } = await setup({ commitMusicDirectorTurn: async () => {} });
  stage.value = {
    ...blankStage(),
    shaderId: 'image-backdrop',
    backgroundImage: {
      ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
      assetId: 'legacy',
      url: 'blob:legacy',
      fileName: 'x.png',
      width: 796,
      height: 796,
      zoom: 0.8,
    },
  };
  director.loadHistory(
    [
      { id: 'q', role: 'user', content: withPhoto.prompt },
      { id: 'a', role: 'director', content: '旧错误' },
    ],
    null
  );
  rs.mocked(requestTask).mockResolvedValueOnce(plan(null));
  rs.mocked(requestTurn).mockResolvedValue(overlay());
  await director.submit({ ...withPhoto, attachments: [] }, true);
  expect(stage.value.backgroundImage).toMatchObject({ assetId: 'legacy', zoom: 0.8, overlayOpacity: 0.28 });
});

it('参考图、多个候选和明确的澄清请求不会因规划失败被当作背景', async () => {
  const commit = rs.fn();
  let ids = ['photo'];
  const { stage, director } = await setup(
    { commitMusicDirectorTurn: commit, appendMessages: async () => {} },
    undefined,
    async () => ids
  );
  stage.value = blankStage();
  rs.mocked(requestTask)
    .mockResolvedValueOnce(plan(null))
    .mockResolvedValueOnce(plan({ visual: 'clarify' }))
    .mockResolvedValueOnce(plan(null));
  await director.submit({ ...withPhoto, attachments: [{ ...square, imageRole: 'reference' }] });
  await director.submit(withPhoto);
  ids = ['photo', 'photo2'];
  await director.submit({ ...withPhoto, attachments: [square, { ...square, id: 'other' }] });
  expect(stage.value.shaderId).toBeNull();
  expect(requestTurn).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
});

it('多图澄清后只发文字即可沿用原顺序选中第二张，不按图库顺序猜测', async () => {
  const prepare = rs.fn().mockResolvedValueOnce(['img-b', 'img-a']).mockResolvedValueOnce([]);
  const { stage, director } = await setup(
    { commitMusicDirectorTurn: async () => {}, appendMessages: async () => {} },
    undefined,
    prepare,
    [
      { assetId: 'img-a', fileName: 'a.png' },
      { assetId: 'img-b', fileName: 'b.png' },
    ]
  );
  stage.value = blankStage();
  rs.mocked(requestTask)
    .mockResolvedValueOnce(plan({ visual: 'clarify' }))
    .mockResolvedValueOnce(plan({ visual: 'image', photos: ['reference', 'background'] }));
  await director.submit({
    ...submit,
    prompt: '选其中一张做背景',
    attachments: [
      { ...square, name: 'b.png' },
      { ...square, id: 'second', name: 'a.png' },
    ],
  });
  expect(stage.value.shaderId).toBeNull();
  await director.submit({ ...submit, prompt: '用第二张' });
  expect(rs.mocked(requestTask).mock.calls[1]?.[0].payload?.images).toEqual([
    { name: 'b.png', role: 'auto' },
    { name: 'a.png', role: 'auto' },
  ]);
  expect(stage.value.backgroundImage?.assetId).toBe('img-a');
  expect(requestTurn).not.toHaveBeenCalled();
});

it('已有舞台缺失自动用途、目标不明确或解析失败时均不授权生成或写入版本', async () => {
  const commitMusicDirectorTurn = rs.fn();
  const { stage, director } = await setup(
    { commitMusicDirectorTurn, appendMessages: async () => {} },
    undefined,
    async () => ['photo']
  );
  const before = JSON.stringify(stage.value);
  for (const payload of [{ visual: 'shader' }, { visual: 'clarify' }, null]) {
    rs.mocked(requestTask).mockResolvedValueOnce(plan(payload));
    await director.submit({ ...submit, prompt: '随意的输入，不解析字面用词' });
    expect(JSON.stringify(stage.value)).toBe(before);
  }
  expect(requestTurn).not.toHaveBeenCalled();
  expect(commitMusicDirectorTurn).not.toHaveBeenCalled();
});
it('目标解析阶段取消，迟到的计划不能触发创作', async () => {
  const { director } = await setup({ appendMessages: async () => {} });
  const task = deferred<StudioTaskResult>();
  rs.mocked(requestTask).mockImplementationOnce(() => task.promise);
  const pending = director.submit(submit);
  director.stop();
  task.resolve(plan({ visual: 'shader' }));
  await pending;
  expect(requestTurn).not.toHaveBeenCalled();
});
it('用户在生成期间更换了底图，不允许把旧图的构图和光效写到新图上', async () => {
  const { director, stage } = await setup({ commitMusicDirectorTurn: async () => {} }, undefined, async () => [
    'photo',
  ]);
  const ready = deferred<void>(),
    pending = deferred<StudioTurnResult>();
  rs.mocked(requestTurn).mockImplementationOnce(() => {
    ready.resolve();
    return pending.promise;
  });
  const turn = director.submit({ ...submit, prompt: '氛围' });
  await ready.promise;
  stage.value = {
    ...stage.value,
    shaderId: 'image-backdrop',
    backgroundImage: {
      ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
      assetId: 'manual',
      url: '',
      width: 900,
      height: 900,
      fileName: 'new.png',
    },
  };
  pending.resolve({
    ...response(),
    output: {
      replyText: '',
      actions: [],
      artifacts: {
        fx: {
          fence: 'glsl',
          meta: 'key=fx',
          closed: true,
          content: '#version 300 es\nprecision highp float;\nout vec4 outColor;\nvoid main(){outColor=vec4(1.);}',
        },
      },
    },
  });
  await turn;
  expect(stage.value.backgroundImage?.assetId).toBe('manual');
  expect(director.messages.value.at(-1)?.snapshot).toBeUndefined();
  expect(director.messages.value.at(-1)?.content).toContain('切换了背景');
});

const setupTools = async () => {
  const commit = rs.fn(async (_input: CommitMusicDirectorTurnInput) => {});
  const { stage, director } = await setup(
    { commitMusicDirectorTurn: commit, appendMessages: async () => {} },
    undefined,
    async () => ['img-a'],
    [{ assetId: 'img-a', fileName: square.name }],
    true
  );
  stage.value = blankStage();
  return { stage, director, commit };
};
const binding = { callId: 'bind', tool: 'set_backdrop_image', args: { assetId: 'img-a' } };

it('工具调用重试使用原始倍率，同轮重发与重新生成不重复缩小，下一轮继续缩放', async () => {
  const { stage, director, commit } = await setupTools();
  stage.value = {
    ...blankStage(),
    shaderId: 'image-backdrop',
    backgroundImage: {
      ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
      assetId: 'img-a',
      zoom: 0.9,
      width: 796,
      height: 796,
      fileName: square.name,
      url: 'blob:test',
    },
  };
  rs.mocked(requestTurn).mockImplementation(async (_request, _signal, _onEvent, execute) => {
    const resize = { tool: 'update_backdrop_framing', args: { scaleBy: 0.8 } };
    await execute!([
      { callId: 'one', ...resize },
      { callId: 'two', ...resize },
    ]);
    return response();
  });
  const input = { ...submit, prompt: '缩小 20%' };
  await director.submit(input);
  expect(stage.value.backgroundImage?.zoom).toBe(0.72);
  const version = director.activeVersionId.value;
  await director.submit(input, true);
  expect(stage.value.backgroundImage?.zoom).toBe(0.72);
  expect(director.activeVersionId.value).toBe(version);
  expect(director.messages.value.at(-1)?.snapshot).toBeUndefined();
  const history = JSON.parse(JSON.stringify(director.messages.value));
  director.loadHistory(history, version);
  await director.submit(input, true);
  expect(stage.value.backgroundImage?.zoom).toBe(0.72);
  expect(director.activeVersionId.value).toBe(version);
  await director.submit({ ...input, prompt: '再缩小 20%' });
  expect(stage.value.backgroundImage?.zoom).toBe(0.576);
  expect(commit).toHaveBeenCalledTimes(4);
  expect(requestTask).not.toHaveBeenCalled();
});

it('工具回传后连接中断，仅保存已经验证的图片，不重新调用旧导演', async () => {
  const { stage, director, commit } = await setupTools();
  rs.mocked(requestTurn).mockImplementationOnce(async (_request, _signal, _onEvent, execute) => {
    await execute!([binding]);
    throw new Error('连接中断');
  });
  await director.submit(withPhoto);
  expect(commit).toHaveBeenCalledTimes(1);
  expect(stage.value.backgroundImage).toMatchObject({ assetId: 'img-a', zoom: 1, fitMode: 'contain' });
  expect(director.messages.value.at(-1)?.content).toContain('连接中断');
  expect(requestTask).not.toHaveBeenCalled();
});

it('主动停止时丢弃已验证的中间草稿，迟到的模型回复不得提交', async () => {
  const { stage, director, commit } = await setupTools();
  rs.mocked(requestTurn).mockImplementationOnce(async (_request, _signal, _onEvent, execute) => {
    await execute!([binding]);
    director.stop();
    return response();
  });
  await director.submit(withPhoto);
  expect(stage.value.shaderId).toBeNull();
  expect(commit).not.toHaveBeenCalled();
  expect(director.messages.value.at(-1)?.content).toContain('取消');
  expect(requestTask).not.toHaveBeenCalled();
});

it('执行期间换场再切回相同状态，旧实例的工具结果不能写入', async () => {
  const { stage, director } = await setupTools();
  rs.mocked(requestTurn).mockImplementationOnce(async (_request, _signal, _onEvent, execute) => {
    await execute!([binding]);
    const previous = stage.value;
    stage.value = { ...previous, shaderId: 'custom' };
    stage.value = previous;
    return response();
  });
  await director.submit(withPhoto);
  expect(stage.value.shaderId).toBeNull();
  expect(director.activeVersionId.value).toBeNull();
  expect(director.messages.value.at(-1)?.content).toContain('更换了舞台');
});

it('只有协议明确拒绝且尚未调用工具时才回退，网络错误不会重发', async () => {
  const { director, commit } = await setupTools();
  rs.mocked(requestTurn)
    .mockRejectedValueOnce(new Error('网络失败'))
    .mockRejectedValueOnce(new UnsupportedToolsError('协议不可用'))
    .mockResolvedValueOnce(overlay());
  await director.submit(withPhoto);
  expect(requestTask).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
  await director.submit(withPhoto);
  expect(requestTask).toHaveBeenCalledTimes(1);
  expect(commit).toHaveBeenCalledTimes(1);
});

it('模型只有口头确认时，手选底图未落实要给出实际结果，不新增版本', async () => {
  const { director, stage } = await setupTools();
  rs.mocked(requestTurn).mockResolvedValueOnce({ ...response(), output: { replyText: '已处理', actions: [] } });
  await director.submit({ ...withPhoto, attachments: [{ ...square, imageRole: 'background' }] });
  expect(director.messages.value.at(-1)?.content).toContain('没有应用手选的背景图片');
  expect(director.messages.value.at(-1)?.snapshot).toBeUndefined();
  expect(stage.value.shaderId).toBeNull();
  expect(requestTask).not.toHaveBeenCalled();
});

it('写入回执只描述实际完成的底图，只读轮先显示真实倍率再区分模型回答', async () => {
  const { director, stage } = await setupTools();
  rs.mocked(requestTurn)
    .mockImplementationOnce(async (_request, _signal, _onEvent, execute) => {
      await execute!([binding]);
      return { ...response(), output: { replyText: '已打开光效', actions: [] } };
    })
    .mockImplementationOnce(async (_request, _signal, _onEvent, execute) => {
      await execute!([{ tool: 'inspect_stage', callId: 'read', args: {} }]);
      return { ...response(), output: { replyText: '已缩小到 80%', actions: [] } };
    });
  await director.submit(withPhoto);
  expect(director.messages.value.at(-1)?.content).toContain('未叠加自定义光效');
  expect(director.messages.value.at(-1)?.content).not.toContain('已打开光效');
  await director.submit({ ...submit, prompt: '缩小 20%' });
  const last = director.messages.value.at(-1);
  expect(last?.content).toMatch(/^本轮未修改画面。.*100%/);
  expect(last?.snapshot).toBeUndefined();
  expect(stage.value.backgroundImage?.zoom).toBe(1);
});

it('任意措辞的跨图层编辑按实际增量回执，不能用原图倍率交差，不变不建版本', async () => {
  const { director, stage } = await setupTools();
  stage.value = {
    ...blankStage(),
    shaderId: 'custom',
    customFragmentShader: overlay().output.artifacts.fx.content,
    trackTitle: '旧城',
  };
  rs.mocked(requestTurn).mockImplementation(async (_request, _signal, _onEvent, execute) => {
    await execute!([
      { tool: 'set_foreground_visibility', callId: 'visibility', args: { progress: false, title: false } },
    ]);
    return { ...response(), output: { replyText: '已加一层光效', actions: [] } };
  });
  const edit = { ...submit, prompt: '只想听着歌看风景，片名和底下那条都收起来' };
  await director.submit(edit);
  expect(director.messages.value.at(-1)?.content).toBe('已隐藏进度条与时间码、曲名与歌手。');
  const version = director.activeVersionId.value;
  expect(version).toBeTruthy();
  await director.submit(edit);
  expect(director.activeVersionId.value).toBe(version);
  expect(director.messages.value.at(-1)?.snapshot).toBeUndefined();
  expect(stage.value.trackTitle).toBe('旧城');
});

it('兼容导演在灵感舞台也能独立控制前景，模型附带的越权改色被拦截', async () => {
  const { director, stage } = await setup({ commitMusicDirectorTurn: async () => {} });
  const original = stage.value;
  rs.mocked(requestTask).mockResolvedValueOnce(plan({ visual: 'keep', tools: ['set_foreground_visibility'] }));
  rs.mocked(requestTurn).mockResolvedValueOnce({
    ...response(),
    output: {
      replyText: '配色已调整',
      actions: [
        { tool: 'set_palette', args: { accent: '#ff0000' } },
        { tool: 'set_foreground_visibility', args: { progress: false } },
      ],
    },
  });
  await director.submit({ ...submit, prompt: '底下的计时不要了' });
  expect(rs.mocked(requestTask).mock.calls[0]?.[0].payload).toMatchObject({
    scene: { foreground: { progress: { enabled: true } } },
  });
  expect(stage.value).toEqual({ ...original, foreground: { progress: false } });
  expect(director.messages.value.at(-1)?.content).toBe('已隐藏进度条与时间码。');
});

it('导演隐藏前景时保留并发手调的另一个开关，不把手调成果写进回执', async () => {
  const { director, stage } = await setupTools();
  stage.value = {
    ...blankStage(),
    shaderId: 'custom',
    customFragmentShader: overlay().output.artifacts.fx.content,
    trackTitle: '远方',
  };
  rs.mocked(requestTurn).mockImplementationOnce(async (_request, _signal, _onEvent, execute) => {
    await execute!([{ tool: 'set_foreground_visibility', callId: 'edit', args: { progress: false } }]);
    stage.value = { ...stage.value, foreground: { title: false } };
    return response();
  });
  await director.submit(submit);
  expect(stage.value.foreground).toEqual({ title: false, progress: false });
  expect(director.messages.value.at(-1)?.content).toBe('已隐藏进度条与时间码。');
});

it('同一对象手调与生成冲突只保留手调字段，其他操作可独立提交', async () => {
  const { director, stage } = await setupTools();
  stage.value = {
    ...blankStage(),
    shaderId: 'custom',
    customFragmentShader: overlay().output.artifacts.fx.content,
    speed: 1,
  };
  rs.mocked(requestTurn).mockImplementationOnce(async (_request, _signal, _onEvent, execute) => {
    await execute!([
      { tool: 'set_stage_params', callId: 'move', args: { speed: 0.5 } },
      { tool: 'set_foreground_visibility', callId: 'track', args: { progress: false } },
    ]);
    stage.value = { ...stage.value, speed: 1.2 };
    return response();
  });
  await director.submit(submit);
  expect(stage.value.speed).toBe(1.2);
  expect(stage.value.foreground?.progress).toBe(false);
  expect(director.messages.value.at(-1)?.content).toContain('保留手动值');
  expect(director.messages.value.at(-1)?.content).not.toContain('动画速度');
});

it('空场景可以提前保存前景开关，不伪造画面快照或版本', async () => {
  const { director, stage, commit } = await setupTools();
  rs.mocked(requestTurn).mockImplementationOnce(async (_request, _signal, _event, execute) => {
    await execute!([{ callId: 'hide', tool: 'set_foreground_visibility', args: { progress: false } }]);
    return response();
  });
  await director.submit(withPhoto);
  expect(stage.value.foreground?.progress).toBe(false);
  expect(commit.mock.calls[0]?.[0].stage).toMatchObject({ shaderId: null, foreground: { progress: false } });
  expect(director.messages.value.at(-1)?.snapshot).toBeUndefined();
  expect(director.activeVersionId.value).toBeNull();
});

it('重开工程再生成时沿用最初构图，创作说明与事务回执分开', async () => {
  const { stage, director } = await setupTools();
  stage.value = {
    ...blankStage(),
    shaderId: 'image-backdrop',
    backgroundImage: {
      ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
      assetId: 'img-a',
      zoom: 1.2,
      fitMode: 'cover',
      width: 500,
      height: 500,
      fileName: square.name,
      url: 'blob:test',
    },
  };
  const modes: unknown[] = [];
  rs.mocked(requestTurn).mockImplementation(async (_req, _sig, _onEvent, execute) => {
    const [result] = await execute!([
      { callId: 'frame', tool: 'update_backdrop_framing', args: { fitMode: 'contain' } },
    ]);
    modes.push(result?.data?.before);
    return { ...response(), output: { replyText: '让构图保留完整的边缘。', actions: [] } };
  });
  await director.submit(submit);
  const version = director.activeVersionId.value;
  expect(director.messages.value.at(-1)?.designNote).toContain('边缘');
  director.loadHistory(JSON.parse(JSON.stringify(director.messages.value)), version);
  await director.submit(submit, true);
  expect(modes).toMatchObject([
    { backdrop: { fitMode: 'cover', zoom: 1.2 } },
    { backdrop: { fitMode: 'cover', zoom: 1.2 } },
  ]);
  expect(director.activeVersionId.value).toBe(version);
});

it('从空白工程选景，缺失动作由导演补交并保存一个版本', async () => {
  const { stage, director } = await setup({ commitMusicDirectorTurn: async () => {} });
  const prompt = '选一套适合低速爵士乐的画面';
  stage.value = createDefaultStageParams({ title: prompt, prompt, aspectRatio: '16:9' });
  rs.mocked(requestTask).mockResolvedValueOnce(plan({ visual: 'preset' }));
  const first = response();
  first.output.actions = [];
  const repair = response();
  repair.output.actions = [{ tool: 'set_shader', args: { shaderId: 'starry-piano-3d' }, repairIndex: 1 }];
  rs.mocked(requestTurn).mockResolvedValueOnce(first).mockResolvedValueOnce(repair);
  await director.submit({ ...submit, prompt });
  expect(rs.mocked(requestTurn).mock.calls[1]?.[0]).toMatchObject({
    type: 'studio-reflect',
    context: { editPlan: { visual: 'preset' } },
    diagnostics: [{ tool: 'set_shader' }],
  });
  expect(stage.value.shaderId).toBe('starry-piano-3d');
  expect(director.messages.value.at(-1)?.versionLabel).toBe('v1');
  expect(JSON.stringify(director.messages.value)).not.toContain('请仅补交');
});

it('兼容协议只在明确的图片操作中复用自动素材，手选参考和新附件优先级不变', () => {
  const stage = createDefaultStageParams({ title: '曲目', aspectRatio: '16:9' });
  const prior = { name: 'previous.png', role: 'auto' as const, assetId: 'photo-1' };
  expect(compileMusicDirection({ visual: 'image' }, stage, [], prior).background?.assetId).toBe('photo-1');
  expect(compileMusicDirection({ visual: 'preset' }, stage, [], prior).background).toBeUndefined();
  expect(() => compileMusicDirection({ visual: 'image' }, stage, [], { ...prior, role: 'reference' })).toThrow('指定');
  expect(
    compileMusicDirection({ visual: 'image' }, stage, [{ ...prior, assetId: 'photo-2' }], prior).background?.assetId
  ).toBe('photo-2');
});
