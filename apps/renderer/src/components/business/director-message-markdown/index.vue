<script setup lang="ts">
import morphdom from 'morphdom';

import { toast } from '@/composables/use-toast';

import { alignSurrogateBoundary, directorMarkdown, preprocessMarkdown } from './markdown';

interface Props {
  /**
   * 导演回复 Markdown 正文
   */
  content: string;

  /**
   * 是否启用流式逐帧打字呈现
   */
  streaming?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  streaming: false,
});

const containerRef = useTemplateRef<HTMLElement>('containerRef');
const copyResetTimers = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>();

const STREAM_RENDER_INTERVAL = 28;
let displayedLength = 0;
let frame = 0;
let lastRenderTime = 0;
let lastRenderedText = '';
let lastRenderedFinal = false;

const render = (text: string, final: boolean): void => {
  const container = containerRef.value;
  if (!container || (text === lastRenderedText && final === lastRenderedFinal)) return;

  const wrapper = document.createElement('div');
  wrapper.innerHTML = directorMarkdown.render(preprocessMarkdown(text, !final));
  morphdom(container, wrapper, {
    childrenOnly: true,
    onBeforeElUpdated(from, to) {
      if (from.matches('.director-markdown__copy.copied')) {
        to.classList.add('copied');
        to.textContent = '已复制';
      }
      return !from.isEqualNode(to);
    },
  });
  lastRenderedText = text;
  lastRenderedFinal = final;
};

const tick = (now: number): void => {
  frame = 0;
  if (now - lastRenderTime < STREAM_RENDER_INTERVAL) {
    frame = requestAnimationFrame(tick);
    return;
  }
  lastRenderTime = now;
  const remaining = props.content.length - displayedLength;
  const prefersReduced =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const step = Math.max(props.streaming ? 2 : 10, Math.ceil(remaining / (props.streaming ? 8 : 3)));
  displayedLength = prefersReduced
    ? props.content.length
    : alignSurrogateBoundary(props.content, Math.min(displayedLength + step, props.content.length));

  render(props.content.slice(0, displayedLength), !props.streaming && displayedLength === props.content.length);
  if (displayedLength < props.content.length) {
    frame = requestAnimationFrame(tick);
  }
};

const handleCopy = async (event: Event): Promise<void> => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLElement>('a[data-copy-url]');
  const button = event.target.closest<HTMLButtonElement>('button.director-markdown__copy');
  const text = link?.dataset.copyUrl ?? button?.closest('.director-markdown__code')?.querySelector('code')?.textContent;
  if (text === undefined || text === null) return;

  event.preventDefault();
  try {
    await navigator.clipboard.writeText(text);
    if (!containerRef.value) return;
    toast.success(link ? '链接已复制' : '代码已复制');
    if (!button) return;
    clearTimeout(copyResetTimers.get(button));
    button.textContent = '已复制';
    button.classList.add('copied');
    copyResetTimers.set(
      button,
      setTimeout(() => {
        button.textContent = '复制';
        button.classList.remove('copied');
        copyResetTimers.delete(button);
      }, 1600)
    );
  } catch {
    if (containerRef.value) toast.error('无法访问剪贴板，请选中文本后复制');
  }
};

const handleKeydown = (event: KeyboardEvent): void => {
  if (
    event.target instanceof Element &&
    event.target.closest('a[data-copy-url]') &&
    (event.key === 'Enter' || event.key === ' ')
  ) {
    void handleCopy(event);
  }
};

watch(
  () => [props.content, props.streaming] as const,
  ([content, streaming], [, wasStreaming]) => {
    const tailLength = content.length - displayedLength;
    const finishTail = wasStreaming && tailLength > 0 && tailLength <= 180 && content.startsWith(lastRenderedText);
    if (!streaming && !finishTail) {
      cancelAnimationFrame(frame);
      frame = 0;
      displayedLength = content.length;
      render(content, true);
      return;
    }
    if (!content.startsWith(lastRenderedText)) displayedLength = 0;
    if (!frame) frame = requestAnimationFrame(tick);
  },
  { flush: 'post' }
);

onMounted(() => {
  if (props.streaming) {
    frame = requestAnimationFrame(tick);
  } else {
    displayedLength = props.content.length;
    render(props.content, true);
  }
});

onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  for (const timer of copyResetTimers.values()) clearTimeout(timer);
  copyResetTimers.clear();
});
</script>

<template>
  <div ref="containerRef" class="director-markdown" @click="handleCopy" @keydown="handleKeydown" />
</template>

<style lang="scss" src="./index.scss"></style>
