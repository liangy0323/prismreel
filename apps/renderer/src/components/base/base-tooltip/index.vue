<script setup lang="ts">
import type { CSSProperties } from 'vue';

import { useEscapeStack } from '@/composables/use-escape-stack';
import { useZIndex } from '@/composables/use-z-index';

interface Props {
  /**
   * 悬停提示文案
   */
  text: string;

  /**
   * 首选显示方向
   */
  placement?: 'top' | 'bottom';
}

const props = withDefaults(defineProps<Props>(), {
  placement: 'top',
});

const { nextZIndex } = useZIndex();

const tooltipId = `base-tooltip-${useId()}`;
const trigger = useTemplateRef<HTMLSpanElement>('trigger');
const content = useTemplateRef<HTMLSpanElement>('content');
const hovered = ref(false);
const focused = ref(false);
const dismissed = ref(false);
const position = shallowRef<CSSProperties | null>(null);
let closeTimer: ReturnType<typeof setTimeout> | undefined;

const isOpen = computed(() => !dismissed.value && (hovered.value || focused.value));

useEscapeStack(isOpen, () => {
  dismissed.value = true;
});

const handleContentEnter = (): void => {
  clearTimeout(closeTimer);
  hovered.value = true;
};

const handleTriggerEnter = (): void => {
  dismissed.value = false;
  handleContentEnter();
};

const handlePointerLeave = (): void => {
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    hovered.value = false;
  }, 100);
};

const handleFocusIn = (): void => {
  dismissed.value = false;
  focused.value = true;
};

const handleFocusOut = (event: FocusEvent): void => {
  if (event.relatedTarget instanceof Node && trigger.value?.contains(event.relatedTarget)) {
    return;
  }
  focused.value = false;
};

watch(
  isOpen,
  (open, _, onCleanup) => {
    const anchor = trigger.value;
    const tooltip = content.value;
    if (!open || !anchor || !tooltip) {
      return;
    }

    const zIndex = `calc(var(--z-overlay-stack) + ${nextZIndex()})`;
    const gap = 6;
    const edge = 8;

    const updatePosition = (): void => {
      const rect = anchor.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      const height = document.documentElement.clientHeight;
      if (rect.bottom <= 0 || rect.top >= height || rect.right <= 0 || rect.left >= width) {
        position.value = null;
        return;
      }

      const tooltipWidth = tooltip.offsetWidth;
      const tooltipHeight = tooltip.offsetHeight;
      const spaceAbove = rect.top - gap - edge;
      const spaceBelow = height - rect.bottom - gap - edge;
      const preferTop = props.placement === 'top';
      const preferredSpace = preferTop ? spaceAbove : spaceBelow;
      const otherSpace = preferTop ? spaceBelow : spaceAbove;
      const showAbove = preferredSpace < tooltipHeight && otherSpace > preferredSpace ? !preferTop : preferTop;
      const top = showAbove ? rect.top - gap - tooltipHeight : rect.bottom + gap;
      const left = (rect.left + rect.right - tooltipWidth) / 2;
      position.value = {
        top: `${Math.max(edge, Math.min(top, height - tooltipHeight - edge))}px`,
        left: `${Math.max(edge, Math.min(left, width - tooltipWidth - edge))}px`,
        zIndex,
      };
    };

    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(anchor);
    observer.observe(tooltip);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    onCleanup(() => {
      observer.disconnect();
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
      position.value = null;
    });
  },
  { flush: 'post' }
);

onScopeDispose(() => clearTimeout(closeTimer));
</script>

<template>
  <span
    ref="trigger"
    class="base-tooltip"
    @pointerenter="handleTriggerEnter"
    @pointerleave="handlePointerLeave"
    @focusin="handleFocusIn"
    @focusout="handleFocusOut"
  >
    <slot :described-by="tooltipId" />
  </span>

  <teleport to="body">
    <span
      v-show="isOpen"
      :id="tooltipId"
      ref="content"
      class="base-tooltip__content"
      role="tooltip"
      :style="position ?? { visibility: 'hidden' }"
      @pointerenter="handleContentEnter"
      @pointerleave="handlePointerLeave"
    >
      {{ props.text }}
    </span>
  </teleport>
</template>

<style lang="scss" scoped>
.base-tooltip {
  display: inline-flex;
  flex: none;
  align-items: center;

  &__content {
    position: fixed;
    width: max-content;
    max-width: min(240px, calc(100vw - 16px));
    padding: 6px 10px;
    border: 1px solid var(--border-default);
    border-radius: var(--radius-sm);
    background-color: var(--bg-surface-elevated);
    box-shadow: var(--shadow-popover);
    color: var(--text-primary);
    font-size: 12.5px;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
}
</style>
