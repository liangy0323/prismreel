<template>
  <div class="stage-timeline">
    <!-- 可选整曲情绪分镜条 -->
    <div v-if="props.showStoryboard" class="stage-timeline__ribbon" role="region" aria-label="整曲情绪分镜条">
      <span class="stage-timeline__ribbon-tag">
        <base-icon icon="Clapperboard" :size="12" aria-hidden="true" />
        <span>{{ props.storyboardLoop ? '循环分镜' : '情绪分镜' }}</span>
      </span>

      <div class="stage-timeline__ribbon-track">
        <button
          type="button"
          v-for="section in props.storyboardSections"
          :key="section.id"
          class="stage-timeline__ribbon-seg"
          :class="{ 'stage-timeline__ribbon-seg--active': section.id === props.activeSectionId }"
          :style="{ flexGrow: Math.max(1, section.endSec - section.startSec), '--seg-color': section.color }"
          :title="`${section.label} (${formatTimecode(section.startSec)}–${formatTimecode(section.endSec)}) · ${section.visualStyle}`"
          @click="emits('select-section', section)"
        >
          <span class="stage-timeline__ribbon-dot" aria-hidden="true" />
          <span class="stage-timeline__ribbon-label">{{ section.shortLabel }}</span>
        </button>

        <span class="stage-timeline__ribbon-cursor" :style="{ left: `${ribbonPct}%` }" aria-hidden="true" />
      </div>

      <span v-if="activeSectionSummary" class="stage-timeline__ribbon-summary">
        {{ activeSectionSummary }}
      </span>
    </div>

    <!-- 播放传输与曲目信息栏 -->
    <div class="stage-timeline__head">
      <div class="stage-timeline__transport">
        <button
          type="button"
          class="stage-timeline__play-btn"
          :class="{ 'stage-timeline__play-btn--playing': props.isPlaying }"
          :disabled="props.isLoading"
          :title="props.isLoading ? '正在解析音轨…' : props.isPlaying ? '暂停预览（Space）' : '播放预览（Space）'"
          :aria-label="props.isLoading ? '正在解析音轨' : props.isPlaying ? '暂停预览' : '播放预览'"
          :aria-pressed="props.isPlaying"
          @click="emits('toggle-play')"
        >
          <base-icon
            :icon="props.isPlaying ? 'Pause' : 'Play'"
            :size="14"
            :stroke-width="2.2"
            class="stage-timeline__play-icon"
            :class="{ 'stage-timeline__play-icon--nudge': !props.isPlaying }"
            aria-hidden="true"
          />
        </button>

        <base-button
          variant="icon"
          size="xs"
          class="stage-timeline__mute-btn"
          :title="props.isMuted ? '取消静音' : '静音'"
          :aria-label="props.isMuted ? '取消静音' : '静音'"
          @click="emits('toggle-mute')"
        >
          <base-icon :icon="props.isMuted ? 'VolumeX' : 'Volume2'" :size="15" />
        </base-button>

        <span class="stage-timeline__timecode u-tabular">
          <strong class="stage-timeline__time-now">{{ formatPreciseTimecode(clipTime) }}</strong>
          <span class="stage-timeline__time-sep">/</span>
          <span>{{ formatPreciseTimecode(clipDuration) }}</span>
        </span>
      </div>

      <div class="stage-timeline__meta">
        <span class="stage-timeline__track-name" :title="props.audioName">
          <base-icon icon="Music" :size="12" aria-hidden="true" />
          <span>{{ props.audioName }}</span>
        </span>
        <span
          class="stage-timeline__meta-pill u-tabular"
          :class="{ 'stage-timeline__meta-pill--accent': isTrimmed || props.isLoading }"
        >
          {{ props.isLoading ? '解析中…' : trimBadgeLabel }}
        </span>
      </div>
    </div>

    <!-- 交互式 PCM 音频波形时间轴 -->
    <div
      ref="trackBoxRef"
      class="stage-timeline__wave-track"
      :class="{ 'stage-timeline__wave-track--loading': props.isLoading }"
      role="slider"
      @keydown.space.stop.prevent="emits('toggle-play')"
      tabindex="0"
      aria-label="音频波形时间轴"
      :aria-busy="props.isLoading || undefined"
      :aria-valuemin="0"
      :aria-valuemax="Math.round(safeDuration)"
      :aria-valuenow="Math.round(props.currentTimeSec)"
      @pointerdown="handlePointerDown"
      @pointermove="handlePointerMove"
      @pointerup="handlePointerUp"
      @pointercancel="handlePointerUp"
    >
      <canvas ref="waveCanvasRef" class="stage-timeline__canvas" />
      <transition name="stage-timeline-fade">
        <div v-if="props.isLoading" class="stage-timeline__wave-loading" role="status" aria-live="polite">
          <div class="stage-timeline__wave-loading-pill">
            <base-loading :size="14" />
            <span>{{ props.waveformStatus || '正在解析音轨与波形…' }}</span>
          </div>
        </div>
      </transition>
      <span v-if="!props.isLoading && props.waveformStatus" class="stage-timeline__wave-status" role="status">{{
        props.waveformStatus
      }}</span>

      <div
        v-if="!props.isLoading && isTrimmed"
        class="stage-timeline__trim-bounds"
        :style="{ left: `${trimStartPct}%`, width: `${Math.max(1, trimEndPct - trimStartPct)}%` }"
        aria-hidden="true"
      />

      <div
        v-if="!props.isLoading"
        class="stage-timeline__playhead"
        :style="{ left: `${playheadPct}%` }"
        aria-hidden="true"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useThemeStore } from '@/stores';
import type { AudioTrimRange, MusicStoryboardSection } from '@/types';

import { formatPreciseTimecode, formatTimecode } from '../data/preview';

interface Props {
  /**
   * 当前是否处于播放态
   */
  isPlaying: boolean;

  /**
   * 当前是否静音
   */
  isMuted: boolean;

  /**
   * 当前播放头时间（秒）
   */
  currentTimeSec: number;

  /**
   * 音频总时长（秒）
   */
  durationSec: number;
  /**
   * 计入音效后的实际播放速率
   */
  effectiveRate: number;

  /**
   * 当前绑定音轨名称
   */
  audioName: string;

  /**
   * 音频裁剪选区
   */
  trim: AudioTrimRange;

  /**
   * 归一化 PCM 波形振幅数据
   */
  waveformPeaks: readonly number[];
  /**
   * 波形分析及显示状态
   */
  waveformStatus: string;

  /**
   * 是否正在解码或写入新选择的音频
   */
  isLoading?: boolean;

  /**
   * 是否展示整曲情绪分镜带
   */
  showStoryboard: boolean;

  /**
   * 分镜序列是否开启周期循环
   */
  storyboardLoop?: boolean;

  /**
   * 整曲分镜段落列表
   */
  storyboardSections: readonly MusicStoryboardSection[];

  /**
   * 当前命中分镜段落 ID
   */
  activeSectionId: string | null;
}

interface Emits {
  /**
   * 切换播放与暂停
   */
  'toggle-play': [];
  /**
   * 切换静音
   */
  'toggle-mute': [];
  /**
   * 移动播放头到指定时间
   */
  seek: [timeSec: number];
  /**
   * 切换时间轴分段
   */
  'select-section': [section: MusicStoryboardSection];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();
const themeStore = useThemeStore();
const { mode, accent } = storeToRefs(themeStore);

const trackBoxRef = useTemplateRef<HTMLDivElement>('trackBoxRef');
const waveCanvasRef = useTemplateRef<HTMLCanvasElement>('waveCanvasRef');

let isScrubbing = false;
let resizeObserver: ResizeObserver | undefined;

const safeDuration = computed(() => Math.max(0.001, props.durationSec));
const clipDuration = computed(
  () => Math.max(0, Math.min(props.durationSec, props.trim.endSec) - props.trim.startSec) / props.effectiveRate
);
const clipTime = computed(() =>
  Math.min(clipDuration.value, Math.max(0, props.currentTimeSec - props.trim.startSec) / props.effectiveRate)
);
const playheadPct = computed(() => Math.min(100, Math.max(0, (props.currentTimeSec / safeDuration.value) * 100)));
const trimStartPct = computed(() => Math.min(100, Math.max(0, (props.trim.startSec / safeDuration.value) * 100)));
const trimEndPct = computed(() => Math.min(100, Math.max(0, (props.trim.endSec / safeDuration.value) * 100)));

const isTrimmed = computed(() => props.trim.startSec > 0.15 || props.trim.endSec < safeDuration.value - 0.15);

const ribbonPct = computed(() => {
  const sections = props.storyboardSections;
  if (props.storyboardLoop && sections.length) {
    const start = sections[0]!.startSec;
    const end = sections[sections.length - 1]!.endSec;
    const span = end - start;
    if (span > 0.05) {
      const offset = Math.max(0, props.currentTimeSec - start);
      const local = offset % span;
      return Math.min(100, Math.max(0, (local / span) * 100));
    }
  }
  return Math.min(
    100,
    Math.max(
      0,
      ((props.currentTimeSec - props.trim.startSec) /
        Math.max(0.001, (props.trim.endSec || safeDuration.value) - props.trim.startSec)) *
        100
    )
  );
});
const trimBadgeLabel = computed(() => {
  const len = Math.max(1, Math.round(clipDuration.value));
  return isTrimmed.value
    ? `裁剪 ${formatTimecode(props.trim.startSec)}–${formatTimecode(props.trim.endSec)} (${len}s)`
    : `全曲 ${formatTimecode(clipDuration.value)}`;
});

const activeSectionSummary = computed(() => {
  const current = props.storyboardSections.find((item) => item.id === props.activeSectionId);
  return current ? `${current.label} · ${current.visualStyle}` : '';
});

const drawWaveform = (): void => {
  const canvas = waveCanvasRef.value;
  const peaks = props.waveformPeaks;
  if (!canvas) return;

  const rect = canvas.getBoundingClientRect();
  const logicalW = Math.max(240, Math.round(rect.width || 680));
  const logicalH = Math.max(40, Math.round(rect.height || 56));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const targetW = Math.round(logicalW * dpr);
  const targetH = Math.round(logicalH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, logicalW, logicalH);
  if (!peaks.length && props.waveformStatus && !props.isLoading) {
    ctx.restore();
    return;
  }

  const styles = getComputedStyle(document.documentElement);
  const primaryColor = styles.getPropertyValue('--color-primary').trim() || '#2dd4bf';
  const isLight = document.documentElement.dataset.theme === 'light';
  const unplayedColor = isLight ? 'rgba(24, 24, 27, 0.42)' : 'rgba(255, 255, 255, 0.42)';
  const outsideColor = isLight ? 'rgba(24, 24, 27, 0.1)' : 'rgba(255, 255, 255, 0.09)';

  // 空轨按可用宽度绘制等高短柱，真实波形仍逐个采样点绘制。
  const count = peaks.length || Math.floor(logicalW / 5);
  const step = logicalW / count;
  const barW = peaks.length ? Math.max(1.8, Math.min(3.4, step - 1.6)) : 2.5;
  const startRatio = props.trim.startSec / safeDuration.value;
  const endRatio = props.trim.endSec / safeDuration.value;
  const playRatio = props.currentTimeSec / safeDuration.value;

  for (let i = 0; i < count; i += 1) {
    const ratio = i / count;
    const val = Math.min(1, Math.max(0.08, peaks[i] ?? 0));
    const barH = peaks.length ? Math.max(4, val * (logicalH - 14)) : 6;
    const x = i * step + (step - barW) * 0.5;
    const y = (logicalH - barH) * 0.5;

    if (ratio < startRatio || ratio > endRatio) {
      ctx.fillStyle = outsideColor;
    } else if (ratio <= playRatio) {
      ctx.fillStyle = primaryColor;
    } else {
      ctx.fillStyle = unplayedColor;
    }

    ctx.beginPath();
    ctx.roundRect(x, y, barW, barH, Math.min(2, barW * 0.5));
    ctx.fill();
  }

  ctx.restore();
};

const seekFromPointer = (clientX: number): void => {
  const box = trackBoxRef.value;
  if (!box) return;
  const rect = box.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
  emits('seek', Math.round(ratio * safeDuration.value * 100) / 100);
};

const handlePointerDown = (event: PointerEvent): void => {
  if (props.isLoading) return;
  const box = trackBoxRef.value;
  if (!box) return;
  isScrubbing = true;
  seekFromPointer(event.clientX);
  try {
    box.setPointerCapture(event.pointerId);
  } catch {
    // 忽略指针捕获失败
  }
};

const handlePointerMove = (event: PointerEvent): void => {
  if (!isScrubbing) return;
  seekFromPointer(event.clientX);
};

const handlePointerUp = (): void => {
  isScrubbing = false;
};

watch(
  () => [
    props.waveformPeaks,
    props.waveformStatus,
    props.isLoading,
    props.currentTimeSec,
    props.trim.startSec,
    props.trim.endSec,
    mode.value,
    accent.value,
  ],
  () => {
    void nextTick(drawWaveform);
  }
);

onMounted(() => {
  void nextTick(drawWaveform);
  if (typeof ResizeObserver === 'function' && trackBoxRef.value) {
    resizeObserver = new ResizeObserver(drawWaveform);
    resizeObserver.observe(trackBoxRef.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
});
</script>

<style lang="scss" src="./stage-timeline.scss" scoped></style>
