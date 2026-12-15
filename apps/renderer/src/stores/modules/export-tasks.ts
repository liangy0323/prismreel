import { toast } from '@/composables';
import { ExportCanceledError } from '@/engine/export/mp4-session';
import type {
  ExportDialogStartPayload,
  ExportEnqueueResult,
  ExportProgressSnapshot,
  ExportSnapshot,
  ExportTaskHandle,
  ExportTaskItem,
  ExportTaskMeta,
} from '@/types';
import { getElectronApi } from '@/utils';
import {
  freezeMusicExportSnapshot,
  startMusicExportTask,
  validateMusicExportSnapshot,
} from '@/views/music-visual/domain/music-export-runner';

/**
 * 同时允许存在于待完成队列（导出中 + 排队中）的最大导出任务数。
 * 编码端固定串行 1 路执行以保护 GPU/NVENC 吞吐，上限 5 个用于控制挂起快照的音频缓冲内存占用。
 */
export const MAX_PENDING_EXPORT_TASKS = 5;

/**
 * 悬浮任务面板保留的最大已完成/失败历史记录数。
 */
const MAX_FINISHED_EXPORT_TASKS = 20;

/**
 * 全局后台导出任务队列 Store
 *
 * 脱离具体作品页面生命周期运行：用户提交导出后立刻关闭配置弹窗继续创作其他作品，
 * 队列自动串行调度本地 FFmpeg 编码并驱动右下角任务悬浮按钮与全局退出保护。
 */
export const useExportTasksStore = defineStore('exportTasks', () => {
  const tasks = ref<ExportTaskItem[]>([]);
  const isPanelOpen = ref(false);
  const lastEnqueuedAt = ref(0);

  // 非响应式运行句柄与任务工厂：避免将 AudioBuffer、AbortController 或 MessagePort 纳入 Vue Proxy。
  const pendingFactories = new Map<string, (onProgress: (p: ExportProgressSnapshot) => void) => ExportTaskHandle>();
  let activeExecution: { id: string; handle: ExportTaskHandle } | null = null;
  let taskSeq = 0;

  const hasTasks = computed(() => tasks.value.length > 0);
  const activeTask = computed(() => tasks.value.find((item) => item.status === 'exporting') ?? null);
  const queuedTasks = computed(() => tasks.value.filter((item) => item.status === 'queued'));
  const pendingCount = computed(
    () => tasks.value.filter((item) => item.status === 'exporting' || item.status === 'queued').length
  );
  const finishedCount = computed(
    () => tasks.value.filter((item) => item.status === 'done' || item.status === 'error').length
  );
  const hasActiveTasks = computed(() => pendingCount.value > 0);
  const isQueueFull = computed(() => pendingCount.value >= MAX_PENDING_EXPORT_TASKS);

  /**
   * 列表展示顺序：导出中置顶 → 排队中按先进先出排序 → 已完成/失败按最新完成倒序。
   */
  const orderedTasks = computed<ExportTaskItem[]>(() => {
    const exporting: ExportTaskItem[] = [];
    const queued: ExportTaskItem[] = [];
    const finished: ExportTaskItem[] = [];
    for (const item of tasks.value) {
      if (item.status === 'exporting') exporting.push(item);
      else if (item.status === 'queued') queued.push(item);
      else finished.push(item);
    }
    finished.reverse();
    return [...exporting, ...queued, ...finished];
  });

  const pruneFinishedHistory = (): void => {
    const finished = tasks.value.filter((item) => item.status === 'done' || item.status === 'error');
    if (finished.length <= MAX_FINISHED_EXPORT_TASKS) return;
    const dropIds = new Set(finished.slice(0, finished.length - MAX_FINISHED_EXPORT_TASKS).map((item) => item.id));
    tasks.value = tasks.value.filter((item) => !dropIds.has(item.id));
  };

  const syncEmptyPanel = (): void => {
    if (tasks.value.length === 0) isPanelOpen.value = false;
  };

  const pumpQueue = (): void => {
    if (activeExecution) return;
    const next = tasks.value.find((item) => item.status === 'queued');
    if (!next) return;
    const factory = pendingFactories.get(next.id);
    if (!factory) {
      tasks.value = tasks.value.filter((item) => item.id !== next.id);
      syncEmptyPanel();
      pumpQueue();
      return;
    }
    pendingFactories.delete(next.id);
    next.status = 'exporting';
    next.errorMessage = '';

    const handle = factory((progress) => {
      if (next.status === 'exporting') {
        next.progress = progress;
      }
    });
    activeExecution = { id: next.id, handle };

    void handle.promise
      .then((result) => {
        next.status = 'done';
        next.result = result;
        if (next.progress) {
          next.progress = {
            ...next.progress,
            phase: 'finalizing',
            encodedFrames: next.progress.totalFrames,
            percent: 100,
            etaSec: 0,
          };
        }
        toast.success(`「${next.title}」导出完成`);
      })
      .catch((cause: unknown) => {
        if (cause instanceof ExportCanceledError) {
          tasks.value = tasks.value.filter((item) => item.id !== next.id);
          toast.info(`已取消「${next.title}」导出`);
          return;
        }
        next.status = 'error';
        next.errorMessage = cause instanceof Error ? cause.message : '导出失败。';
        toast.error(`「${next.title}」导出失败：${next.errorMessage}`);
      })
      .finally(() => {
        if (activeExecution?.id === next.id) {
          activeExecution = null;
        }
        pruneFinishedHistory();
        syncEmptyPanel();
        pumpQueue();
      });
  };

  /**
   * 通用任务入队入口（便于各工坊复用与无 WebGL 单元测试）。
   */
  const enqueueTask = (
    meta: ExportTaskMeta,
    factory: (onProgress: (progress: ExportProgressSnapshot) => void) => ExportTaskHandle
  ): ExportEnqueueResult => {
    if (pendingCount.value >= MAX_PENDING_EXPORT_TASKS) {
      return {
        ok: false,
        reason: `导出队列已满（最多同时 ${MAX_PENDING_EXPORT_TASKS} 个待完成任务），请等待部分完成或取消后再添加。`,
      };
    }

    const position = pendingCount.value;
    const id = `export-${Date.now()}-${++taskSeq}`;
    const item: ExportTaskItem = {
      id,
      projectId: meta.projectId,
      title: meta.title.trim() || '未命名作品',
      aspectRatio: meta.aspectRatio,
      resolution: meta.resolution,
      fps: meta.fps,
      status: 'queued',
      createdAt: Date.now(),
      progress: null,
      result: null,
      errorMessage: '',
    };

    pendingFactories.set(id, factory);
    tasks.value.push(item);
    lastEnqueuedAt.value = Date.now();
    pumpQueue();
    return { ok: true, taskId: id, position };
  };

  /**
   * 校验并提交一个音乐视效后台导出任务。
   */
  const enqueueMusicExport = (snapshot: ExportSnapshot, options: ExportDialogStartPayload): ExportEnqueueResult => {
    const validationError = validateMusicExportSnapshot(snapshot);
    if (validationError) {
      return { ok: false, reason: validationError };
    }
    const frozenSnapshot = freezeMusicExportSnapshot(snapshot);
    const frozenOptions: ExportDialogStartPayload = { ...options };
    const title = frozenSnapshot.stage.trackTitle.trim() || frozenSnapshot.projectTitle.trim() || '音乐视效';
    return enqueueTask(
      {
        projectId: frozenSnapshot.projectId,
        title,
        aspectRatio: frozenSnapshot.stage.aspectRatio,
        resolution: frozenOptions.resolution,
        fps: frozenOptions.fps,
      },
      (onProgress) => startMusicExportTask(frozenSnapshot, frozenOptions, onProgress)
    );
  };

  /**
   * 取消正在导出或正在排队的单条任务；取消后自动拉起下一条排队任务。
   */
  const cancelTask = async (taskId: string): Promise<void> => {
    const target = tasks.value.find((item) => item.id === taskId);
    if (!target) return;
    if (target.status === 'queued') {
      pendingFactories.delete(taskId);
      tasks.value = tasks.value.filter((item) => item.id !== taskId);
      syncEmptyPanel();
      toast.info(`已将「${target.title}」移出导出队列`);
      return;
    }
    if (target.status === 'exporting' && activeExecution?.id === taskId) {
      await activeExecution.handle.cancel();
    }
  };

  /**
   * 检查指定工程是否仍有正在导出或排队中的后台任务。
   */
  const hasPendingTasksForProject = (projectId: string): boolean =>
    tasks.value.some(
      (item) => item.projectId === projectId && (item.status === 'exporting' || item.status === 'queued')
    );

  /**
   * 取消并移除指定工程名下全部待完成导出任务（用于删除工程前释放素材占用）。
   */
  const cancelTasksForProject = async (projectId: string): Promise<void> => {
    const queuedIds = tasks.value
      .filter((item) => item.projectId === projectId && item.status === 'queued')
      .map((item) => item.id);
    if (queuedIds.length > 0) {
      const dropSet = new Set(queuedIds);
      for (const id of queuedIds) {
        pendingFactories.delete(id);
      }
      tasks.value = tasks.value.filter((item) => !dropSet.has(item.id));
    }

    const active = tasks.value.find((item) => item.projectId === projectId && item.status === 'exporting');
    if (active && activeExecution?.id === active.id) {
      await activeExecution.handle.cancel();
    }
    syncEmptyPanel();
  };

  /**
   * 从面板移除单条已完成或失败的记录。
   */
  const dismissTask = (taskId: string): void => {
    const target = tasks.value.find((item) => item.id === taskId);
    if (!target || target.status === 'exporting' || target.status === 'queued') return;
    tasks.value = tasks.value.filter((item) => item.id !== taskId);
    syncEmptyPanel();
  };

  /**
   * 清空全部已完成或失败的历史记录；若队列已空则自动隐藏悬浮入口。
   */
  const clearFinished = (): void => {
    tasks.value = tasks.value.filter((item) => item.status === 'exporting' || item.status === 'queued');
    syncEmptyPanel();
  };

  /**
   * 在系统文件管理器中定位指定导出成片。
   */
  const revealTaskFile = async (outputPath: string): Promise<void> => {
    const ok = await getElectronApi()
      ?.export.revealFile(outputPath)
      .catch(() => false);
    if (!ok) toast.warning('无法定位导出文件，文件可能已被移动或删除。');
  };

  const openPanel = (): void => {
    if (!hasTasks.value) return;
    isPanelOpen.value = true;
  };

  const togglePanel = (): void => {
    if (!hasTasks.value) {
      isPanelOpen.value = false;
      return;
    }
    isPanelOpen.value = !isPanelOpen.value;
  };

  const closePanel = (): void => {
    isPanelOpen.value = false;
  };

  return {
    tasks,
    orderedTasks,
    isPanelOpen,
    lastEnqueuedAt,
    hasTasks,
    activeTask,
    queuedTasks,
    pendingCount,
    finishedCount,
    hasActiveTasks,
    isQueueFull,
    enqueueTask,
    enqueueMusicExport,
    cancelTask,
    hasPendingTasksForProject,
    cancelTasksForProject,
    dismissTask,
    clearFinished,
    revealTaskFile,
    openPanel,
    togglePanel,
    closePanel,
  };
});
