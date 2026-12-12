import type { MusicPersistenceController } from '@/types';
import type { MusicProjectPatch } from '@prismreel/shared';
import { persistentStage, useMusicProjects } from '@/stores/modules/music-projects';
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
  let baseline = '';
  let queued = 0;
  const snapshot = () => {
    const patch = read();
    return toIpcPayload({ ...patch, stage: patch.stage ? persistentStage(patch.stage) : undefined });
  };
  const fingerprint = () => JSON.stringify(snapshot());
  const flush = async (force = false) => {
    clearTimeout(timer);
    const pending = wait();
    if (pending) await pending;
    const data = snapshot(),
      key = JSON.stringify(data);
    if (!force && key === baseline) return;
    queued++;
    try {
      await projects.save(id, data);
      baseline = key;
    } finally {
      queued--;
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
      projects.report(new Error('保存未完成，请重试。'));
    }
  };
  const start = () => {
    baseline = fingerprint();
    watch(fingerprint, (key) => {
      clearTimeout(timer);
      if (key !== baseline || queued) timer = setTimeout(() => void flush().catch(projects.report), 180);
    });
    window.addEventListener('beforeunload', beforeUnload);
  };
  onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', beforeUnload);
    clearTimeout(timer);
  });
  return { flush, start };
};
