<template>
  <div class="controls-audio">
    <div class="controls-audio__head">
      <span class="controls-audio__title">空间与氛围声场</span>
      <span class="controls-audio__pill u-tabular" :class="{ 'controls-audio__pill--muted': props.fxPreset === 'off' }">
        {{ activeMeta.label }}
        <template v-if="props.fxPreset === 'slowed-reverb'"> · {{ props.playbackRate.toFixed(2) }}x</template>
      </span>
    </div>

    <div class="controls-audio__grid" role="radiogroup" @keydown="handleChoiceKeydown" aria-label="空间声场选择">
      <button
        type="button"
        v-for="item in AUDIO_FX_PRESETS"
        :key="item.id"
        role="radio"
        :tabindex="props.fxPreset === item.id ? 0 : -1"
        class="controls-audio__card"
        :class="{
          'controls-audio__card--active': props.fxPreset === item.id,
          'controls-audio__card--wide': item.id === 'off',
        }"
        :aria-checked="props.fxPreset === item.id"
        @click="emits('select-fx-preset', item.id)"
      >
        <span class="controls-audio__card-top">
          <span class="controls-audio__card-name">{{ item.label }}</span>
          <span class="controls-audio__card-tag">{{ item.shortLabel }}</span>
        </span>
        <span class="controls-audio__card-desc">{{ item.subtitle }}</span>
      </button>
    </div>

    <div v-if="props.fxPreset !== 'off'" class="controls-audio__sliders">
      <base-slider
        :model-value="props.fxIntensity"
        label="声场强度"
        :min="0.15"
        :max="1"
        :step="0.05"
        :readout="`${Math.round(props.fxIntensity * 100)}%`"
        :reset-value="0.72"
        @update:model-value="emits('update-fx-intensity', $event)"
      />

      <template v-if="props.fxPreset === 'slowed-reverb'">
        <base-slider
          :model-value="props.playbackRate"
          label="慢放倍速"
          :min="0.78"
          :max="0.94"
          :step="0.01"
          :readout="`${props.playbackRate.toFixed(2)}x`"
          :reset-value="0.86"
          @update:model-value="emits('update-playback-rate', $event)"
        />
        <p class="controls-audio__note u-tabular">{{ slowedDurationHint }}</p>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { handleChoiceKeydown } from '@/utils';
import type { MusicAudioFxPreset } from '@/types';

import { AUDIO_FX_PRESETS } from '../data/preview';

interface Props {
  /**
   * 当前激活的空间声场预设
   */
  fxPreset: MusicAudioFxPreset;

  /**
   * 声场强度（0.15~1）
   */
  fxIntensity: number;

  /**
   * Slowed + Reverb 播放倍速（0.78~0.94）
   */
  playbackRate: number;

  /**
   * 当前裁剪起止时间，用于实时估算慢放成片时长
   */
  trimStartSec: number;
  /**
   * 音频裁剪终点，单位秒
   */
  trimEndSec: number;
}

interface Emits {
  /**
   * 应用声场预设
   */
  'select-fx-preset': [preset: MusicAudioFxPreset];
  /**
   * 调整声场强度
   */
  'update-fx-intensity': [intensity: number];
  /**
   * 调整播放速率
   */
  'update-playback-rate': [rate: number];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();

const activeMeta = computed(() => AUDIO_FX_PRESETS.find((item) => item.id === props.fxPreset) ?? AUDIO_FX_PRESETS[0]!);

const slowedDurationHint = computed(() => {
  const sourceSpan = Math.max(0, props.trimEndSec - props.trimStartSec);
  const outputSpan = sourceSpan / Math.max(0.5, props.playbackRate);
  return `原片段 ${sourceSpan.toFixed(1)}s → 慢放成片 ${outputSpan.toFixed(1)}s（歌词、波形与导出自动锁相）`;
});
</script>

<style lang="scss" src="./controls-audio.scss" scoped></style>
