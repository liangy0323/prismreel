<template>
  <span
    class="base-input"
    :class="[$attrs.class, `base-input--${props.size}`]"
    :style="$attrs.style as StyleValue"
    :data-invalid="props.invalid || undefined"
  >
    <span v-if="$slots.prefix" class="base-input__addon">
      <slot name="prefix" />
    </span>

    <input
      v-bind="getInputAttrs()"
      v-model="value"
      class="base-input__native"
      :type="props.showPassword && passwordVisible ? 'text' : props.type"
      :disabled="props.disabled"
      :readonly="props.readonly"
      :aria-invalid="props.invalid || undefined"
    />

    <base-button
      v-if="props.clearable && value && !props.disabled && !props.readonly"
      variant="icon"
      size="xs"
      aria-label="清空输入"
      @click="handleClear"
    >
      <base-icon icon="X" :size="13" aria-hidden="true" />
    </base-button>

    <base-button
      v-if="props.showPassword"
      variant="icon"
      size="xs"
      :disabled="props.disabled"
      :aria-label="passwordVisible ? '隐藏密码' : '显示密码'"
      @click="handleTogglePassword"
    >
      <base-icon :icon="passwordVisible ? 'EyeOff' : 'Eye'" :size="14" aria-hidden="true" />
    </base-button>

    <span v-if="$slots.suffix" class="base-input__addon">
      <slot name="suffix" />
    </span>
  </span>
</template>

<script setup lang="ts">
import type { StyleValue } from 'vue';

defineOptions({ inheritAttrs: false });

const value = defineModel<string>({ required: true });

interface Props {
  /**
   * 控件尺寸（sm 紧凑面板，md 常规表单）
   */
  size?: 'sm' | 'md';

  /**
   * 原生输入类型
   */
  type?: 'text' | 'url' | 'password' | 'search';

  /**
   * 有内容时是否展示清空按钮
   */
  clearable?: boolean;

  /**
   * 是否展示密码可见性切换按钮
   */
  showPassword?: boolean;

  /**
   * 是否处于校验错误态
   */
  invalid?: boolean;

  /**
   * 是否禁用输入
   */
  disabled?: boolean;

  /**
   * 是否只读
   */
  readonly?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  size: 'md',
  type: 'text',
  clearable: false,
  showPassword: false,
  invalid: false,
  disabled: false,
  readonly: false,
});

const passwordVisible = ref(false);
const attrs = useAttrs();

/**
 * 透传除 class/style 外的原生输入属性到内部 input 元素。
 */
const getInputAttrs = () =>
  Object.fromEntries(Object.entries(attrs).filter(([name]) => name !== 'class' && name !== 'style'));

const handleClear = (): void => {
  value.value = '';
};

const handleTogglePassword = (): void => {
  passwordVisible.value = !passwordVisible.value;
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
