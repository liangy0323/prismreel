<template>
  <base-dialog
    v-model="visible"
    :title="demo.title"
    :width="928"
    align-center
    :body-padding="false"
    :show-close="!creating"
    :close-on-click-modal="!creating"
    :close-on-press-escape="!creating && !settings.isOpen"
    :inert="settings.isOpen"
    class="inspiration-preview"
    @closed="handleClosed"
  >
    <template #header="{ titleId }">
      <div class="inspiration-preview__heading">
        <h3 :id="titleId">{{ demo.title }}</h3>
        <span class="u-tabular">{{ index + 1 }} / {{ props.items.length }}</span>
        <span class="inspiration-preview__kind">
          {{ isArtwork ? 'AI 导演灵感' : '动态舞台' }}
        </span>
      </div>
    </template>
    <div class="inspiration-preview__content" :class="{ 'inspiration-preview__content--art': isArtwork }">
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
            <img
              v-if="isArtwork || failed"
              :src="replacement?.url ?? demo.cover"
              :alt="replacement?.file.name ?? demo.title"
              :style="{
                objectPosition: replacement ? 'center' : getArtworkPosition(demo, dimensions.width / dimensions.height),
              }"
            />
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
      <div v-if="isArtwork" class="inspiration-preview__director">
        <div class="inspiration-preview__toolbar">
          <label for="inspiration-instruction"><sparkles :size="16" />导演示范提示词</label>
          <base-button
            v-if="instruction !== (demo.prompt ?? '')"
            variant="ghost"
            size="sm"
            :disabled="creating"
            @click="instruction = demo.prompt ?? ''"
            >恢复示范</base-button
          >
          <span class="inspiration-preview__spacer"></span>
          <base-button v-if="replacement" variant="ghost" size="sm" :disabled="creating" @click="restorePicture"
            >恢复原画</base-button
          >
          <input ref="picker" type="file" hidden accept="image/png,image/jpeg,image/webp" @change="pickPicture" />
          <base-button size="sm" variant="secondary" :disabled="creating" :loading="decoding" @click="picker?.click()">
            <image-plus :size="15" />替换为我的图片
          </base-button>
        </div>
        <textarea
          id="inspiration-instruction"
          v-model="instruction"
          rows="3"
          :disabled="creating"
          placeholder="告诉导演，你希望镜头、光影和歌词如何变化…"
        />
        <div class="inspiration-preview__note">
          可自由修改提示词或替换为本地图片，点击后将由 AI 导演现场组合运镜、叠光与歌词。
        </div>
      </div>
    </div>
    <template #footer>
      <div class="inspiration-preview__footer">
        <base-segmented v-model="ratio" size="sm" :disabled="creating" label="预览画幅" :options="ratios" />
        <span class="inspiration-preview__meta u-tabular">{{
          failed && !isArtwork ? '实时预览不可用' : dimensions.width + ' × ' + dimensions.height
        }}</span>
        <base-button
          class="inspiration-preview__create"
          variant="primary"
          :loading="creating"
          :disabled="decoding || (isArtwork ? !instruction.trim() : failed || !ready)"
          @click="handleCreate"
        >
          {{ isArtwork ? '交给 AI 导演创作' : '开始创作' }} <base-icon icon="ArrowRight" :size="15" />
        </base-button>
      </div>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import { ImagePlus, Sparkles } from '@lucide/vue';

import { toast } from '@/composables';
import { createInspirationStage, getArtworkPosition } from '@/data/music-inspirations';
import { playInspirationPreview } from '@/engine/inspiration-preview';
import { resolveExportDimensions } from '@/engine/render-dimensions';
import { WebGLShaderRenderer } from '@/engine/webgl/shader-renderer';
import { useModelStore, useSettingsStore } from '@/stores';
import { useMusicProjects } from '@/stores/modules/music-projects';
import { loadBundledImageAsFile } from '@/utils';
import type { AspectRatio, ComposerAttachment, InspirationDemoItem, SegmentedOption } from '@/types';

import StagePlaceholder from '../music-visual/components/stage-placeholder.vue';
import { toVisualScene } from '../music-visual/domain/scene-reducer';

interface Props {
  /**
   * 按画廊顺序浏览的灵感条目（内置动态舞台与电影原画）
   */
  items: readonly InspirationDemoItem[];

  /**
   * 本次点击的卡片位置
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
const model = useModelStore();
const settings = useSettingsStore();
const isArtwork = computed(() => demo.value.kind === 'artwork');
const picker = useTemplateRef<HTMLInputElement>('picker');
const instructions = reactive<Record<string, string>>({});
const instruction = computed({
  get: () => instructions[demo.value.id] ?? demo.value.prompt ?? '',
  set: (text: string) => {
    instructions[demo.value.id] = text;
  },
});
const pictures = shallowReactive(new Map<string, { file: File; url: string }>());
const replacement = computed(() => pictures.get(demo.value.id));
const decoding = ref(false);
let pictureRequest = 0;

// 翻页时跟随原图画幅，用户手动选择后沿用其选择。
const chosenRatio = ref<AspectRatio>();
const ratio = computed({
  get: () => chosenRatio.value ?? demo.value.aspectRatio,
  set: (value: AspectRatio) => {
    chosenRatio.value = value;
  },
});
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
  pictureRequest++;
  decoding.value = false;
  index.value = (index.value + delta + props.items.length) % props.items.length;
};

const handleKey = (event: KeyboardEvent) => {
  if (settings.isOpen || !visible.value || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey)
    return;
  if (event.key === 'Tab') {
    const dialog = nextButton.value?.closest('[role="dialog"]');
    const controls = dialog?.querySelectorAll<HTMLElement>('button:enabled, textarea:enabled, [tabindex="0"]');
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
  if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    handleStep(event.key === 'ArrowRight' ? 1 : -1);
  }
};

const restorePicture = () => {
  pictureRequest++;
  decoding.value = false;
  if (replacement.value) URL.revokeObjectURL(replacement.value.url);
  pictures.delete(demo.value.id);
};

const pickPicture = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || creating.value) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 50 * 1024 * 1024) {
    toast.warning('请选择 50 MiB 以内的 PNG、JPEG 或 WebP 图片。');
    return;
  }
  const request = ++pictureRequest;
  decoding.value = true;
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    if (request !== pictureRequest || !visible.value) return;
    if (replacement.value) URL.revokeObjectURL(replacement.value.url);
    pictures.set(demo.value.id, { file, url });
  } catch {
    if (request === pictureRequest) toast.warning('无法读取这张图片，请换一张试试。');
  } finally {
    if (replacement.value?.url !== url) URL.revokeObjectURL(url);
    if (request === pictureRequest) decoding.value = false;
  }
};

/**
 * 原画或本地替换图统一转换为标准 File，经制作台导入工程受控资产目录，供真实 AI 导演使用。
 */
const resolveBackgroundAttachment = async (
  current: InspirationDemoItem,
  customFile?: File
): Promise<ComposerAttachment> => {
  const file = customFile ?? (await loadBundledImageAsFile(current.cover, `${current.title}.webp`));
  return {
    id: crypto.randomUUID(),
    kind: 'image',
    imageRole: 'background',
    name: file.name,
    file,
    localPath: null,
    size: file.size,
    mimeType: file.type || 'image/webp',
  };
};

const handleCreate = async () => {
  if (creating.value || !visible.value || decoding.value || (isArtwork.value && !instruction.value.trim())) return;
  creating.value = true;
  try {
    if (!(await model.ensureCreativeModel()) || !visible.value) return;
    const current = demo.value;
    const aspectRatio = ratio.value;
    const modelId = model.activeModel?.id;
    let projectId: string;
    if (current.kind === 'artwork') {
      const attachment = await resolveBackgroundAttachment(current, replacement.value?.file);
      if (!visible.value) return;
      projectId = await projects.create(
        { title: current.title, aspectRatio, modelId, prompt: instruction.value.trim() },
        [attachment]
      );
    } else {
      projectId = await projects.create({
        title: current.title,
        aspectRatio,
        modelId,
        stage: { ...createInspirationStage(current.id, current.title), aspectRatio },
        inspirationNote: current.directorNote,
      });
    }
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
  [canvas, demo, ratio, visible, isArtwork],
  async ([target, item, aspectRatio, open], _, onCleanup) => {
    ready.value = false;
    failed.value = false;
    if (!target || !open || isArtwork.value) {
      renderer?.clearScene();
      return;
    }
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
  pictureRequest++;
  for (const { url } of pictures.values()) URL.revokeObjectURL(url);
  pictures.clear();
  renderer?.dispose();
});
</script>

<style lang="scss" src="./inspiration-preview.scss" scoped></style>
