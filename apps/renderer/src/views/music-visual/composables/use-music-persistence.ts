import type { MusicPersistenceController } from '@/types';
import type { MusicProjectPatch } from '@prismreel/shared';
import { persistentStage, useMusicProjects } from '@/stores';
import { getElectronApi, toIpcPayload } from '@/utils';

/**
 * 仅比较可持久化数据。图片解码、切页恢复和重复广播不改变最近作品排序。
 */
export const useMusicPersistence = (
  id: string,
  read: () => MusicProjectPatch,
  wait: () => Promise<unknown> | undefined
): MusicPersistenceController => {
  const projects = useMusicProjects();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const saving = ref(false);
  const saveError = ref('');
  let baseline = '';
  let queued = 0;
  let revision = 0;
  let unmounted = false;
  const snapshot = () => {
    const patch = read();
    return toIpcPayload({ ...patch, stage: patch.stage ? persistentStage(patch.stage) : undefined });
  };
  const fingerprint = () => JSON.stringify(snapshot());
  const flush = async (force = false) => {
    clearTimeout(timer);
    const request = ++revision;
    // 在任何 await 之前同步抓取快照，避免卸载时 releaseLocalAudio() 等清理步骤把 audioId 置空。
    const preWaitData = snapshot();
    saving.value = true;
    saveError.value = '';
    try {
      const pending = wait();
      if (pending) await pending;
      const data = unmounted ? preWaitData : snapshot();
      const key = JSON.stringify(data);
      // 写入中撤销到旧值时仍需排队覆盖，不能拿旧基线跳过。
      if (!force && !queued && key === baseline) return;
      queued++;
      try {
        await projects.save(id, data);
        baseline = key;
      } finally {
        queued--;
      }
    } catch (error) {
      if (request === revision)
        saveError.value = error instanceof Error && error.message ? error.message : '无法保存本地工程。';
      throw error;
    } finally {
      if (request === revision) saving.value = false;
    }
  };
  const beforeUnload = (event: BeforeUnloadEvent) => {
    clearTimeout(timer);
    const data = snapshot();
    if (!queued && JSON.stringify(data) === baseline) return;
    const api = getElectronApi()?.musicVisual;
    if (api && !api.flushBeforeUnload(id, data)) {
      event.preventDefault();
      event.returnValue = true;
      saveError.value = '保存未完成，请重试。';
      saving.value = false;
      projects.report(new Error(saveError.value));
    }
  };
  const start = () => {
    baseline = fingerprint();
    watch(fingerprint, (key) => {
      clearTimeout(timer);
      revision++;
      saving.value = key !== baseline || queued > 0;
      saveError.value = '';
      if (saving.value) timer = setTimeout(() => void flush().catch(projects.report), 180);
    });
    window.addEventListener('beforeunload', beforeUnload);
  };
  onBeforeUnmount(() => {
    unmounted = true;
    window.removeEventListener('beforeunload', beforeUnload);
    clearTimeout(timer);
  });
  return { flush, start, saving, saveError };
};
