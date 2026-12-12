<template>
  <teleport to="body">
    <transition
      name="base-dialog-fade"
      @after-enter="handleAfterEnter"
      @before-leave="handleBeforeLeave"
      @after-leave="handleAfterLeave"
    >
      <div
        v-if="visible"
        class="base-dialog__overlay"
        :class="{ 'base-dialog__overlay--center': props.alignCenter }"
        :style="{ zIndex: `calc(var(--z-dialog) + ${overlayZIndex})` }"
        @click="sameTargetEvents.onClick"
        @mousedown="sameTargetEvents.onMousedown"
        @mouseup="sameTargetEvents.onMouseup"
      >
        <div
          v-bind="$attrs"
          class="base-dialog"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="hasHeader ? titleId : undefined"
          :aria-label="!hasHeader && props.title ? props.title : undefined"
          :style="dialogStyle"
          @click.stop
        >
          <header v-if="hasHeader" class="base-dialog__header">
            <slot name="header" :title-id="titleId" :close="handleRequestClose">
              <h3 :id="titleId" class="base-dialog__title">{{ props.title }}</h3>
            </slot>
            <base-button
              v-if="props.showClose"
              variant="icon"
              size="sm"
              class="base-dialog__close"
              aria-label="关闭弹窗"
              @click="handleRequestClose"
            >
              <base-icon icon="X" :size="15" aria-hidden="true" />
            </base-button>
          </header>

          <base-button
            v-else-if="props.showClose"
            variant="icon"
            size="sm"
            class="base-dialog__close base-dialog__close--floating"
            aria-label="关闭弹窗"
            @click="handleRequestClose"
          >
            <base-icon icon="X" :size="15" aria-hidden="true" />
          </base-button>

          <div v-if="isRendered" class="base-dialog__body" :class="{ 'base-dialog__body--flush': !props.bodyPadding }">
            <base-scrollbar v-if="props.bodyPadding">
              <div class="base-dialog__content">
                <slot :close="handleRequestClose" />
              </div>
            </base-scrollbar>
            <slot v-else :close="handleRequestClose" />
          </div>

          <footer v-if="$slots.footer" class="base-dialog__footer">
            <slot name="footer" :close="handleRequestClose" />
          </footer>
        </div>
      </div>
    </transition>
  </teleport>
</template>

<script setup lang="ts">
import type { CSSProperties } from 'vue';

import { useEscapeStack, useSameTarget, useScrollLock, useZIndex } from '@/composables';

defineOptions({ inheritAttrs: false });

const visible = defineModel<boolean>({ default: false });

interface Props {
  /**
   * 弹窗标题文案
   */
  title?: string;

  /**
   * 弹窗宽度（数字按 px 处理）
   */
  width?: string | number;

  /**
   * 可选固定高度
   */
  height?: string | number;

  /**
   * 是否在视口内垂直居中显示
   */
  alignCenter?: boolean;

  /**
   * 是否渲染顶部标题栏
   */
  showHeader?: boolean;

  /**
   * 是否展示右上角关闭按钮
   */
  showClose?: boolean;

  /**
   * 是否保留默认内容区内边距与内置滚动条
   */
  bodyPadding?: boolean;

  /**
   * 是否允许点击遮罩层关闭
   */
  closeOnClickModal?: boolean;

  /**
   * 是否允许按 Escape 关闭
   */
  closeOnPressEscape?: boolean;

  /**
   * 关闭后是否销毁内部节点
   */
  destroyOnClose?: boolean;

  /**
   * 打开期间是否锁定文档滚动
   */
  lockScroll?: boolean;

  /**
   * 关闭前拦截钩子
   */
  beforeClose?: (done: (shouldCancel?: boolean) => void) => void;
}

const props = withDefaults(defineProps<Props>(), {
  title: '',
  width: 560,
  height: undefined,
  alignCenter: true,
  showHeader: true,
  showClose: true,
  bodyPadding: true,
  closeOnClickModal: true,
  closeOnPressEscape: true,
  destroyOnClose: false,
  lockScroll: true,
  beforeClose: undefined,
});

interface Emits {
  /**
   * 开始打开面板
   */
  open: [];
  /**
   * 面板入场动画结束
   */
  opened: [];
  /**
   * 请求关闭面板
   */
  close: [];
  /**
   * 关闭动画结束后通知外层释放内容
   */
  closed: [];
}

const emits = defineEmits<Emits>();

const slots = useSlots();
const { nextZIndex } = useZIndex();

const titleId = `base-dialog-title-${useId()}`;
const overlayZIndex = ref(0);
const isRendered = ref(false);

const hasHeader = computed<boolean>(() => {
  return props.showHeader && Boolean(props.title || slots.header || props.showClose);
});

const dialogStyle = computed<CSSProperties>(() => {
  const style: CSSProperties = {
    width: typeof props.width === 'number' ? `${props.width}px` : props.width,
  };
  if (props.height !== undefined && props.height !== '') {
    style.height = typeof props.height === 'number' ? `${props.height}px` : props.height;
  }
  return style;
});

const doClose = (shouldCancel?: boolean): void => {
  if (shouldCancel) {
    return;
  }
  visible.value = false;
};

const handleRequestClose = (): void => {
  if (props.beforeClose) {
    props.beforeClose(doClose);
    return;
  }
  doClose();
};

const sameTargetEvents = useSameTarget(() => {
  if (props.closeOnClickModal) {
    handleRequestClose();
  }
});

const handleAfterEnter = (): void => {
  emits('opened');
};

const handleBeforeLeave = (): void => {
  emits('close');
};

const handleAfterLeave = (): void => {
  if (props.destroyOnClose) {
    isRendered.value = false;
  }
  emits('closed');
};

watch(
  visible,
  (isVisible) => {
    if (isVisible) {
      isRendered.value = true;
      overlayZIndex.value = nextZIndex();
      emits('open');
    }
  },
  { immediate: true }
);

useScrollLock(() => visible.value && props.lockScroll);
useEscapeStack(() => visible.value && props.closeOnPressEscape, handleRequestClose);

defineExpose({
  close: handleRequestClose,
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
