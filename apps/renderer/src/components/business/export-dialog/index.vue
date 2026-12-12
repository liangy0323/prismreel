<template>
  <base-dialog
    v-model="visible"
    :title="dialogTitle"
    :width="536"
    :show-close="!isExporting"
    :close-on-click-modal="!isExporting"
    :close-on-press-escape="!isExporting"
  >
    <div class="export-dialog">
      <template v-if="props.status === 'idle' || props.status === 'error'">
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
          <span>本地 FFmpeg 确定性逐帧合成直出（H.264 + AAC），自动隐藏平台安全区，100% 零水印。</span>
        </p>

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
            <base-button v-if="customOutputPath" size="xs" variant="ghost" @click="customOutputPath = ''"
              >恢复默认目录</base-button
            >
            <base-button variant="secondary" size="sm" @click="handlePickPath">
              <base-icon icon="FolderOpen" :size="13" aria-hidden="true" />
              <span>另选位置</span>
            </base-button>
          </div>
        </div>

        <div v-if="props.errorMessage" class="export-dialog__error" role="alert">
          <base-icon icon="CircleAlert" :size="14" aria-hidden="true" />
          <span>{{ props.errorMessage }}</span>
        </div>
      </template>

      <template v-else-if="props.status === 'exporting'">
        <div class="export-dialog__progress-head">
          <div class="export-dialog__phase">
            <base-loading :size="15" />
            <span>{{ phaseStatusText }}</span>
          </div>
          <span class="export-dialog__percent u-tabular">{{ formattedPercent }}</span>
        </div>

        <div class="export-dialog__bar-track" role="progressbar" :aria-valuenow="Math.round(progressPercent)">
          <div class="export-dialog__bar-fill" :style="{ width: `${Math.min(100, Math.max(2, progressPercent))}%` }" />
        </div>

        <div class="export-dialog__metrics">
          <div class="export-dialog__metric">
            <span class="export-dialog__metric-label">编码进度</span>
            <span class="export-dialog__metric-value u-tabular">
              {{ props.progress?.encodedFrames ?? 0 }} / {{ props.progress?.totalFrames ?? estimatedTotalFrames }} 帧
            </span>
          </div>
          <div class="export-dialog__metric">
            <span class="export-dialog__metric-label">实时速度</span>
            <span class="export-dialog__metric-value u-tabular">
              {{
                props.progress && props.progress.fpsAchieved > 0
                  ? `${props.progress.fpsAchieved.toFixed(1)} fps`
                  : '测速中…'
              }}
            </span>
          </div>
          <div class="export-dialog__metric">
            <span class="export-dialog__metric-label">预计剩余</span>
            <span class="export-dialog__metric-value u-tabular">{{ etaLabel }}</span>
          </div>
        </div>

        <p class="export-dialog__sub-note">
          {{ props.progress?.encoderLabel || '正在准备编码器' }}
          <template v-if="props.progress">
            · {{ props.progress.pixelFormat === 'yuv420p' ? 'GPU YUV420p' : 'RGBA' }} · 6 帧背压</template
          >
        </p>
      </template>

      <template v-else-if="props.status === 'done' && props.result">
        <div class="export-dialog__done-hero">
          <span class="export-dialog__done-badge">
            <base-icon icon="Check" :size="18" :stroke-width="2.4" aria-hidden="true" />
          </span>
          <div class="export-dialog__done-copy">
            <p class="export-dialog__done-title">无水印成片已保存至本地</p>
            <p class="export-dialog__done-sub u-tabular">
              {{ props.result.width }}×{{ props.result.height }} · {{ props.result.fps }}fps ·
              {{ formatBytes(props.result.fileSizeBytes) }} · 用时 {{ (props.result.durationMs / 1000).toFixed(1) }}s ·
              {{ props.result.encoderLabel }}
            </p>
          </div>
        </div>

        <div class="export-dialog__result-path" :title="props.result.outputPath">
          <base-icon icon="Film" :size="14" class="export-dialog__result-icon" aria-hidden="true" />
          <span class="export-dialog__result-text">{{ props.result.outputPath }}</span>
        </div>
      </template>
    </div>

    <template #footer>
      <template v-if="props.status === 'idle' || props.status === 'error'">
        <base-button variant="secondary" @click="visible = false">取消</base-button>
        <base-button variant="primary" @click="handleConfirmStart">
          <base-icon icon="Download" :size="14" aria-hidden="true" />
          <span>开始导出 MP4</span>
        </base-button>
      </template>

      <template v-else-if="props.status === 'exporting'">
        <base-button variant="danger" @click="emits('cancel')">取消导出</base-button>
      </template>

      <template v-else-if="props.status === 'done'">
        <base-button
          variant="secondary"
          @click="
            customOutputPath = '';
            emits('reset');
          "
          >再次导出</base-button
        >
        <base-button variant="secondary" @click="visible = false">完成</base-button>
        <base-button v-if="props.result" variant="primary" @click="handleReveal(props.result.outputPath)">
          <base-icon icon="FolderOpen" :size="14" aria-hidden="true" />
          <span>在文件夹中查看</span>
        </base-button>
      </template>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import { toast } from '@/composables';
import { getElectronApi } from '@/utils';
import { useSettingsStore } from '@/stores';
import type { ExportCapabilities, ExportQualityPreset, ExportResolutionPreset } from '@prismreel/shared';
import type {
  AspectRatio,
  ExportDialogAudioSummary,
  ExportDialogStartPayload,
  ExportDialogStatus,
  ExportProgressSnapshot,
  ExportRunResult,
  SegmentedOption,
} from '@/types';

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

  /**
   * 导出弹窗状态机
   */
  status: ExportDialogStatus;

  /**
   * 导出中进度快照
   */
  progress: ExportProgressSnapshot | null;

  /**
   * 导出完成后的成片结果
   */
  result: ExportRunResult | null;

  /**
   * 导出异常提示文案
   */
  errorMessage?: string;
}

interface Emits {
  /**
   * 按选定参数启动导出
   */
  start: [payload: ExportDialogStartPayload];
  /**
   * 中止本次导出
   */
  cancel: [];
  /**
   * 返回导出设置
   */
  reset: [];
}

const visible = defineModel<boolean>({ default: false });
const props = withDefaults(defineProps<Props>(), {
  audio: undefined,
  errorMessage: '',
});
const emits = defineEmits<Emits>();

const settingsStore = useSettingsStore();
const { exportDirectory } = storeToRefs(settingsStore);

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

const isExporting = computed(() => props.status === 'exporting');

const dialogTitle = computed(() => {
  if (props.status === 'exporting') return '正在导出高清 MP4';
  if (props.status === 'done') return '高清 MP4 导出完成';
  return '导出无水印 MP4';
});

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

const estimatedTotalFrames = computed(() => Math.max(1, Math.round(effectiveDurationSec.value * selectedFps.value)));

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

const progressPercent = computed(() => props.progress?.percent ?? 0);
const formattedPercent = computed(() => `${progressPercent.value.toFixed(1)}%`);

const phaseStatusText = computed(() => {
  const phase = props.progress?.phase;
  if (phase === 'preparing-audio') return '正在离线混流音频并应用首尾淡入淡出…';
  if (phase === 'finalizing') return '正在封装 MP4 与写入 faststart 快启索引…';
  return '正在逐帧写入本地 FFmpeg 编码管道…';
});

const etaLabel = computed(() => {
  const eta = props.progress?.etaSec;
  if (eta === null || eta === undefined || !Number.isFinite(eta)) return '测算中…';
  if (eta < 1) return '即将完成';
  if (eta < 60) return `约 ${Math.ceil(eta)} 秒`;
  const mins = Math.floor(eta / 60);
  const secs = Math.ceil(eta % 60);
  return `约 ${mins} 分 ${secs} 秒`;
});

const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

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
const handleReveal = async (outputPath: string): Promise<void> => {
  if (!(await exportApi?.revealFile(outputPath).catch(() => false))) toast.warning('无法定位导出文件。');
};

const handleOpenExportSettings = (): void => {
  settingsStore.openSettings('export');
};

const handleConfirmStart = (): void => {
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
