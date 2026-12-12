<template>
  <base-dialog v-model="visible" title="导出无水印 MP4" :width="536">
    <div class="export-dialog">
      <div class="export-dialog__summary">
        <div class="export-dialog__summary-row">
          <span class="export-dialog__summary-label">导出规格</span>
          <span class="export-dialog__summary-value u-tabular">
            {{ props.aspectRatio }} · {{ resolvedDims.width }}×{{ resolvedDims.height }} · {{ selectedFps }}fps ·
            {{ estimatedSizeLabel }}
          </span>
        </div>
        <div class="export-dialog__summary-row">
          <span class="export-dialog__summary-label">导出片段</span>
          <span class="export-dialog__summary-value u-tabular">{{ clipRangeLabel }}</span>
        </div>
        <div class="export-dialog__summary-row">
          <span class="export-dialog__summary-label">音轨混流</span>
          <span class="export-dialog__summary-value">{{ audioSummaryLabel }}</span>
        </div>
      </div>

      <p class="export-dialog__hint">
        <base-icon icon="ShieldCheck" :size="14" class="export-dialog__hint-icon" aria-hidden="true" />
        <span>
          本地 FFmpeg 确定性逐帧合成直出（H.264 + AAC），自动隐藏平台安全区，100%
          零水印；提交后转入后台导出，可继续创作。
        </span>
      </p>

      <div
        v-if="pendingCount > 0"
        class="export-dialog__queue-banner"
        :class="{ 'export-dialog__queue-banner--full': isQueueFull }"
        :role="isQueueFull ? 'alert' : 'status'"
      >
        <div class="export-dialog__queue-copy">
          <base-icon
            :icon="isQueueFull ? 'CircleAlert' : 'Info'"
            :size="14"
            class="export-dialog__queue-icon"
            aria-hidden="true"
          />
          <span class="u-tabular">{{ queueBannerText }}</span>
        </div>
        <base-button variant="ghost" size="xs" @click="handleInspectTasks">
          {{ isQueueFull ? '管理队列' : '查看任务' }}
        </base-button>
      </div>

      <div class="export-dialog__group">
        <span class="export-dialog__label">输出分辨率</span>
        <base-segmented
          v-model="selectedResolution"
          label="输出分辨率"
          size="md"
          :options="resolutionOptions"
          class="export-dialog__segmented-2"
        />
      </div>

      <div class="export-dialog__row-grid">
        <div class="export-dialog__group">
          <span class="export-dialog__label">帧率</span>
          <base-segmented
            v-model="selectedFps"
            label="输出帧率"
            size="md"
            :options="fpsOptions"
            class="export-dialog__segmented-2"
          />
        </div>

        <div class="export-dialog__group">
          <span class="export-dialog__label">画质编码</span>
          <base-segmented
            v-model="selectedQuality"
            label="画质编码档位"
            size="md"
            :options="qualityOptions"
            class="export-dialog__segmented-3"
          />
        </div>
      </div>

      <div class="export-dialog__accel-row">
        <div class="export-dialog__accel-info">
          <base-icon
            icon="Zap"
            :size="14"
            class="export-dialog__accel-icon"
            :class="{ 'export-dialog__accel-icon--active': preferHardwareEncoder }"
            aria-hidden="true"
          />
          <span class="export-dialog__accel-text">{{ accelStatusLabel }}</span>
        </div>
        <base-switch
          v-model="preferHardwareEncoder"
          :disabled="!hasHardware || isProbing"
          aria-label="开启硬件加速编码"
        />
      </div>

      <div v-if="!props.audio" class="export-dialog__group">
        <span class="export-dialog__label">纯视觉导出时长（尚未导入音频）</span>
        <base-segmented
          v-model="noAudioDurationSec"
          label="纯视觉导出时长"
          size="md"
          :options="noAudioDurationOptions"
          class="export-dialog__segmented-3"
        />
      </div>

      <div class="export-dialog__group">
        <div class="export-dialog__label-row">
          <label class="export-dialog__label" for="export-output-path">保存位置</label>
          <base-button variant="ghost" size="xs" @click="handleOpenExportSettings">修改默认目录</base-button>
        </div>
        <div class="export-dialog__path-box">
          <base-input
            id="export-output-path"
            v-model="customOutputPath"
            type="text"
            readonly
            size="sm"
            class="export-dialog__path-input"
            :placeholder="defaultPathPlaceholder"
            :title="customOutputPath || defaultPathPlaceholder"
            @click="handlePickPath"
          />
          <base-button v-if="customOutputPath" size="xs" variant="ghost" @click="customOutputPath = ''">
            恢复默认目录
          </base-button>
          <base-button variant="secondary" size="sm" @click="handlePickPath">
            <base-icon icon="FolderOpen" :size="13" aria-hidden="true" />
            <span>另选位置</span>
          </base-button>
        </div>
      </div>
    </div>

    <template #footer>
      <base-button variant="secondary" @click="visible = false">取消</base-button>
      <base-button variant="primary" :disabled="isQueueFull" @click="handleConfirmStart">
        <base-icon icon="Download" :size="14" aria-hidden="true" />
        <span>{{ submitButtonLabel }}</span>
      </base-button>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import type { ExportCapabilities, ExportQualityPreset, ExportResolutionPreset } from '@prismreel/shared';

import { toast } from '@/composables';
import { MAX_PENDING_EXPORT_TASKS, useExportTasksStore, useSettingsStore } from '@/stores';
import type { AspectRatio, ExportDialogAudioSummary, ExportDialogStartPayload, SegmentedOption } from '@/types';
import { getElectronApi } from '@/utils';

interface Props {
  /**
   * 当前工程画面比例
   */
  aspectRatio: AspectRatio;

  /**
   * 当前绑定音轨的裁剪与混流摘要，未导音频时为空
   */
  audio?: ExportDialogAudioSummary;

  /**
   * 默认建议导出文件名
   */
  suggestedFileName: string;
}

interface Emits {
  /**
   * 按选定参数将导出任务提交至全局后台队列
   */
  start: [payload: ExportDialogStartPayload];
}

const visible = defineModel<boolean>({ default: false });
const props = withDefaults(defineProps<Props>(), {
  audio: undefined,
});
const emits = defineEmits<Emits>();

const settingsStore = useSettingsStore();
const exportTasks = useExportTasksStore();
const { exportDirectory } = storeToRefs(settingsStore);
const { pendingCount, isQueueFull } = storeToRefs(exportTasks);

const selectedResolution = ref<ExportResolutionPreset>('1080p');
const selectedFps = ref<30 | 60>(30);
const selectedQuality = ref<ExportQualityPreset>('high');
const preferHardwareEncoder = ref(true);
const noAudioDurationSec = ref(15);
const customOutputPath = ref('');
watch([visible, () => props.suggestedFileName, () => props.aspectRatio], () => {
  customOutputPath.value = '';
});

const exportApi = getElectronApi()?.export;
const capabilities = shallowRef<ExportCapabilities>();
const isProbing = ref(false);
const hasHardware = computed(() => Boolean(capabilities.value?.preferredEncoder.isHardware));
let probeRevision = 0;

watch(visible, async (open) => {
  const revision = ++probeRevision;
  if (!open || !exportApi) {
    isProbing.value = false;
    return;
  }
  isProbing.value = true;
  try {
    const [result] = await Promise.all([exportApi.getCapabilities(), settingsStore.loadExportDirectory()]);
    if (revision !== probeRevision) return;
    capabilities.value = result;
    preferHardwareEncoder.value = result.preferredEncoder.isHardware;
  } catch {
    if (revision !== probeRevision) return;
    capabilities.value = undefined;
    preferHardwareEncoder.value = false;
    toast.warning('无法探测本机编码器。');
  } finally {
    if (revision === probeRevision) isProbing.value = false;
  }
});

onBeforeUnmount(() => {
  probeRevision += 1;
});

const resolutionOptions: readonly SegmentedOption<ExportResolutionPreset>[] = [
  { value: '1080p', label: '1080p 高清', description: '推荐发布画质' },
  { value: '720p', label: '720p 极速', description: '预览与轻量出片' },
];

const fpsOptions: readonly SegmentedOption<30 | 60>[] = [
  { value: 30, label: '30 fps', description: '推荐 · 2× 编码' },
  { value: 60, label: '60 fps', description: '丝滑高刷' },
];

const qualityOptions: readonly SegmentedOption<ExportQualityPreset>[] = [
  { value: 'standard', label: '标准' },
  { value: 'high', label: '高画质' },
  { value: 'master', label: '母带级' },
];

const noAudioDurationOptions: readonly SegmentedOption<number>[] = [
  { value: 5, label: '5 秒' },
  { value: 15, label: '15 秒' },
  { value: 30, label: '30 秒' },
];

const resolvedDims = computed(() => {
  const shortEdge = selectedResolution.value === '1080p' ? 1080 : 720;
  const longEdge = selectedResolution.value === '1080p' ? 1920 : 1280;
  if (props.aspectRatio === '9:16') {
    return { width: shortEdge, height: longEdge };
  }
  if (props.aspectRatio === '1:1') {
    return { width: shortEdge, height: shortEdge };
  }
  return { width: longEdge, height: shortEdge };
});

const effectiveDurationSec = computed(() => props.audio?.durationSec ?? noAudioDurationSec.value);

const estimatedSizeLabel = computed(() => {
  const is60 = selectedFps.value === 60;
  const videoKbps =
    selectedQuality.value === 'master'
      ? is60
        ? 18_000
        : 14_000
      : selectedQuality.value === 'standard'
        ? is60
          ? 6_000
          : 4_500
        : is60
          ? 11_000
          : 8_000;
  const totalKbps = videoKbps + (props.audio ? 192 : 0);
  const estMb = Math.max(1, (totalKbps * effectiveDurationSec.value) / 8 / 1024);
  return `预计约 ${estMb >= 10 ? Math.round(estMb) : estMb.toFixed(1)} MB`;
});

const clipRangeLabel = computed(() => {
  if (props.audio) return props.audio.rangeLabel;
  const secs = String(noAudioDurationSec.value).padStart(2, '0');
  return `00:00 — 00:${secs}（共 ${noAudioDurationSec.value}s）`;
});

const audioSummaryLabel = computed(() => props.audio?.summaryLabel ?? '无音频（纯动态画面）');

const defaultPathPlaceholder = computed(() => {
  const dir = exportDirectory.value;
  const separator = dir.includes('\\') ? '\\' : '/';
  return dir ? dir.replace(/[\\/]+$/, '') + separator + props.suggestedFileName : props.suggestedFileName;
});

const accelStatusLabel = computed(() => {
  if (isProbing.value) return '正在探测本机编码器…';
  if (!exportApi) return '在桌面端查看本机编码能力';
  if (!capabilities.value) return '编码能力暂不可用';
  return hasHardware.value && preferHardwareEncoder.value
    ? capabilities.value.preferredEncoder.label
    : 'CPU 软件编码 · libx264';
});

const queueBannerText = computed(() => {
  if (isQueueFull.value) {
    return `后台队列已满（${pendingCount.value}/${MAX_PENDING_EXPORT_TASKS}），请等待部分完成或取消后再提交。`;
  }
  const remain = MAX_PENDING_EXPORT_TASKS - pendingCount.value;
  return `已有 ${pendingCount.value} 个任务在后台导出，新任务将自动排队（还可添加 ${remain} 个）。`;
});

const submitButtonLabel = computed(() => {
  if (isQueueFull.value) return '导出队列已满';
  if (pendingCount.value > 0) return '加入导出队列';
  return '开始导出 MP4';
});

const handlePickPath = async (): Promise<void> => {
  if (!exportApi) {
    toast.info('请在桌面端选择保存路径。');
    return;
  }
  try {
    const result = await exportApi.pickSavePath({ suggestedFileName: props.suggestedFileName });
    if (!result.canceled && result.filePath) customOutputPath.value = result.filePath;
  } catch {
    toast.error('无法选择保存路径。');
  }
};

const handleOpenExportSettings = (): void => {
  settingsStore.openSettings('export');
};

const handleInspectTasks = (): void => {
  visible.value = false;
  exportTasks.openPanel();
};

const handleConfirmStart = (): void => {
  if (isQueueFull.value) return;
  emits('start', {
    resolution: selectedResolution.value,
    fps: selectedFps.value,
    quality: selectedQuality.value,
    preferHardwareEncoder: hasHardware.value && preferHardwareEncoder.value,
    outputPath: customOutputPath.value.trim() || undefined,
    noAudioDurationSec: noAudioDurationSec.value,
  });
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
