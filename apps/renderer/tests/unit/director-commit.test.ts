import { afterEach, expect, it, rs } from '@rstest/core';
import { createPinia } from 'pinia';
import { createRenderer, ref } from 'vue';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prismreel/shared';
import type { CommitMusicDirectorTurnInput, StudioTurnResult } from '@prismreel/shared';

import { DirectorClientError, requestTurn } from '../../src/agent';
import { createDefaultStageParams } from '../../src/data/music-inspirations';
import { useMusicDirector } from '../../src/views/music-visual/composables/use-music-director';

rs.mock('../../src/agent/modules/agent-client', () => ({
  requestTurn: rs.fn(),
  closeToolSession: rs.fn(),
  DirectorClientError: class extends Error {
    public constructor(
      message: string,
      public readonly code: string
    ) {
      super(message);
    }
  },
}));

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const turnResult = (replyText: string): StudioTurnResult => ({
  type: 'turn-result',
  requestId: 'test',
  studioId: 'music-visual',
  modelName: '本地测试模型',
  durationMs: 12,
  output: { replyText },
});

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
  options: {
    flushEdits?: () => Promise<void>;
    prepareContext?: () => Promise<void | string[]>;
    imageAssets?: { assetId: string; fileName: string }[];
    initialEmpty?: boolean;
  } = {}
) => {
  rs.stubGlobal('window', { electronAPI: { musicVisual: api } });
  const stage = ref(
    createDefaultStageParams({
      title: 'test',
      ...(options.initialEmpty ? { prompt: '原创' } : {}),
      aspectRatio: '16:9',
    })
  );
  let director!: ReturnType<typeof useMusicDirector>;
  const app = createApp({
    setup() {
      director = useMusicDirector({
        projectId: 'proj-1',
        stage,
        context: () => ({ imageAssets: options.imageAssets ?? [] }),
        flushEdits: options.flushEdits ?? (async () => {}),
        prepareContext: options.prepareContext,
        compile: {
          shader: () => ({ ok: true }),
          scene: async () => ({ ok: true }),
          imageAsset: async (assetId) => ({
            ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
            assetId,
            fileName: options.imageAssets?.find((item) => item.assetId === assetId)?.fileName ?? assetId + '.jpg',
            url: 'blob:test',
            width: 1920,
            height: 1080,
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

it('纯自然语言问答零工具调用时不修改舞台、不建假版本，直接呈现模型回复', async () => {
  const commits: CommitMusicDirectorTurnInput[] = [];
  const { stage, director } = await setup({
    commitMusicDirectorTurn: async (input: CommitMusicDirectorTurnInput) => commits.push(input),
  });
  const before = stage.value;
  rs.mocked(requestTurn).mockResolvedValue(
    turnResult('我可以为你设计三套不同情绪的方案：1. 雨夜极光 2. 温暖胶片 3. 赛博霓虹。')
  );
  await director.submit({ modelId: null, prompt: '先别改画面，给我三个视觉思路', attachments: [] });
  expect(stage.value).toBe(before);
  expect(commits[0]?.activeVersionId).toBeNull();
  expect(commits[0]?.messages[1]?.snapshot).toBeUndefined();
  expect(commits[0]?.messages[1]?.content).toContain('雨夜极光');
});

it('预算触顶（BUDGET_EXCEEDED）或网络中断时绝不提交残缺草稿，原舞台完好无损', async () => {
  const commits: CommitMusicDirectorTurnInput[] = [];
  const appended: unknown[] = [];
  const { stage, director } = await setup({
    commitMusicDirectorTurn: async (input: CommitMusicDirectorTurnInput) => commits.push(input),
    appendMessages: async (_id: string, msgs: unknown[]) => appended.push(msgs),
  });
  const before = stage.value;
  rs.mocked(requestTurn).mockImplementation(async (_req, _sig, _onEvent, execute) => {
    // 模拟首步修改了底图，随后触顶报错
    await execute([{ callId: 'c1', tool: 'set_stage_params', args: { speed: 1.8 } }]);
    throw new DirectorClientError('本轮已达到执行上限，已保留原舞台。', 'BUDGET_EXCEEDED');
  });
  await director.submit({ modelId: null, prompt: '三张图轮播', attachments: [] });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(commits).toHaveLength(0);
  expect(stage.value).toBe(before);
  expect(appended).toHaveLength(1);
  expect(director.messages.value.at(-1)?.content).toContain('达到执行上限');
});

it('三图轮播 + 跨轮无附件追问换序：历史消息自动保留有序 assetId 标签且回执如实反映素材顺序', async () => {
  const commits: CommitMusicDirectorTurnInput[] = [];
  const { stage, director } = await setup(
    {
      commitMusicDirectorTurn: async (input: CommitMusicDirectorTurnInput) => commits.push(input),
    },
    {
      initialEmpty: true,
      prepareContext: async () => ['img_1', 'img_2', 'img_3'],
      imageAssets: [
        { assetId: 'img_1', fileName: '01.jpg' },
        { assetId: 'img_2', fileName: '02.jpg' },
        { assetId: 'img_3', fileName: '03.jpg' },
      ],
    }
  );
  rs.mocked(requestTurn).mockImplementationOnce(async (_req, _sig, onEvent, execute) => {
    onEvent({ type: 'reasoning-delta', requestId: 'r1', chunk: '规划三图循环分镜' });
    await execute([
      {
        callId: 'sb-1',
        tool: 'set_storyboard',
        args: {
          enabled: true,
          loop: true,
          sections: [
            { id: 's1', label: '图1', startSec: 0, endSec: 6, visual: { type: 'image', assetId: 'img_1' } },
            { id: 's2', label: '图2', startSec: 6, endSec: 12, visual: { type: 'image', assetId: 'img_2' } },
            { id: 's3', label: '图3', startSec: 12, endSec: 18, visual: { type: 'image', assetId: 'img_3' } },
          ],
        },
      },
    ]);
    return turnResult('已按三张图的顺序开启 6 秒轮播。');
  });

  await director.submit({
    modelId: null,
    prompt: '这三张图片轮播作为场景的背景',
    attachments: [
      {
        id: 'f1',
        kind: 'image',
        name: '01.jpg',
        size: 128,
        mimeType: 'image/jpeg',
        localPath: null,
        file: new File([], '01.jpg'),
        imageRole: 'auto',
      },
      {
        id: 'f2',
        kind: 'image',
        name: '02.jpg',
        size: 128,
        mimeType: 'image/jpeg',
        localPath: null,
        file: new File([], '02.jpg'),
        imageRole: 'auto',
      },
      {
        id: 'f3',
        kind: 'image',
        name: '03.jpg',
        size: 128,
        mimeType: 'image/jpeg',
        localPath: null,
        file: new File([], '03.jpg'),
        imageRole: 'auto',
      },
    ],
  });
  expect(stage.value.storyboard?.loop).toBe(true);
  expect(stage.value.storyboard?.sections.map((s) => s.scenePatch.backgroundImagePatch?.assetId)).toEqual([
    'img_1',
    'img_2',
    'img_3',
  ]);
  expect(commits[0]?.messages[1]?.content).toContain('01.jpg → 02.jpg → 03.jpg');

  // 次轮空附件追问：验证发给模型的 history 自动带上了首轮有序图片标签
  let capturedHistory: unknown[] = [];
  rs.mocked(requestTurn).mockImplementationOnce(async (req, _sig, _onEvent, execute) => {
    capturedHistory = req.history;
    await execute([
      {
        callId: 'sb-2',
        tool: 'set_storyboard',
        args: {
          enabled: true,
          loop: true,
          sections: [
            { id: 's1', label: '图3', startSec: 0, endSec: 8, visual: { type: 'image', assetId: 'img_3' } },
            { id: 's2', label: '图1', startSec: 8, endSec: 16, visual: { type: 'image', assetId: 'img_1' } },
          ],
        },
      },
    ]);
    return turnResult('已改为图3与图1每 8 秒循环。');
  });
  await director.submit({ modelId: null, prompt: '只要第三张和第一张，每张 8 秒', attachments: [] });
  expect(JSON.stringify(capturedHistory[0])).toContain('1=img_1(01.jpg, role=auto)');
  expect(JSON.stringify(capturedHistory[0])).toContain('3=img_3(03.jpg, role=auto)');
  expect(stage.value.storyboard?.sections.map((s) => s.scenePatch.backgroundImagePatch?.assetId)).toEqual([
    'img_3',
    'img_1',
  ]);
});

it('AI 生成期间用户手动调整冲突字段被保留，非冲突字段正常合并落盘', async () => {
  const commits: CommitMusicDirectorTurnInput[] = [];
  const gate = deferred<void>();
  const { stage, director } = await setup({
    commitMusicDirectorTurn: async (input: CommitMusicDirectorTurnInput) => commits.push(input),
  });
  rs.mocked(requestTurn).mockImplementation(async (_req, _sig, _onEvent, execute) => {
    await execute([{ callId: 'p1', tool: 'set_stage_params', args: { intensity: 0.6, speed: 1.5 } }]);
    await gate.promise;
    return turnResult('已调整律动与速度。');
  });
  const pending = director.submit({ modelId: null, prompt: '调慢律动、加快速度', attachments: [] });
  await Promise.resolve();
  // 生成期间用户手动把 intensity 改成了 1.45
  stage.value = { ...stage.value, intensity: 1.45 };
  gate.resolve();
  await pending;

  expect(stage.value.intensity).toBe(1.45);
  expect(stage.value.speed).toBe(1.5);
  expect(commits[0]?.messages[1]?.actionTrace?.some((row) => row.tool === 'merge' && row.label === 'intensity')).toBe(
    true
  );
});
