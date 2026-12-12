<template>
  <button
    :type="props.type"
    class="base-button"
    :class="[`base-button--${props.variant}`, `base-button--${props.size}`]"
    :disabled="props.disabled || props.loading"
    :aria-busy="props.loading || undefined"
  >
    <base-loading v-if="props.loading" :size="13" color="currentColor" aria-hidden="true" />
    <slot />
  </button>
</template>

<script setup lang="ts">
interface Props {
  /**
   * 原生按钮类型
   */
  type?: 'button' | 'submit' | 'reset';

  /**
   * 语义与视觉优先级
   */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';

  /**
   * 尺寸规格
   */
  size?: 'xs' | 'sm' | 'md';

  /**
   * 是否禁用交互
   */
  disabled?: boolean;

  /**
   * 是否展示执行中加载态并阻止连点
   */
  loading?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  type: 'button',
  variant: 'secondary',
  size: 'md',
  disabled: false,
  loading: false,
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
