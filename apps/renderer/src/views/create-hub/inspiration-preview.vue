<template>
  <base-dialog
    v-model="visible"
    :title="demo.title"
    :width="880"
    :body-padding="false"
    :show-close="!creating"
    :close-on-click-modal="!creating"
    :close-on-press-escape="!creating"
    class="inspiration-preview"
    @closed="handleClosed"
  >
    <template #header="{ titleId }">
      <div class="inspiration-preview__heading">
        <h3 :id="titleId">{{ demo.title }}</h3>
        <span class="u-tabular">{{ index + 1 }} / {{ props.items.length }}</span>
      </div>
    </template>
    <div class="inspiration-preview__stage">
      <button
        type="button"
        class="inspiration-preview__step"
        aria-label="上一个灵感"
        :disabled="creating"
        @click="handleStep(-1)"
      >
        <base-icon icon="ChevronLeft" :size="20" />
      </button>
      <div class="inspiration-preview__well">
        <div class="inspiration-preview__frame" :style="{ '--ratio': dimensions.width / dimensions.height }">
          <canvas v-show="ready && !failed" ref="canvas" aria-label="舞台实时预览" />
          <img v-if="failed" :src="demo.cover" :alt="demo.title" />
          <stage-placeholder v-else-if="!ready" loading-label="正在加载舞台…" error="" />
        </div>
      </div>
      <button
        ref="nextButton"
        type="button"
        class="inspiration-preview__step"
        aria-label="下一个灵感"
        :disabled="creating"
        @click="handleStep(1)"
      >
        <base-icon icon="ChevronRight" :size="20" />
      </button>
    </div>
    <template #footer>
      <div class="inspiration-preview__footer">
        <base-segmented v-model="ratio" size="sm" :disabled="creating" label="预览画幅" :options="ratios" />
        <span class="inspiration-preview__meta u-tabular">{{
          failed ? '实时预览不可用，当前为封面' : dimensions.width + ' × ' + dimensions.height
        }}</span>
        <base-button class="inspiration-preview__create" variant="primary" :loading="creating" @click="handleCreate">
          去创作 <base-icon icon="ArrowRight" :size="15" />
        </base-button>
      </div>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import { createInspirationStage } from '@/data/music-inspirations';
import { playInspirationPreview } from '@/engine/inspiration-preview';
import { resolveExportDimensions } from '@/engine/render-dimensions';
import { WebGLShaderRenderer } from '@/engine/webgl/shader-renderer';
import { useMusicProjects } from '@/stores/modules/music-projects';

import StagePlaceholder from '../music-visual/components/stage-placeholder.vue';
import { toVisualScene } from '../music-visual/domain/scene-reducer';
import type { AspectRatio, InspirationDemoItem, SegmentedOption } from '@/types';

interface Props {
  /**
   * 按画廊顺序浏览的内置舞台。
   */
  items: readonly InspirationDemoItem[];
  /**
   * 本次点击的卡片位置。
   */
  initialIndex: number;
}

const props = defineProps<Props>();

interface Emits {
  /**
   * 关闭动画结束后通知外层释放内容
   */
  closed: [];
}

const emits = defineEmits<Emits>();
const projects = useMusicProjects();
const router = useRouter();
const visible = ref(true);
const index = ref(props.initialIndex);
const demo = computed(() => props.items[index.value]!);
const ratio = ref<AspectRatio>(demo.value.aspectRatio);
const dimensions = computed(() => resolveExportDimensions(ratio.value, '1080p'));
const ratios: readonly SegmentedOption<AspectRatio>[] = [
  { label: '16:9', value: '16:9' },
  { label: '9:16', value: '9:16' },
  { label: '1:1', value: '1:1' },
];
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const nextButton = useTemplateRef<HTMLButtonElement>('nextButton');
const opener = document.activeElement;
const creating = ref(false);
const ready = ref(false);
const failed = ref(false);
let renderer: WebGLShaderRenderer | undefined;

const handleStep = (delta: number) => {
  if (creating.value || !visible.value) return;
  index.value = (index.value + delta + props.items.length) % props.items.length;
};

const handleKey = (event: KeyboardEvent) => {
  if (!visible.value || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Tab') {
    const dialog = nextButton.value?.closest('[role="dialog"]');
    const controls = dialog?.querySelectorAll<HTMLElement>('button:enabled, [tabindex="0"]');
    if (!controls?.length) {
      event.preventDefault();
      return;
    }
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (document.activeElement === (event.shiftKey ? first : last) || !dialog?.contains(document.activeElement)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
    return;
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    handleStep(event.key === 'ArrowRight' ? 1 : -1);
  }
};

/**
 * 预览只生成内存快照。用户确认后锁住选择，确保同一次点击只写入一个工程。
 */
const handleCreate = async () => {
  if (creating.value || !visible.value) return;
  creating.value = true;
  const { id, title, directorNote } = demo.value;
  const aspectRatio = ratio.value;
  try {
    const projectId = await projects.create({
      title,
      aspectRatio,
      stage: { ...createInspirationStage(id, title), aspectRatio },
      inspirationNote: directorNote,
    });
    await router.push({ name: 'music-editor', params: { sessionId: projectId } });
  } catch (error) {
    projects.report(error);
  } finally {
    creating.value = false;
  }
};

const handleClosed = () => {
  if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
  emits('closed');
};

/**
 * 同一个弹框复用画布。切换后丢弃过期的异步准备结果，关闭时终止动画并释放上下文。
 */
watch(
  [canvas, demo, ratio, visible],
  async ([target, item, aspectRatio, open], _, onCleanup) => {
    if (!target || !open) return;
    ready.value = false;
    failed.value = false;
    let cancelled = false;
    let stop: (() => void) | undefined;
    onCleanup(() => {
      cancelled = true;
      stop?.();
    });
    try {
      const player = (renderer ??= new WebGLShaderRenderer(target));
      const scene = toVisualScene({ ...createInspirationStage(item.id, item.title), aspectRatio });
      await player.prepareScene(scene);
      if (cancelled) return;
      stop = playInspirationPreview(
        player,
        scene,
        () => {
          ready.value = true;
        },
        () => {
          failed.value = true;
        }
      );
    } catch {
      if (!cancelled) failed.value = true;
    }
  },
  { flush: 'post' }
);

onMounted(() => {
  nextButton.value?.focus({ preventScroll: true });
  window.addEventListener('keydown', handleKey);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKey);
  renderer?.dispose();
});
</script>

<style lang="scss" src="./inspiration-preview.scss" scoped></style>
