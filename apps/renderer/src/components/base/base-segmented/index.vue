<template>
  <div
    ref="groupRef"
    class="base-segmented"
    :class="[`base-segmented--${props.size}`, `base-segmented--${props.layout}`]"
    role="radiogroup"
    :aria-label="props.label"
    :aria-disabled="props.disabled || undefined"
  >
    <div
      v-for="(option, index) in props.options"
      :key="String(option.value)"
      role="radio"
      class="base-segmented__option"
      :class="{
        'base-segmented__option--active': props.modelValue === option.value,
        'base-segmented__option--disabled': props.disabled || option.disabled,
      }"
      :aria-checked="props.modelValue === option.value"
      :aria-disabled="props.disabled || option.disabled || undefined"
      :tabindex="props.disabled || option.disabled ? -1 : index === tabIndex ? 0 : -1"
      @click="!props.disabled && !option.disabled && handleSelect(option.value, $event)"
      @keydown="handleKeydown(index, $event)"
    >
      <slot name="option" :option="option" :selected="props.modelValue === option.value">
        <base-icon v-if="option.icon" :icon="option.icon" :size="14" class="base-segmented__icon" aria-hidden="true" />
        <span class="base-segmented__label">
          <span>{{ option.label }}</span>
          <span v-if="option.description" class="base-segmented__description">{{ option.description }}</span>
        </span>
      </slot>
    </div>
  </div>
</template>

<script setup lang="ts" generic="Value extends string | number">
import type { SegmentedOption } from '@/types';

interface Props {
  /**
   * 当前选项值
   */
  modelValue: Value;

  /**
   * 分段选项列表
   */
  options: readonly SegmentedOption<Value>[];

  /**
   * 无障碍分组名称
   */
  label: string;

  /**
   * 控件密度
   */
  size?: 'sm' | 'md';

  /**
   * 组合轨道（track）或自适应卡片网格（tiles）
   */
  layout?: 'track' | 'tiles';

  /**
   * 是否禁用整组交互
   */
  disabled?: boolean;
}

interface Emits {
  /**
   * 同步当前选项
   */
  'update:modelValue': [value: Value];
  /**
   * 通知选项及触发事件
   */
  select: [value: Value, event: MouseEvent | KeyboardEvent];
}

const props = withDefaults(defineProps<Props>(), {
  size: 'sm',
  layout: 'track',
  disabled: false,
});

const emits = defineEmits<Emits>();
const groupRef = useTemplateRef<HTMLDivElement>('groupRef');

const availableIndexes = computed(() => props.options.flatMap((option, index) => (option.disabled ? [] : [index])));

const tabIndex = computed(() => {
  const selected = availableIndexes.value.find((index) => props.options[index]?.value === props.modelValue);
  return selected ?? availableIndexes.value[0];
});

const handleSelect = (value: Value, event: MouseEvent | KeyboardEvent): void => {
  if (props.disabled || value === props.modelValue) return;
  emits('update:modelValue', value);
  emits('select', value, event);
};

const handleKeydown = (index: number, event: KeyboardEvent): void => {
  const indexes = availableIndexes.value;
  const position = indexes.indexOf(index);
  if (props.disabled || position < 0) return;

  let nextPosition: number;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      nextPosition = (position + 1) % indexes.length;
      break;
    case 'ArrowLeft':
    case 'ArrowUp':
      nextPosition = (position + indexes.length - 1) % indexes.length;
      break;
    case 'Home':
      nextPosition = 0;
      break;
    case 'End':
      nextPosition = indexes.length - 1;
      break;
    default:
      return;
  }

  event.preventDefault();
  event.stopPropagation();
  const nextIndex = indexes[nextPosition];
  if (nextIndex === undefined) return;
  const option = props.options[nextIndex];
  if (!option) return;
  groupRef.value?.querySelectorAll<HTMLElement>('.base-segmented__option')[nextIndex]?.focus();
  handleSelect(option.value, event);
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
