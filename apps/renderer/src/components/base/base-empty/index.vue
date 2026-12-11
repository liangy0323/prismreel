<script setup lang="ts">
import type { BaseEmptySize, BaseEmptyVariant } from '@/types';

interface Props {
  /**
   * 空态主标题
   */
  title?: string;

  /**
   * 空态辅助引导文案
   */
  description?: string;

  /**
   * 矢量插画语义变体
   */
  variant?: BaseEmptyVariant;

  /**
   * 留白与插画尺寸档位
   */
  size?: BaseEmptySize;
}

const props = withDefaults(defineProps<Props>(), {
  title: '暂无内容',
  description: '',
  variant: 'default',
  size: 'md',
});

const uniqueId = useId();
const glowId = `base-empty-glow-${uniqueId}`;
const cardGradId = `base-empty-card-${uniqueId}`;
</script>

<template>
  <div class="base-empty" :class="`base-empty--${props.size}`" role="status">
    <div class="base-empty__visual" aria-hidden="true">
      <slot name="icon">
        <!-- 音乐视效空态：黑胶唱片 + 律动声波 -->
        <svg
          v-if="props.variant === 'music'"
          class="base-empty__svg"
          viewBox="0 0 128 96"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <radialGradient :id="glowId" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="var(--color-primary)" stop-opacity="0.2" />
              <stop offset="100%" stop-color="var(--color-primary)" stop-opacity="0" />
            </radialGradient>
            <linearGradient :id="cardGradId" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="var(--bg-surface-elevated)" />
              <stop offset="100%" stop-color="var(--bg-surface)" />
            </linearGradient>
          </defs>
          <ellipse cx="64" cy="52" rx="48" ry="34" :fill="`url(#${glowId})`" />
          <g transform="translate(82 48)">
            <circle r="24" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-width="1.4" />
            <circle r="17" stroke="var(--border-default)" stroke-width="1" stroke-dasharray="14 6" />
            <circle r="7" fill="var(--color-primary-soft)" stroke="var(--color-primary-border)" stroke-width="1.2" />
            <circle r="2.2" fill="var(--color-primary)" />
          </g>
          <rect
            x="24"
            y="22"
            width="56"
            height="54"
            rx="10"
            :fill="`url(#${cardGradId})`"
            stroke="var(--border-strong)"
            stroke-width="1.4"
          />
          <rect
            x="31"
            y="29"
            width="42"
            height="28"
            rx="6"
            fill="var(--bg-subtle)"
            stroke="var(--border-default)"
            stroke-width="1"
          />
          <path
            d="M36 44C39.5 44 41.2 38 44.5 38C47.8 38 49.4 49 52.8 49C56.2 49 57.6 36.5 60.8 36.5C63.6 36.5 65 44 68 44"
            stroke="var(--color-primary)"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <rect x="31" y="63" width="22" height="3.5" rx="1.75" fill="var(--text-muted)" fill-opacity="0.35" />
          <rect x="31" y="69.5" width="14" height="2.5" rx="1.25" fill="var(--text-muted)" fill-opacity="0.22" />
        </svg>

        <!-- 模板空态：双层分镜风格卡 -->
        <svg
          v-else-if="props.variant === 'template'"
          class="base-empty__svg"
          viewBox="0 0 128 96"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <radialGradient :id="glowId" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="var(--color-primary)" stop-opacity="0.18" />
              <stop offset="100%" stop-color="var(--color-primary)" stop-opacity="0" />
            </radialGradient>
            <linearGradient :id="cardGradId" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="var(--bg-surface-elevated)" />
              <stop offset="100%" stop-color="var(--bg-surface)" />
            </linearGradient>
          </defs>
          <ellipse cx="64" cy="52" rx="48" ry="34" :fill="`url(#${glowId})`" />
          <g transform="rotate(-6 64 52)">
            <rect
              x="26"
              y="22"
              width="66"
              height="48"
              rx="9"
              fill="var(--bg-subtle)"
              stroke="var(--border-default)"
              stroke-width="1.3"
            />
          </g>
          <rect
            x="34"
            y="24"
            width="68"
            height="50"
            rx="10"
            :fill="`url(#${cardGradId})`"
            stroke="var(--border-strong)"
            stroke-width="1.4"
          />
          <circle cx="51" cy="43" r="4.5" fill="var(--color-primary)" fill-opacity="0.85" />
          <circle cx="62" cy="43" r="4.5" fill="var(--color-primary-soft)" stroke="var(--color-primary-border)" />
          <rect x="72" y="39.5" width="18" height="3" rx="1.5" fill="var(--text-muted)" fill-opacity="0.4" />
          <rect x="42" y="61" width="32" height="3.5" rx="1.75" fill="var(--text-muted)" fill-opacity="0.32" />
        </svg>

        <!-- 默认空态：极简层叠胶片收件盘 -->
        <svg v-else class="base-empty__svg" viewBox="0 0 128 96" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient :id="glowId" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="var(--color-primary)" stop-opacity="0.16" />
              <stop offset="100%" stop-color="var(--color-primary)" stop-opacity="0" />
            </radialGradient>
            <linearGradient :id="cardGradId" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="var(--bg-surface-elevated)" />
              <stop offset="100%" stop-color="var(--bg-surface)" />
            </linearGradient>
          </defs>
          <ellipse cx="64" cy="54" rx="46" ry="32" :fill="`url(#${glowId})`" />
          <rect
            x="32"
            y="22"
            width="64"
            height="50"
            rx="10"
            :fill="`url(#${cardGradId})`"
            stroke="var(--border-strong)"
            stroke-width="1.4"
          />
          <path
            d="M32 52H48.5L53 58H75L79.5 52H96"
            stroke="var(--border-strong)"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <rect x="44" y="33" width="40" height="3.5" rx="1.75" fill="var(--text-muted)" fill-opacity="0.32" />
          <rect x="50" y="41" width="28" height="3" rx="1.5" fill="var(--text-muted)" fill-opacity="0.2" />
          <circle cx="96" cy="24" r="3" fill="var(--color-primary)" fill-opacity="0.7" />
        </svg>
      </slot>
    </div>

    <div class="base-empty__body">
      <p v-if="props.title || $slots.title" class="base-empty__title">
        <slot name="title">{{ props.title }}</slot>
      </p>
      <p v-if="props.description || $slots.description" class="base-empty__desc">
        <slot name="description">{{ props.description }}</slot>
      </p>
    </div>

    <div v-if="$slots.default" class="base-empty__actions">
      <slot />
    </div>
  </div>
</template>

<style lang="scss" src="./index.scss" scoped></style>
