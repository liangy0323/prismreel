import { afterEach, expect, it, rs } from '@rstest/core';
import { createPinia } from 'pinia';
import { createSSRApp, nextTick, ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { useMusicPersistence } from '../../src/views/music-visual/composables/use-music-persistence';

const setup = async (saveProject: (id: string, patch: { title: string }) => Promise<unknown>) => {
  rs.stubGlobal('window', { electronAPI: { musicVisual: { saveProject } }, addEventListener: rs.fn() });
  const title = ref('原名');
  let controller!: ReturnType<typeof useMusicPersistence>;
  const app = createSSRApp({
    setup() {
      controller = useMusicPersistence(
        'project',
        () => ({ title: title.value }),
        () => undefined
      );
      return () => null;
    },
  });
  app.use(createPinia());
  await renderToString(app);
  controller.start();
  return { title, ...controller };
};

afterEach(() => {
  rs.unstubAllGlobals();
});

it('旧写入完成不能清除新编辑的保存状态，撤销到旧值也要覆盖在途写入', async () => {
  const writes: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const { title, saving, flush } = await setup(async (_, patch) => {
    writes.push(patch.title);
    await gate;
    return patch;
  });
  title.value = '第一次改名';
  await nextTick();
  expect(saving.value).toBe(true);
  const first = flush();
  title.value = '原名';
  await nextTick();
  const second = flush();
  release();
  await first;
  expect(saving.value).toBe(true);
  await second;
  expect(writes).toEqual(['第一次改名', '原名']);
  expect(saving.value).toBe(false);
});

it('失败时保留原因和待保存数据，重试成功才清除失败状态', async () => {
  let fail = true;
  const { title, saving, saveError, flush } = await setup(async (_, patch) => {
    if (fail) throw new Error('磁盘空间不足');
    return patch;
  });
  title.value = '新标题';
  await nextTick();
  await expect(flush()).rejects.toThrow('磁盘空间不足');
  expect(saving.value).toBe(false);
  expect(saveError.value).toBe('磁盘空间不足');
  fail = false;
  await flush(true);
  expect(saveError.value).toBe('');
  expect(saving.value).toBe(false);
});
