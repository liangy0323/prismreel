import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prismreel/shared';
import type { ExportMainMessage, ExportRendererMessage } from '@prismreel/shared';
import { createPinia, setActivePinia } from 'pinia';

import { ExportCanceledError, runMp4Export } from '../../src/engine/export/mp4-session';
import { MAX_PENDING_EXPORT_TASKS, useExportTasksStore } from '../../src/stores';
import type { ExportProgressSnapshot, ExportRunResult, ExportTaskHandle, ExportTaskMeta } from '../../src/types';

interface DeferredTaskControl {
  started: boolean;
  canceled: boolean;
  emitProgress: (progress: ExportProgressSnapshot) => void;
  resolve: (result: ExportRunResult) => void;
  reject: (error: unknown) => void;
  factory: (onProgress: (progress: ExportProgressSnapshot) => void) => ExportTaskHandle;
}

const createDeferredTask = (): DeferredTaskControl => {
  let resolvePromise!: (result: ExportRunResult) => void;
  let rejectPromise!: (error: unknown) => void;
  let progressSink: ((progress: ExportProgressSnapshot) => void) | null = null;

  const promise = new Promise<ExportRunResult>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  const control: DeferredTaskControl = {
    started: false,
    canceled: false,
    emitProgress: (progress) => {
      progressSink?.(progress);
    },
    resolve: (result) => resolvePromise(result),
    reject: (error) => rejectPromise(error),
    factory: (onProgress) => {
      control.started = true;
      progressSink = onProgress;
      return {
        promise,
        cancel: async () => {
          control.canceled = true;
          rejectPromise(new ExportCanceledError());
        },
      };
    },
  };
  return control;
};

const createMeta = (index: number): ExportTaskMeta => ({
  projectId: `proj-${index}`,
  title: `作品 ${index}`,
  aspectRatio: '16:9',
  resolution: '1080p',
  fps: 30,
});

const createResult = (index: number): ExportRunResult => ({
  outputPath: `C:\\Exports\\clip-${index}.mp4`,
  width: 1920,
  height: 1080,
  fps: 30,
  fileSizeBytes: 2_400_000,
  durationMs: 3200,
  encoderLabel: 'CPU · libx264',
});

const flushMicrotasks = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(() => {
  setActivePinia(createPinia());
});

afterEach(() => {
  rs.restoreAllMocks();
});

describe('全局后台导出队列 Store（useExportTasksStore）', () => {
  it('默认无任务时隐藏入口，支持串行调度并在达到 5 个上限时拒绝继续入队', async () => {
    const store = useExportTasksStore();
    expect(store.hasTasks).toBe(false);
    expect(store.hasActiveTasks).toBe(false);
    expect(store.pendingCount).toBe(0);
    expect(store.isPanelOpen).toBe(false);

    const controls = Array.from({ length: MAX_PENDING_EXPORT_TASKS + 1 }, () => createDeferredTask());

    const receipts = controls
      .slice(0, MAX_PENDING_EXPORT_TASKS)
      .map((ctrl, idx) => store.enqueueTask(createMeta(idx + 1), ctrl.factory));
    expect(receipts.every((r) => r.ok)).toBe(true);
    expect(receipts.map((r) => (r.ok ? r.position : -1))).toEqual([0, 1, 2, 3, 4]);

    expect(store.hasTasks).toBe(true);
    expect(store.hasActiveTasks).toBe(true);
    expect(store.pendingCount).toBe(MAX_PENDING_EXPORT_TASKS);
    expect(store.isQueueFull).toBe(true);

    // 仅第 1 个任务进入编码，其余严格排队等待。
    expect(controls[0]!.started).toBe(true);
    for (let i = 1; i < MAX_PENDING_EXPORT_TASKS; i += 1) {
      expect(controls[i]!.started).toBe(false);
    }

    // 超出 5 个待完成上限时直接拦截。
    const overflow = store.enqueueTask(createMeta(6), controls[MAX_PENDING_EXPORT_TASKS]!.factory);
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) {
      expect(overflow.reason).toContain(`${MAX_PENDING_EXPORT_TASKS}`);
    }
    expect(controls[MAX_PENDING_EXPORT_TASKS]!.started).toBe(false);
    expect(store.tasks.length).toBe(MAX_PENDING_EXPORT_TASKS);

    // 移除第 3 个排队任务后立即释放 1 个名额。
    const thirdId = receipts[2]!.ok ? receipts[2]!.taskId : '';
    await store.cancelTask(thirdId);
    expect(store.pendingCount).toBe(MAX_PENDING_EXPORT_TASKS - 1);
    expect(store.isQueueFull).toBe(false);

    // 释放名额后允许新任务入队。
    const accepted = store.enqueueTask(createMeta(6), controls[MAX_PENDING_EXPORT_TASKS]!.factory);
    expect(accepted.ok).toBe(true);
    expect(store.pendingCount).toBe(MAX_PENDING_EXPORT_TASKS);

    // 完成第 1 个任务后自动推进第 2 个任务，并将第 1 个移至已完成区。
    controls[0]!.emitProgress({
      phase: 'encoding',
      percent: 48,
      encodedFrames: 72,
      totalFrames: 150,
      fpsAchieved: 45,
      etaSec: 1.7,
      encoderLabel: 'CPU · libx264',
      pixelFormat: 'yuv420p',
    });
    expect(store.activeTask?.progress?.percent).toBe(48);

    controls[0]!.resolve(createResult(1));
    await flushMicrotasks();

    expect(controls[1]!.started).toBe(true);
    expect(store.activeTask?.title).toBe('作品 2');
    expect(store.finishedCount).toBe(1);
    expect(store.orderedTasks[0]?.status).toBe('exporting');
    expect(store.orderedTasks.at(-1)?.status).toBe('done');
    expect(store.orderedTasks.at(-1)?.result?.outputPath).toBe('C:\\Exports\\clip-1.mp4');
  });

  it('取消进行中任务不会留下失败记录，且异常失败不影响后续排队任务继续执行', async () => {
    const store = useExportTasksStore();
    const first = createDeferredTask();
    const second = createDeferredTask();
    const third = createDeferredTask();

    const r1 = store.enqueueTask(createMeta(1), first.factory);
    store.enqueueTask(createMeta(2), second.factory);
    store.enqueueTask(createMeta(3), third.factory);

    store.openPanel();
    expect(store.isPanelOpen).toBe(true);

    // 取消第 1 个正在导出的任务 → 直接移出列表并拉起第 2 个。
    await store.cancelTask(r1.ok ? r1.taskId : '');
    await flushMicrotasks();

    expect(first.canceled).toBe(true);
    expect(store.tasks.some((item) => item.title === '作品 1')).toBe(false);
    expect(second.started).toBe(true);
    expect(store.activeTask?.title).toBe('作品 2');

    // 第 2 个任务异常失败 → 记录错误态，但第 3 个仍照常推进。
    second.reject(new Error('模拟磁盘空间不足'));
    await flushMicrotasks();

    expect(store.tasks.find((item) => item.title === '作品 2')?.status).toBe('error');
    expect(store.tasks.find((item) => item.title === '作品 2')?.errorMessage).toBe('模拟磁盘空间不足');
    expect(third.started).toBe(true);

    // dismissTask 仅允许移除已完成/失败项，不会误删进行中任务。
    const activeId = store.activeTask!.id;
    store.dismissTask(activeId);
    expect(store.activeTask?.id).toBe(activeId);

    // 第 3 个完成后，清空已完成记录应自动收起面板并隐藏入口。
    third.resolve(createResult(3));
    await flushMicrotasks();
    expect(store.hasActiveTasks).toBe(false);
    expect(store.finishedCount).toBe(2);

    store.clearFinished();
    expect(store.hasTasks).toBe(false);
    expect(store.isPanelOpen).toBe(false);
  });

  it('删除作品前可按 projectId 取消该工程全部排队与导出中任务，不影响其他工程', async () => {
    const store = useExportTasksStore();
    const p1Active = createDeferredTask();
    const p2Queued = createDeferredTask();
    const p1Queued = createDeferredTask();

    store.enqueueTask({ ...createMeta(1), projectId: 'proj-A' }, p1Active.factory);
    store.enqueueTask({ ...createMeta(2), projectId: 'proj-B' }, p2Queued.factory);
    store.enqueueTask({ ...createMeta(3), projectId: 'proj-A' }, p1Queued.factory);

    expect(store.hasPendingTasksForProject('proj-A')).toBe(true);
    expect(store.hasPendingTasksForProject('proj-B')).toBe(true);
    expect(store.hasPendingTasksForProject('proj-C')).toBe(false);

    await store.cancelTasksForProject('proj-A');
    await flushMicrotasks();

    expect(p1Active.canceled).toBe(true);
    expect(p1Queued.started).toBe(false);
    expect(store.hasPendingTasksForProject('proj-A')).toBe(false);
    expect(p2Queued.started).toBe(true);
    expect(store.activeTask?.projectId).toBe('proj-B');
  });
});

describe('MP4 导出会话终态协议（runMp4Export）', () => {
  afterEach(() => {
    rs.unstubAllGlobals();
  });

  it('已进入 committing 提交窗口后触发取消，仍以主进程 done 终态完成而非误报已取消', async () => {
    const listeners = new Set<(event: MessageEvent) => void>();
    const channel = new MessageChannel();
    const hostPort = channel.port1;
    const rendererPort = channel.port2;
    let resolveHostCancel!: () => void;
    const hostCancelDone = new Promise<void>((resolve) => {
      resolveHostCancel = resolve;
    });
    const progressPhases: string[] = [];

    const mockWindow = {
      addEventListener: (_type: string, fn: (event: MessageEvent) => void) => listeners.add(fn),
      removeEventListener: (_type: string, fn: (event: MessageEvent) => void) => listeners.delete(fn),
      electronAPI: {
        export: {
          start: async () => {
            queueMicrotask(() => {
              for (const fn of listeners) {
                fn({
                  source: mockWindow,
                  data: { tag: PORT_BRIDGE_TAG, channel: IPC_CHANNELS.EXPORT_PORT },
                  ports: [rendererPort],
                } as unknown as MessageEvent);
              }
            });
            return {
              ok: true,
              encoder: { codec: 'libx264', label: 'CPU · libx264', isHardware: false },
            };
          },
          cancel: async () => {
            // 模拟主进程已处于 committing：忽略取消、完成原子替换并下发 done。
            hostPort.postMessage({
              type: 'done',
              outputPath: 'C:\\Exports\\committed.mp4',
              durationMs: 1200,
              fileSizeBytes: 512_000,
            } satisfies ExportMainMessage);
            resolveHostCancel();
          },
        },
      },
    };
    rs.stubGlobal('window', mockWindow);

    let finishReceived!: () => void;
    const waitFinish = new Promise<void>((resolve) => {
      finishReceived = resolve;
    });

    hostPort.onmessage = ({ data }: MessageEvent<ExportRendererMessage>) => {
      if (data.type === 'frame') {
        hostPort.postMessage({ type: 'ack', seq: data.seq, encodedFrames: data.seq + 1 } satisfies ExportMainMessage);
      } else if (data.type === 'finish') {
        hostPort.postMessage({ type: 'finalizing' } satisfies ExportMainMessage);
        hostPort.postMessage({ type: 'committing' } satisfies ExportMainMessage);
        finishReceived();
      }
    };
    hostPort.start();

    const handle = runMp4Export({
      start: {
        width: 320,
        height: 180,
        fps: 30,
        quality: 'standard',
        durationSec: 1 / 30,
        pixelFormat: 'rgba',
        preferHardwareEncoder: false,
      },
      produceFrame: async () => new ArrayBuffer(320 * 180 * 4),
      onProgress: (p) => progressPhases.push(p.phase),
    });

    // 等通道就绪后下发 ready
    await flushMicrotasks();
    hostPort.postMessage({ type: 'ready', initialCredits: 2 } satisfies ExportMainMessage);

    await waitFinish;
    await handle.cancel();
    await hostCancelDone;

    const result = await handle.promise;
    expect(result.outputPath).toBe('C:\\Exports\\committed.mp4');
    expect(progressPhases).toContain('committing');
    hostPort.close();
  });
});
