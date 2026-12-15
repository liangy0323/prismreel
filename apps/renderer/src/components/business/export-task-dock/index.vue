<template>
  <transition name="export-dock">
    <div
      v-if="hasTasks"
      ref="dockRef"
      class="export-task-dock"
      :class="{ 'export-task-dock--elevated': props.avoidTimeline }"
    >
      <transition name="export-dock-panel">
        <section v-if="isPanelOpen" class="export-task-dock__panel" role="region" aria-label="后台导出任务队列">
          <header class="export-task-dock__header">
            <div class="export-task-dock__header-copy">
              <h3 class="export-task-dock__heading">导出任务</h3>
              <span
                class="export-task-dock__summary u-tabular"
                :class="{ 'export-task-dock__summary--full': isQueueFull }"
              >
                {{ headerSummary }}
              </span>
            </div>
            <div class="export-task-dock__header-actions">
              <base-button v-if="finishedCount > 0" variant="ghost" size="xs" @click="clearFinished">
                清空已完成
              </base-button>
              <base-button variant="icon" size="xs" aria-label="收起导出任务面板" @click="closePanel">
                <base-icon icon="X" :size="14" aria-hidden="true" />
              </base-button>
            </div>
          </header>

          <base-scrollbar max-height="344px">
            <ul class="export-task-dock__list" aria-label="任务明细">
              <li
                v-for="task in orderedTasks"
                :key="task.id"
                class="export-task-dock__item"
                :class="`export-task-dock__item--${task.status}`"
                :data-task-status="task.status"
              >
                <div class="export-task-dock__item-top">
                  <div class="export-task-dock__item-lead">
                    <span
                      class="export-task-dock__status-mark"
                      :class="`export-task-dock__status-mark--${task.status}`"
                    >
                      <base-loading v-if="task.status === 'exporting'" :size="12" color="currentColor" />
                      <base-icon v-else-if="task.status === 'done'" icon="Check" :size="12" :stroke-width="2.4" />
                      <base-icon v-else-if="task.status === 'error'" icon="CircleAlert" :size="12" />
                      <span v-else class="export-task-dock__queue-dot" />
                    </span>

                    <div class="export-task-dock__title-wrap">
                      <span class="export-task-dock__title" :title="task.title">{{ task.title }}</span>
                      <span class="export-task-dock__spec u-tabular">
                        {{ task.resolution }} · {{ task.fps }}fps · {{ task.aspectRatio }}
                      </span>
                    </div>
                  </div>

                  <div class="export-task-dock__item-actions">
                    <base-button
                      v-if="task.status === 'exporting'"
                      variant="ghost"
                      size="xs"
                      class="export-task-dock__cancel-btn"
                      :disabled="Boolean(cancelingMap[task.id]) || task.progress?.phase === 'committing'"
                      @click="handleCancelTask(task.id)"
                    >
                      {{
                        task.progress?.phase === 'committing' ? '写入中…' : cancelingMap[task.id] ? '取消中…' : '取消'
                      }}
                    </base-button>

                    <base-button
                      v-else-if="task.status === 'queued'"
                      variant="ghost"
                      size="xs"
                      @click="handleCancelTask(task.id)"
                    >
                      移除
                    </base-button>

                    <template v-else-if="task.status === 'done' && task.result">
                      <base-button variant="secondary" size="xs" @click="revealTaskFile(task.result.outputPath)">
                        <base-icon icon="FolderOpen" :size="12" aria-hidden="true" />
                        <span>查看文件</span>
                      </base-button>
                      <base-button
                        variant="icon"
                        size="xs"
                        aria-label="移除该条已完成记录"
                        @click="dismissTask(task.id)"
                      >
                        <base-icon icon="X" :size="13" aria-hidden="true" />
                      </base-button>
                    </template>

                    <base-button
                      v-else
                      variant="icon"
                      size="xs"
                      aria-label="移除该条失败记录"
                      @click="dismissTask(task.id)"
                    >
                      <base-icon icon="X" :size="13" aria-hidden="true" />
                    </base-button>
                  </div>
                </div>

                <!-- 导出中进度条与实时帧速 -->
                <div v-if="task.status === 'exporting'" class="export-task-dock__progress">
                  <div
                    class="export-task-dock__bar-track"
                    role="progressbar"
                    :aria-label="`${task.title} 导出进度`"
                    aria-valuemin="0"
                    aria-valuemax="100"
                    :aria-valuenow="Math.round(resolveTaskPercent(task))"
                  >
                    <div
                      class="export-task-dock__bar-fill"
                      :style="{ width: `${Math.min(100, Math.max(2, resolveTaskPercent(task)))}%` }"
                    />
                  </div>
                  <div class="export-task-dock__meta u-tabular">
                    <span class="export-task-dock__meta-primary">{{ resolveActiveDetail(task) }}</span>
                    <span class="export-task-dock__meta-secondary">
                      {{ resolveTaskPercent(task).toFixed(1) }}% · {{ resolveEtaLabel(task.progress) }}
                    </span>
                  </div>
                </div>

                <!-- 排队状态 -->
                <div v-else-if="task.status === 'queued'" class="export-task-dock__meta u-tabular">
                  <span class="export-task-dock__meta-primary">
                    排队第 {{ resolveQueuePosition(task.id) }} 位 · 等待空闲编码通道
                  </span>
                </div>

                <!-- 导出完成成片信息 -->
                <div v-else-if="task.status === 'done' && task.result" class="export-task-dock__done">
                  <div class="export-task-dock__meta u-tabular">
                    <span class="export-task-dock__meta-primary">
                      {{ task.result.width }}×{{ task.result.height }} · {{ formatBytes(task.result.fileSizeBytes) }} ·
                      用时 {{ (task.result.durationMs / 1000).toFixed(1) }}s
                    </span>
                    <span class="export-task-dock__meta-secondary">{{ task.result.encoderLabel }}</span>
                  </div>
                  <div
                    class="export-task-dock__path"
                    :title="task.result.outputPath"
                    :data-output-path="task.result.outputPath"
                  >
                    <base-icon icon="Film" :size="12" class="export-task-dock__path-icon" aria-hidden="true" />
                    <span class="export-task-dock__path-text">{{ task.result.outputPath }}</span>
                  </div>
                </div>

                <!-- 导出失败原因 -->
                <div v-else-if="task.status === 'error'" class="export-task-dock__error" role="alert">
                  <base-icon icon="CircleAlert" :size="13" class="export-task-dock__error-icon" aria-hidden="true" />
                  <span>{{ task.errorMessage || '导出失败，请重试。' }}</span>
                </div>
              </li>
            </ul>
          </base-scrollbar>

          <footer v-if="hasActiveTasks" class="export-task-dock__footer u-tabular">
            <span>本地串行编码 · 上限 {{ MAX_PENDING_EXPORT_TASKS }} 个待完成任务</span>
            <span class="export-task-dock__quota" :class="{ 'export-task-dock__quota--full': isQueueFull }">
              {{ pendingCount }} / {{ MAX_PENDING_EXPORT_TASKS }}
            </span>
          </footer>
        </section>
      </transition>

      <button
        type="button"
        class="export-task-dock__fab"
        :class="{
          'export-task-dock__fab--open': isPanelOpen,
          'export-task-dock__fab--active': hasActiveTasks,
          'export-task-dock__fab--error': !hasActiveTasks && hasErrorTask,
          'export-task-dock__fab--done': !hasActiveTasks && !hasErrorTask,
        }"
        :aria-expanded="isPanelOpen"
        :aria-label="fabAriaLabel"
        @click="togglePanel"
      >
        <span class="export-task-dock__ring" aria-hidden="true">
          <svg class="export-task-dock__ring-svg" viewBox="0 0 28 28">
            <circle class="export-task-dock__ring-track" cx="14" cy="14" :r="RING_RADIUS" />
            <circle
              v-if="hasActiveTasks"
              class="export-task-dock__ring-progress"
              cx="14"
              cy="14"
              :r="RING_RADIUS"
              :stroke-dasharray="RING_CIRCUMFERENCE"
              :stroke-dashoffset="ringDashOffset"
            />
          </svg>
          <base-icon
            :icon="fabIcon"
            :size="13"
            :stroke-width="fabIcon === 'Check' ? 2.4 : 2"
            class="export-task-dock__ring-icon"
          />
        </span>

        <span class="export-task-dock__fab-text u-tabular">{{ fabLabel }}</span>

        <span
          :key="lastEnqueuedAt"
          class="export-task-dock__badge u-tabular"
          :class="{
            'export-task-dock__badge--error': !hasActiveTasks && hasErrorTask,
            'export-task-dock__badge--done': !hasActiveTasks && !hasErrorTask,
          }"
        >
          {{ badgeCount }}
        </span>
      </button>
    </div>
  </transition>
</template>

<script setup lang="ts">
import { useClickOutside, useEscapeStack } from '@/composables';
import { MAX_PENDING_EXPORT_TASKS, useExportTasksStore } from '@/stores';
import type { ExportProgressSnapshot, ExportTaskItem, LucideIconName } from '@/types';

interface Props {
  /**
   * 位于制作台页面时自动抬升，避让底部音频波形时间轴
   */
  avoidTimeline?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  avoidTimeline: false,
});

const RING_RADIUS = 11.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const dockRef = useTemplateRef<HTMLDivElement>('dockRef');
const exportTasks = useExportTasksStore();
const {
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
} = storeToRefs(exportTasks);
const { cancelTask, dismissTask, clearFinished, revealTaskFile, togglePanel, closePanel } = exportTasks;

const cancelingMap = reactive<Record<string, boolean>>({});

useClickOutside(
  () => [dockRef.value],
  isPanelOpen,
  () => closePanel()
);
useEscapeStack(isPanelOpen, () => closePanel());

const hasErrorTask = computed(() => tasks.value.some((item) => item.status === 'error'));

const activePercent = computed(() => {
  const percent = activeTask.value?.progress?.percent ?? 0;
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
});

const ringDashOffset = computed(() => {
  const ratio = Math.max(0.06, activePercent.value / 100);
  return RING_CIRCUMFERENCE * (1 - ratio);
});

const badgeCount = computed(() => (hasActiveTasks.value ? pendingCount.value : tasks.value.length));

const fabIcon = computed<LucideIconName>(() => {
  if (hasActiveTasks.value) return 'Download';
  if (hasErrorTask.value) return 'CircleAlert';
  return 'Check';
});

const fabLabel = computed(() => {
  if (activeTask.value) {
    const progress = activeTask.value.progress;
    if (!progress || (progress.phase === 'preparing-audio' && progress.percent <= 0)) {
      return '准备中…';
    }
    return `导出中 ${Math.round(activePercent.value)}%`;
  }
  if (hasActiveTasks.value) return '排队中…';
  if (hasErrorTask.value) return '导出异常';
  return '导出完成';
});

const fabAriaLabel = computed(() => {
  const action = isPanelOpen.value ? '收起' : '查看';
  return `${action}导出任务列表（${fabLabel.value}，共 ${badgeCount.value} 项）`;
});

const headerSummary = computed(() => {
  if (isQueueFull.value) {
    return `队列已满 ${pendingCount.value}/${MAX_PENDING_EXPORT_TASKS}`;
  }
  if (hasActiveTasks.value) {
    const queuedCount = queuedTasks.value.length;
    return queuedCount > 0 ? `1 导出中 · ${queuedCount} 排队中` : '1 个任务正在后台导出';
  }
  return `共 ${tasks.value.length} 条记录`;
});

const resolveTaskPercent = (task: ExportTaskItem): number => {
  const value = task.progress?.percent ?? 0;
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
};

const resolveQueuePosition = (taskId: string): number => {
  const idx = queuedTasks.value.findIndex((item) => item.id === taskId);
  return idx === -1 ? 1 : idx + 1;
};

const resolveActiveDetail = (task: ExportTaskItem): string => {
  const progress = task.progress;
  if (!progress || progress.phase === 'preparing-audio') return '正在准备场景与离线混流音频…';
  if (progress.phase === 'committing') return '正在写入最终成片文件…';
  if (progress.phase === 'finalizing') return '正在封装 MP4 与写入快启索引…';
  const speedText = progress.fpsAchieved > 0 ? ` · ${progress.fpsAchieved.toFixed(1)} fps` : '';
  return `${progress.encodedFrames} / ${progress.totalFrames} 帧${speedText}`;
};

const resolveEtaLabel = (progress: ExportProgressSnapshot | null): string => {
  const eta = progress?.etaSec;
  if (eta === null || eta === undefined || !Number.isFinite(eta)) return '测算中…';
  if (eta < 1) return '即将完成';
  if (eta < 60) return `剩余 ${Math.ceil(eta)}s`;
  const mins = Math.floor(eta / 60);
  const secs = Math.ceil(eta % 60);
  return `剩余 ${mins}m${secs}s`;
};

const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const handleCancelTask = async (taskId: string): Promise<void> => {
  if (cancelingMap[taskId]) return;
  cancelingMap[taskId] = true;
  try {
    await cancelTask(taskId);
  } finally {
    delete cancelingMap[taskId];
  }
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
