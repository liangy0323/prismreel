<template>
  <teleport to="body">
    <transition
      name="base-drawer-slide"
      @enter="handleEnter"
      @after-enter="handleAfterEnter"
      @before-leave="handleBeforeLeave"
      @after-leave="handleAfterLeave"
    >
      <div
        v-if="visible"
        class="base-drawer__overlay"
        :class="[`base-drawer__overlay--${props.direction}`, { 'base-drawer__overlay--modeless': !props.modal }]"
        :style="{ zIndex: `calc(var(--z-drawer) + ${overlayZIndex})` }"
        @click="sameTargetEvents.onClick"
        @mousedown="sameTargetEvents.onMousedown"
        @mouseup="sameTargetEvents.onMouseup"
      >
        <aside
          v-bind="$attrs"
          class="base-drawer"
          :class="`base-drawer--${props.direction}`"
          role="dialog"
          :aria-modal="props.modal ? 'true' : 'false'"
          :aria-labelledby="hasHeader ? titleId : undefined"
          :aria-label="!hasHeader && props.title ? props.title : undefined"
          :style="drawerStyle"
          @click.stop
        >
          <header v-if="hasHeader" class="base-drawer__header">
            <div class="base-drawer__header-main">
              <slot name="header" :title-id="titleId" :close="handleRequestClose">
                <h3 :id="titleId" class="base-drawer__title">{{ props.title }}</h3>
              </slot>
            </div>
            <base-button
              v-if="props.showClose"
              variant="icon"
              size="sm"
              class="base-drawer__close"
              aria-label="关闭抽屉"
              @click="handleRequestClose"
            >
              <base-icon icon="X" :size="15" aria-hidden="true" />
            </base-button>
          </header>

          <base-button
            v-else-if="props.showClose"
            variant="icon"
            size="sm"
            class="base-drawer__close base-drawer__close--floating"
            aria-label="关闭抽屉"
            @click="handleRequestClose"
          >
            <base-icon icon="X" :size="15" aria-hidden="true" />
          </base-button>

          <div v-if="isRendered" class="base-drawer__body" :class="{ 'base-drawer__body--flush': !props.bodyPadding }">
            <base-scrollbar v-if="props.bodyPadding" ref="scrollbarRef">
              <div class="base-drawer__content">
                <slot :close="handleRequestClose" />
              </div>
            </base-scrollbar>
            <slot v-else :close="handleRequestClose" />
          </div>

          <footer v-if="$slots.footer" class="base-drawer__footer">
            <slot name="footer" :close="handleRequestClose" />
          </footer>
        </aside>
      </div>
    </transition>
  </teleport>
</template>

<script setup lang="ts">
import type { CSSProperties } from 'vue';

import type BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import { useEscapeStack, useSameTarget, useScrollLock, useZIndex } from '@/composables';
import type { BaseDrawerDirection } from '@/types';

defineOptions({ inheritAttrs: false });

const visible = defineModel<boolean>({ default: false });

interface Props {
  /**
   * 抽屉标题
   */
  title?: string;

  /**
   * 滑出方向（rtl 右侧 / ltr 左侧 / ttb 顶部 / btt 底部）
   */
  direction?: BaseDrawerDirection;

  /**
   * 抽屉尺寸（宽度或高度）
   */
  size?: string | number;

  /**
   * 顶部避让偏移量
   */
  offsetTop?: string | number;

  /**
   * 是否显示遮罩（false 时支持非模态边调参边预览）
   */
  modal?: boolean;

  /**
   * 是否展示顶部标题栏
   */
  showHeader?: boolean;

  /**
   * 是否展示关闭按钮
   */
  showClose?: boolean;

  /**
   * 是否保留默认内容区内边距与滚动条
   */
  bodyPadding?: boolean;

  /**
   * 点击遮罩是否关闭
   */
  closeOnClickModal?: boolean;

  /**
   * 按 Escape 是否关闭
   */
  closeOnPressEscape?: boolean;

  /**
   * 关闭后是否销毁内部节点
   */
  destroyOnClose?: boolean;

  /**
   * 模态下是否锁定滚动
   */
  lockScroll?: boolean;

  /**
   * 关闭前拦截钩子
   */
  beforeClose?: (done: (shouldCancel?: boolean) => void) => void;
}

const props = withDefaults(defineProps<Props>(), {
  title: '',
  direction: 'rtl',
  size: 420,
  offsetTop: 0,
  modal: true,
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

const titleId = `base-drawer-title-${useId()}`;
const scrollbarRef = useTemplateRef<InstanceType<typeof BaseScrollbar>>('scrollbarRef');
const overlayZIndex = ref(0);
const isRendered = ref(false);
let savedScrollTop = 0;

const hasHeader = computed<boolean>(() => {
  return props.showHeader && Boolean(props.title || slots.header || props.showClose);
});

const isHorizontal = computed<boolean>(() => props.direction === 'rtl' || props.direction === 'ltr');

const drawerStyle = computed<CSSProperties>(() => {
  const formattedSize = typeof props.size === 'number' ? `${props.size}px` : props.size;
  const formattedOffsetTop =
    typeof props.offsetTop === 'number' ? (props.offsetTop > 0 ? `${props.offsetTop}px` : '0px') : props.offsetTop;

  if (isHorizontal.value) {
    return {
      width: formattedSize,
      marginTop: formattedOffsetTop,
      height: formattedOffsetTop !== '0px' ? `calc(100% - ${formattedOffsetTop})` : '100%',
    };
  }
  return {
    height: formattedSize,
    width: '100%',
  };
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
  if (props.modal && props.closeOnClickModal) {
    handleRequestClose();
  }
});

const handleEnter = (): void => {
  if (props.destroyOnClose || savedScrollTop <= 0) {
    return;
  }
  void nextTick(() => {
    const wrap = scrollbarRef.value?.wrapRef;
    if (wrap) {
      wrap.scrollTop = savedScrollTop;
    }
  });
};

const handleAfterEnter = (): void => {
  emits('opened');
};

const handleBeforeLeave = (): void => {
  savedScrollTop = scrollbarRef.value?.wrapRef?.scrollTop ?? 0;
  emits('close');
};

const handleAfterLeave = (): void => {
  if (props.destroyOnClose) {
    isRendered.value = false;
    savedScrollTop = 0;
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

useScrollLock(() => visible.value && props.modal && props.lockScroll);
useEscapeStack(() => visible.value && props.closeOnPressEscape, handleRequestClose);

defineExpose({
  close: handleRequestClose,
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
