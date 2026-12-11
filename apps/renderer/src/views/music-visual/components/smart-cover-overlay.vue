<script setup lang="ts">
import type { CSSProperties } from 'vue';

import type { MusicCoverAsset } from '@/types';

interface Props {
  /**
   * 智能封面实时配置
   */
  cover: MusicCoverAsset;

  /**
   * 曲目主标题（电影徽标形态展示）
   */
  trackTitle: string;

  /**
   * 歌手 / 创作者名（电影徽标形态展示）
   */
  artist: string;

  /**
   * 舞台是否处于播放中（用于驱动黑胶封套碟片旋转）
   */
  isPlaying: boolean;

  /**
   * 是否处于 8D 环绕声场（用于驱动悬浮卡微幅呼吸偏转）
   */
  isOrbitFx?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  isOrbitFx: false,
});

const wrapperStyle = computed<CSSProperties>(() => ({
  '--cover-scale': String(props.cover.scale),
  '--cover-accent': props.cover.extractedPalette.accent,
}));
</script>

<template>
  <transition name="smart-cover-pop">
    <div
      v-if="props.cover.enabled && props.cover.dataUrl"
      class="smart-cover"
      :class="[
        `smart-cover--${props.cover.anchor}`,
        `smart-cover--${props.cover.style}`,
        { 'smart-cover--orbit': props.isOrbitFx && props.isPlaying },
      ]"
      :style="wrapperStyle"
      aria-label="智能封面实景叠加层"
    >
      <!-- 形态 1：3D 悬浮卡 -->
      <div v-if="props.cover.style === 'floating-card'" class="smart-cover__floating">
        <img :src="props.cover.dataUrl" :alt="props.cover.title" class="smart-cover__floating-img" />
        <span class="smart-cover__floating-sheen" aria-hidden="true" />
      </div>

      <!-- 形态 2：黑胶封套（真封面封套 + 半露旋转黑胶唱片） -->
      <div v-else-if="props.cover.style === 'vinyl-sleeve'" class="smart-cover__sleeve-wrap">
        <span
          class="smart-cover__vinyl-disc"
          :class="{ 'smart-cover__vinyl-disc--spinning': props.isPlaying }"
          aria-hidden="true"
        >
          <span class="smart-cover__vinyl-label" />
        </span>
        <div class="smart-cover__sleeve-card">
          <img :src="props.cover.dataUrl" :alt="props.cover.title" class="smart-cover__sleeve-img" />
        </div>
      </div>

      <!-- 形态 3：电影徽标（紧凑圆角角标，避让画面主体） -->
      <div v-else class="smart-cover__badge">
        <img :src="props.cover.dataUrl" :alt="props.cover.title" class="smart-cover__badge-img" />
        <div class="smart-cover__badge-copy">
          <span class="smart-cover__badge-title">{{ props.trackTitle }}</span>
          <span class="smart-cover__badge-sub">{{ props.artist || 'PrismReel Music' }}</span>
        </div>
      </div>
    </div>
  </transition>
</template>

<style lang="scss" src="./smart-cover-overlay.scss" scoped></style>
