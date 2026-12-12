<template>
  <header class="app-titlebar">
    <div class="app-titlebar__left">
      <button
        type="button"
        v-if="props.showBackAction"
        class="app-titlebar__back-btn"
        title="返回创作大厅"
        aria-label="返回创作大厅"
        @click="emits('back')"
      >
        <arrow-left :size="15" :stroke-width="1.9" />
      </button>

      <div class="app-titlebar__context">
        <div v-if="props.isProject" id="project-title-slot" class="app-titlebar__project" />
        <span v-else class="app-titlebar__label">{{ props.contextLabel }}</span>
        <span v-if="props.contextMeta" class="app-titlebar__meta u-tabular">{{ props.contextMeta }}</span>
      </div>
    </div>

    <div class="app-titlebar__right">
      <div v-if="windowApi" class="app-titlebar__controls" role="group" aria-label="窗口控制">
        <button
          type="button"
          class="app-titlebar__btn"
          :class="{ 'app-titlebar__btn--pinned': isAlwaysOnTop }"
          tabindex="-1"
          :title="isAlwaysOnTop ? '取消置顶' : '固定窗口（置顶）'"
          :aria-label="isAlwaysOnTop ? '取消置顶' : '固定窗口（置顶）'"
          :aria-pressed="isAlwaysOnTop"
          @mousedown.prevent
          @click="runWindowAction($event, 'toggleAlwaysOnTop')"
        >
          <pin-off v-if="isAlwaysOnTop" :size="15" :stroke-width="1.75" />
          <pin v-else :size="15" :stroke-width="1.75" />
        </button>

        <button
          type="button"
          class="app-titlebar__btn"
          tabindex="-1"
          title="最小化"
          aria-label="最小化"
          @mousedown.prevent
          @click="runWindowAction($event, 'minimize')"
        >
          <minus :size="15" :stroke-width="1.75" />
        </button>

        <button
          type="button"
          class="app-titlebar__btn"
          tabindex="-1"
          :title="isWindowMaximized ? '还原' : '最大化'"
          :aria-label="isWindowMaximized ? '还原' : '最大化'"
          @mousedown.prevent
          @click="runWindowAction($event, 'maximize')"
        >
          <copy v-if="isWindowMaximized" :size="13" :stroke-width="1.8" />
          <square v-else :size="13" :stroke-width="1.8" />
        </button>

        <button
          type="button"
          class="app-titlebar__btn app-titlebar__btn--close"
          tabindex="-1"
          title="关闭"
          aria-label="关闭"
          @mousedown.prevent
          @click="runWindowAction($event, 'close')"
        >
          <x :size="15" :stroke-width="1.75" />
        </button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { ArrowLeft, Copy, Minus, Pin, PinOff, Square, X } from '@lucide/vue';
import type { WindowState } from '@prismreel/shared';
import { toast } from '@/composables';
import { getElectronApi } from '@/utils';

interface Props {
  /**
   * 工程页由制作台提供可编辑标题和保存反馈
   */
  isProject: boolean;
  /**
   * 当前页面或工程名称
   */
  contextLabel: string;
  /**
   * 标题旁的工坊或画幅说明
   */
  contextMeta?: string;
  /**
   * 是否提供返回创作大厅的按钮
   */
  showBackAction?: boolean;
}

const props = defineProps<Props>();

interface Emits {
  /**
   * 返回上一层页面
   */
  back: [];
}

const emits = defineEmits<Emits>();
const windowApi = getElectronApi()?.window;
const isAlwaysOnTop = ref(false);
const isWindowMaximized = ref(false);
let unsubscribe: (() => void) | undefined;
let revision = 0;
let disposed = false;

const applyState = (state: WindowState): void => {
  isAlwaysOnTop.value = state.isAlwaysOnTop;
  isWindowMaximized.value = state.isMaximized;
};

onMounted(() => {
  if (!windowApi) return;
  unsubscribe = windowApi.onStateChanged((state) => {
    revision += 1;
    applyState(state);
  });
  void windowApi
    .getState()
    .then((state) => {
      if (!disposed && revision === 0) applyState(state);
    })
    .catch(() => {});
});
onBeforeUnmount(() => {
  disposed = true;
  unsubscribe?.();
});

const runWindowAction = (
  event: MouseEvent,
  operation: 'toggleAlwaysOnTop' | 'minimize' | 'maximize' | 'close'
): void => {
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.blur();
  void windowApi?.[operation]().catch(() => toast.warning('窗口操作未能完成。'));
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
