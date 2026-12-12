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
const setup = async (api: object, flushEdits = async () => {}) => {
  rs.stubGlobal('window', { electronAPI: { musicVisual: api } });
  const stage = ref(createDefaultStageParams({ title: 'test', aspectRatio: '9:16' }));
  let director!: ReturnType<typeof useMusicDirector>;
  const app = createSSRApp({
    setup() {
      director = useMusicDirector({
        projectId: 'old',
        stage,
        context: () => ({}),
        flushEdits,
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
