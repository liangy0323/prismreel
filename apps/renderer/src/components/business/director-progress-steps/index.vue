<script setup lang="ts">
import type { DirectorProgressRow, LucideIconName } from '@/types';

interface Props {
  /**
   * 当前正在执行的任务标题（默认「AI 导演创作中」）
   */
  title?: string;

  /**
   * 按发生顺序排列的导演回合进度阶段
   */
  steps: readonly DirectorProgressRow[];

  /**
   * 顶部 AI 创作中状态是否仍处于活动态
   */
  active?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  title: 'AI 导演创作中',
  active: true,
});

/**
 * 仅展示已开始或已完成的真实步骤，像真实 Agent 工作流一样随执行自然浮现
 */
const visibleSteps = computed(() => props.steps.filter((step) => step.status !== 'pending'));

const resolveStepIcon = (step: DirectorProgressRow): LucideIconName => {
  if (step.icon) return step.icon;
  if (step.status === 'error' || step.status === 'warning') return 'CircleAlert';
  return 'Terminal';
};
</script>

<template>
  <div v-if="props.active || visibleSteps.length > 0" class="director-progress" aria-live="polite">
    <div v-if="props.active" class="director-progress__head" role="status">
      <base-spark-loading :size="17" :duration="1600" color="var(--color-primary)" label="" />
      <span class="director-progress__title">{{ props.title }}</span>
    </div>

    <ul v-if="visibleSteps.length > 0" class="director-progress__list" aria-label="AI 导演执行任务">
      <li
        v-for="step in visibleSteps"
        :key="step.id"
        class="director-progress__item"
        :class="`director-progress__item--${step.status}`"
      >
        <span class="director-progress__icon-slot" aria-hidden="true">
          <base-icon :icon="resolveStepIcon(step)" :size="14" :stroke-width="1.8" />
        </span>
        <span class="director-progress__text">
          {{ step.status === 'done' && step.doneLabel ? step.doneLabel : step.label }}
        </span>
        <span v-if="step.detail" class="director-progress__detail u-tabular">{{ step.detail }}</span>
      </li>
    </ul>
  </div>
</template>

<style lang="scss" src="./index.scss" scoped></style>
