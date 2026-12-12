<template>
  <component
    :is="iconComponent"
    v-if="iconComponent"
    v-bind="$attrs"
    class="base-icon"
    :class="props.customClass"
    :size="props.size"
    :color="props.color"
    :stroke-width="props.strokeWidth"
    @click="emits('click', $event)"
  />
</template>

<script setup lang="ts">
import type { Component } from 'vue';

import { isLucideIconName, lucideIcons } from './icons';

defineOptions({ inheritAttrs: false });

interface Props {
  /**
   * 已登记的 PascalCase 图标名，或由调用方直接传入的图标组件
   */
  icon: string | Component;

  /**
   * 图标宽高（px 或合法 SVG 尺寸）
   */
  size?: number | string;

  /**
   * 描边颜色，默认继承父级文本色
   */
  color?: string;

  /**
   * 描边粗细
   */
  strokeWidth?: number | string;

  /**
   * 额外样式类
   */
  customClass?: string;
}

interface Emits {
  /**
   * 转发图标点击事件
   */
  click: [event: MouseEvent];
}

const props = withDefaults(defineProps<Props>(), {
  size: 16,
  color: 'currentColor',
  strokeWidth: 1.85,
  customClass: '',
});

const emits = defineEmits<Emits>();

const iconComponent = computed<Component | undefined>(() => {
  if (typeof props.icon !== 'string') {
    return props.icon;
  }
  return isLucideIconName(props.icon) ? lucideIcons[props.icon] : undefined;
});
</script>

<style lang="scss" scoped>
.base-icon {
  flex-shrink: 0;
  vertical-align: middle;
}
</style>
