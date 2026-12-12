<template>
  <div class="trim-popover">
    <div class="trim-popover__meta">
      <div class="trim-popover__range u-tabular">
        <span>{{ formatTimecode(effectiveStartSec) }}</span>
        <span class="trim-popover__sep">—</span>
        <span>{{ formatTimecode(effectiveEndSec) }}</span>
        <span class="trim-popover__pill">{{ selectionSummaryLabel }}</span>
      </div>
    </div>

    <div
      ref="waveBoxRef"
      class="trim-popover__wave-box"
      role="group"
      aria-label="音频波形裁剪选区"
      @pointerdown="handlePointerDown"
      @pointermove="handlePointerMove"
      @pointerup="handlePointerUp"
      @pointercancel="handlePointerUp"
    >
      <canvas ref="waveCanvasRef" class="trim-popover__canvas" />

      <div class="trim-popover__mask trim-popover__mask--left" :style="{ width: `${startPct}%` }" />
      <div class="trim-popover__mask trim-popover__mask--right" :style="{ width: `${Math.max(0, 100 - endPct)}%` }" />

      <div
        ref="windowRef"
        class="trim-popover__window"
        :style="{ left: `${startPct}%`, width: `${Math.max(1, endPct - startPct)}%` }"
      >
        <span ref="handleStartRef" class="trim-popover__handle trim-popover__handle--start" aria-label="裁剪起点手柄" />
        <span ref="handleEndRef" class="trim-popover__handle trim-popover__handle--end" aria-label="裁剪终点手柄" />
      </div>

      <div class="trim-popover__playhead" :style="{ left: `${playheadPct}%` }" />
    </div>

    <div class="trim-popover__footer">
      <div class="trim-popover__presets">
        <base-button
          v-for="preset in clipPresets"
          :key="preset.id"
          variant="secondary"
          size="xs"
          :disabled="preset.sec !== null && (safeDuration < preset.sec || !props.waveformPeaks.length)"
          @click="handleApplyPreset(preset.sec)"
        >
          {{ preset.label }}
        </base-button>
      </div>

      <label class="trim-popover__fade-toggle">
        <base-switch
          :model-value="isFadeEnabled"
          aria-label="首尾 2 秒平滑淡入淡出"
          @update:model-value="handleToggleFade"
        />
        <span>首尾 2s 淡入淡出</span>
      </label>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useThemeStore } from '@/stores';

import { findLoudestWindow, formatTimecode } from '../data/preview';
import type { AudioTrimRange, DragMode } from '@/types';

const MIN_CLIP_SEC = 5;

interface Props {
  /**
   * 音频总时长（秒）
   */
  durationSec: number;

  /**
   * 归一化 PCM 波形振幅数组
   */
  waveformPeaks: readonly number[];

  /**
   * 当前生效的音频裁剪区间
   */
  trim: AudioTrimRange;

  /**
   * 当前播放头时间（秒）
   */
  currentTimeSec: number;
}

interface Emits {
  /**
   * 提交音轨裁剪区间
   */
  'update:trim': [value: AudioTrimRange];
  /**
   * 移动播放头到指定时间
   */
  seek: [timeSec: number];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();
const themeStore = useThemeStore();
const { mode, accent } = storeToRefs(themeStore);

const waveBoxRef = useTemplateRef<HTMLDivElement>('waveBoxRef');
const waveCanvasRef = useTemplateRef<HTMLCanvasElement>('waveCanvasRef');
const windowRef = useTemplateRef<HTMLDivElement>('windowRef');
const handleStartRef = useTemplateRef<HTMLSpanElement>('handleStartRef');
const handleEndRef = useTemplateRef<HTMLSpanElement>('handleEndRef');

const clipPresets: readonly { id: string; label: string; sec: number | null }[] = [
  { id: 'full', label: '全曲', sec: null },
  { id: '15s', label: '副歌 15s', sec: 15 },
  { id: '30s', label: '高潮 30s', sec: 30 },
  { id: '60s', label: '片段 60s', sec: 60 },
];

let dragMode: DragMode = null;
const dragTrim = shallowRef<AudioTrimRange | null>(null);
const displayTrim = computed(() => dragTrim.value ?? props.trim);
let dragOriginX = 0;
let dragStart0 = 0;
let dragEnd0 = 0;

const safeDuration = computed(() => Math.max(0.001, props.durationSec));
const effectiveStartSec = computed(() =>
  Math.min(Math.max(0, safeDuration.value - 1), Math.max(0, displayTrim.value.startSec))
);
const effectiveEndSec = computed(() =>
  Math.min(safeDuration.value, Math.max(effectiveStartSec.value + 1, displayTrim.value.endSec || safeDuration.value))
);
const startPct = computed(() => (effectiveStartSec.value / safeDuration.value) * 100);
const endPct = computed(() => (effectiveEndSec.value / safeDuration.value) * 100);
const playheadPct = computed(() => Math.min(100, Math.max(0, (props.currentTimeSec / safeDuration.value) * 100)));

const isFullTrack = computed(
  () => effectiveStartSec.value <= 0.15 && effectiveEndSec.value >= safeDuration.value - 0.15
);

const selectionSummaryLabel = computed(() => {
  const len = Number((effectiveEndSec.value - effectiveStartSec.value).toFixed(2));
  return isFullTrack.value ? `全曲 ${len}s` : `已选 ${len}s 片段`;
});

const isFadeEnabled = computed(() => props.trim.fadeInSec > 0 || props.trim.fadeOutSec > 0);

const drawWaveform = (): void => {
  const canvas = waveCanvasRef.value;
  const peaks = props.waveformPeaks;
  if (!canvas) return;

  const rect = canvas.getBoundingClientRect();
  const logicalW = Math.max(260, Math.round(rect.width || 440));
  const logicalH = Math.max(64, Math.round(rect.height || 76));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  if (canvas.width !== Math.round(logicalW * dpr) || canvas.height !== Math.round(logicalH * dpr)) {
    canvas.width = Math.round(logicalW * dpr);
    canvas.height = Math.round(logicalH * dpr);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, logicalW, logicalH);
  if (!peaks.length) {
    ctx.restore();
    return;
  }

  const styles = getComputedStyle(document.documentElement);
  const activeColor = styles.getPropertyValue('--color-primary').trim() || '#2dd4bf';
  const isLight = document.documentElement.dataset.theme === 'light';
  const dimColor = isLight ? 'rgba(24, 24, 27, 0.2)' : 'rgba(255, 255, 255, 0.2)';

  const count = peaks.length;
  const step = logicalW / count;
  const barW = Math.max(1.5, step - 1.3);
  const startRatio = effectiveStartSec.value / safeDuration.value;
  const endRatio = effectiveEndSec.value / safeDuration.value;

  for (let i = 0; i < count; i += 1) {
    const ratio = i / count;
    const val = Math.min(1, Math.max(0.08, peaks[i] ?? 0.1));
    const barH = Math.max(4, val * (logicalH - 16));
    const x = i * step + (step - barW) * 0.5;
    const y = (logicalH - barH) * 0.5;

    ctx.fillStyle = ratio >= startRatio && ratio <= endRatio ? activeColor : dimColor;
    ctx.beginPath();
    ctx.roundRect(x, y, barW, barH, Math.min(2, barW * 0.5));
    ctx.fill();
  }

  ctx.restore();
};

const handlePointerDown = (event: PointerEvent): void => {
  const box = waveBoxRef.value;
  if (!box) return;

  const rect = box.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
  dragOriginX = event.clientX;
  dragStart0 = effectiveStartSec.value;
  dragEnd0 = effectiveEndSec.value;

  if (event.target === handleStartRef.value) {
    dragMode = 'start';
  } else if (event.target === handleEndRef.value) {
    dragMode = 'end';
  } else if (event.target === windowRef.value) {
    dragMode = 'move';
  } else {
    dragMode = 'scrub';
    emits('seek', ratio * safeDuration.value);
  }

  try {
    box.setPointerCapture(event.pointerId);
  } catch {
    // 合成指针事件忽略 capture 失败
  }
};

const handlePointerMove = (event: PointerEvent): void => {
  const box = waveBoxRef.value;
  if (!dragMode || !box) return;

  const rect = box.getBoundingClientRect();
  const dxSec = ((event.clientX - dragOriginX) / Math.max(1, rect.width)) * safeDuration.value;
  const minSpan = Math.min(MIN_CLIP_SEC, safeDuration.value);

  if (dragMode === 'start') {
    const nextStart = Math.round(Math.max(0, Math.min(dragEnd0 - minSpan, dragStart0 + dxSec)) * 10) / 10;
    dragTrim.value = { ...props.trim, startSec: nextStart, endSec: dragEnd0 };
    return;
  }

  if (dragMode === 'end') {
    const nextEnd =
      Math.round(Math.min(safeDuration.value, Math.max(dragStart0 + minSpan, dragEnd0 + dxSec)) * 10) / 10;
    dragTrim.value = { ...props.trim, startSec: dragStart0, endSec: nextEnd };
    return;
  }

  if (dragMode === 'move') {
    const span = dragEnd0 - dragStart0;
    const nextStart = Math.round(Math.max(0, Math.min(safeDuration.value - span, dragStart0 + dxSec)) * 10) / 10;
    const nextEnd = Math.round(Math.min(safeDuration.value, nextStart + span) * 10) / 10;
    dragTrim.value = { ...props.trim, startSec: nextStart, endSec: nextEnd };
    return;
  }

  if (dragMode === 'scrub') {
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    emits('seek', ratio * safeDuration.value);
  }
};

const handlePointerUp = (event: PointerEvent): void => {
  const range = dragTrim.value;
  const end = dragMode === 'end';
  dragTrim.value = null;
  dragMode = null;
  if (range && event.type !== 'pointercancel') {
    emits('update:trim', range);
    void nextTick(() => emits('seek', end ? Math.max(range.startSec, range.endSec - 1.5) : range.startSec));
  }
};

const handleApplyPreset = (windowSec: number | null): void => {
  if (windowSec === null) {
    emits('update:trim', {
      ...props.trim,
      startSec: 0,
      endSec: safeDuration.value,
    });
    emits('seek', 0);
    return;
  }

  const best = findLoudestWindow(props.waveformPeaks, safeDuration.value, windowSec);
  emits('update:trim', {
    ...props.trim,
    startSec: best.startSec,
    endSec: best.endSec,
  });
  emits('seek', best.startSec);
};

const handleToggleFade = (checked: boolean): void => {
  emits('update:trim', {
    ...props.trim,
    fadeInSec: checked ? 2 : 0,
    fadeOutSec: checked ? 2 : 0,
  });
};

watch(
  () => [props.waveformPeaks, effectiveStartSec.value, effectiveEndSec.value, mode.value, accent.value],
  () => {
    void nextTick(drawWaveform);
  }
);

onMounted(() => {
  void nextTick(drawWaveform);
});
</script>

<style lang="scss" src="./trim-popover.scss" scoped></style>
