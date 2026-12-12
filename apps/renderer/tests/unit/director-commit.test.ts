import { afterEach, expect, it, rs } from '@rstest/core';
import { createSSRApp, ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createPinia } from 'pinia';
import type { CommitMusicDirectorTurnInput, StudioTurnResult } from '@prismreel/shared';
import { requestTurn } from '../../src/agent/agent-client';
import { createDefaultStageParams } from '../../src/data/music-inspirations';
import { useMusicDirector } from '../../src/views/music-visual/composables/use-music-director';

rs.mock('../../src/agent/agent-client', () => ({ requestTurn: rs.fn() }));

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
const setup = async (api: object, flushEdits = async () => {}, prepareContext?: () => Promise<void>) => {
  rs.stubGlobal('window', { electronAPI: { musicVisual: api } });
  const stage = ref(createDefaultStageParams({ title: 'test', aspectRatio: '9:16' }));
  let director!: ReturnType<typeof useMusicDirector>;
  const app = createSSRApp({
    setup() {
      director = useMusicDirector({
        projectId: 'old',
        original: true,
        stage,
        context: () => ({}),
        flushEdits,
        prepareContext,
        compile: { shader: () => ({ ok: true }), scene: async () => ({ ok: true }) },
      });
      return () => null;
    },
  });
  app.use(createPinia());
  await renderToString(app);
  return { stage, director };
};
afterEach(() => {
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
  rs.mocked(requestTurn).mockImplementation(() => late.promise);
  const stopped = director.submit(submit);
  director.stop();
  late.resolve(response());
  await stopped;
  expect(append).toHaveBeenCalledTimes(1);
  expect(append).toHaveBeenCalledWith('old', [
    expect.objectContaining({ role: 'user' }),
    expect.objectContaining({ role: 'director', content: '已取消本轮生成。' }),
  ]);
  const next = deferred<StudioTurnResult>();
  rs.mocked(requestTurn).mockImplementation(() => next.promise);
  const switched = director.submit(submit);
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
