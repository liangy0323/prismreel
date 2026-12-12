<template>
  <section class="export-panel" aria-labelledby="settings-export-title">
    <header class="export-panel__header">
      <h2 id="settings-export-title" class="export-panel__title">导出与存储</h2>
      <p class="export-panel__subtitle">
        自定义无水印高清 MP4 成片的默认落盘位置，避免占用系统盘空间；单次导出时仍可临时另选保存路径。
      </p>
    </header>

    <div class="export-panel__group">
      <h3 class="export-panel__group-title">视频保存位置</h3>

      <div class="export-panel__card">
        <div class="export-panel__card-head">
          <div class="export-panel__card-meta">
            <span class="export-panel__label">默认导出目录</span>
            <span class="export-panel__badge" :class="{ 'export-panel__badge--custom': isCustom }">
              {{ isCustom ? '已自定义' : '系统推荐默认' }}
            </span>
          </div>

          <base-button variant="ghost" size="xs" :disabled="!isDesktop || !directory" @click="handleOpenDirectory">
            <base-icon icon="FolderOpen" :size="13" aria-hidden="true" />
            <span>打开文件夹</span>
          </base-button>
        </div>

        <div class="export-panel__path-bar" :title="directory">
          <base-icon icon="Film" :size="14" class="export-panel__path-icon" aria-hidden="true" />
          <span class="export-panel__path-text">{{ directory || '桌面端可用' }}</span>
        </div>

        <div class="export-panel__actions">
          <base-button
            variant="primary"
            size="sm"
            :loading="isPicking"
            :disabled="!isDesktop"
            @click="handlePickDirectory"
          >
            <base-icon v-if="!isPicking" icon="FolderOpen" :size="13" aria-hidden="true" />
            <span>{{ isPicking ? '正在校验目录…' : '更改目录' }}</span>
          </base-button>

          <base-button v-if="isCustom" variant="secondary" size="sm" @click="handleResetDirectory">
            <base-icon icon="RotateCw" :size="13" aria-hidden="true" />
            <span>恢复默认</span>
          </base-button>
        </div>
      </div>

      <div class="export-panel__row">
        <div class="export-panel__row-meta">
          <span class="export-panel__row-label">跨平台默认规则</span>
          <span class="export-panel__row-desc">
            Windows 首次启动优先探测 D 盘并自动创建 D:\prismreel-download（无 D 盘时平滑降级至系统视频目录）；macOS
            自动创建 ~/Downloads/prismreel-download。
          </span>
        </div>
      </div>

      <div v-if="isDesktop" class="export-panel__row">
        <div class="export-panel__row-meta">
          <span class="export-panel__row-label">本机视频编码器</span>
          <span class="export-panel__row-desc" role="status">{{ encoderLabel }}</span>
        </div>
        <span v-if="encoder" class="export-panel__tag">{{ encoder.isHardware ? '硬件加速' : '软件编码' }}</span>
      </div>

      <div class="export-panel__row export-panel__row--last">
        <div class="export-panel__row-meta">
          <span class="export-panel__row-label">智能可变码率</span>
          <span class="export-panel__row-desc">
            默认开启 2 秒 GOP 与平台友好峰值控码（高清档 30fps 约 8 Mbps，2 分钟成片约 120
            MB），兼顾肉眼无损画质与平台快速直传。
          </span>
        </div>
        <span class="export-panel__tag">H.264 VBR</span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { ExportCapabilities } from '@prismreel/shared';
import { toast } from '@/composables';
import { useSettingsStore } from '@/stores';
import { getElectronApi } from '@/utils';

const store = useSettingsStore();
const {
  exportDirectory: directory,
  isCustomExportDirectory: isCustom,
  isPickingDirectory: isPicking,
} = storeToRefs(store);
const exportApi = getElectronApi()?.export;
const isDesktop = Boolean(exportApi);
const encoder = shallowRef<ExportCapabilities['preferredEncoder']>();
const encoderLabel = ref('正在检测本机编码能力…');

const handlePickDirectory = async (): Promise<void> => {
  try {
    if (await store.pickExportDirectory()) toast.success('已更新默认导出目录。');
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '无法更改默认导出目录。');
  }
};
const handleResetDirectory = async (): Promise<void> => {
  try {
    if (await store.resetExportDirectory()) toast.success('已恢复系统推荐目录。');
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '无法恢复默认导出目录。');
  }
};
const handleOpenDirectory = async (): Promise<void> => {
  try {
    if (!(await store.openExportDirectory())) toast.warning('无法打开导出目录。');
  } catch {
    toast.error('无法打开导出目录。');
  }
};

onMounted(async () => {
  if (!exportApi) return;
  try {
    const { preferredEncoder } = await exportApi.getCapabilities();
    encoder.value = preferredEncoder;
    encoderLabel.value = preferredEncoder.label;
  } catch {
    encoderLabel.value = '暂时无法检测编码器，导出时将再次尝试。';
  }
});
</script>

<style lang="scss" src="./export-panel.scss" scoped></style>
