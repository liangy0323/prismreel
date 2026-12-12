<template>
  <section class="music-studio" aria-label="音乐视效 AI 导演起手页">
    <div class="music-studio__center">
      <div class="music-studio__intro">
        <div class="music-studio__status-pill">
          <span class="music-studio__status-dot" aria-hidden="true" />
          <span>音乐视效工坊 · 创作预览</span>
        </div>

        <h1 class="music-studio__headline">拖入一首歌，让导演为你构筑视效舞台</h1>
      </div>

      <!-- 纯净通用 AI 导演主指令台：仅模型选择、选文件与发送 -->
      <prompt-composer
        image-roles
        v-model="promptText"
        :accept="MUSIC_PREVIEW_ACCEPT"
        file-picker-label="选择文件"
        submit-label="发送"
        resume-scope-key="music-studio-start"
        @submit="handleComposerSubmit"
      />

      <!-- 轻量快捷创作意图 -->
      <div class="music-studio__suggestions" aria-label="快捷创作提示">
        <button
          type="button"
          v-for="prompt in MUSIC_STUDIO_QUICK_PROMPTS"
          :key="prompt"
          class="music-studio__chip"
          @click="handleFillPrompt(prompt)"
        >
          <base-icon icon="Sparkles" :size="14" class="music-studio__chip-icon" aria-hidden="true" />
          <span>{{ prompt }}</span>
        </button>
      </div>
    </div>

    <footer class="music-studio__foot">
      <span class="music-studio__foot-item">
        <base-icon icon="Cpu" :size="14" aria-hidden="true" />
        <span>本地舞台预览</span>
      </span>
      <span class="music-studio__foot-dot" aria-hidden="true">·</span>
      <span class="music-studio__foot-item">BYOK 加密直连</span>
      <span class="music-studio__foot-dot" aria-hidden="true">·</span>
      <span class="music-studio__foot-item">MP4 导出设置</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import PromptComposer from '@/components/business/prompt-composer/index.vue';
import { MUSIC_STUDIO_QUICK_PROMPTS } from '@/data/showcase';

import { MUSIC_PREVIEW_ACCEPT, resolvePromptAspectRatio } from '../music-visual/data/preview';
import type { AspectRatio, ComposerSubmitPayload } from '@/types';

interface Emits {
  /**
   * 提交提示词与目标画幅
   */
  'submit-prompt': [payload: ComposerSubmitPayload & { aspectRatio: AspectRatio }];
}

const emits = defineEmits<Emits>();

const promptText = ref('');

const handleFillPrompt = (text: string): void => {
  promptText.value = text;
};

const handleComposerSubmit = (payload: ComposerSubmitPayload): void => {
  const summary =
    payload.prompt ||
    (payload.attachments.length > 0 ? `基于素材 ${payload.attachments[0]?.name ?? ''} 创作音乐视效` : '');
  if (!summary) return;
  emits('submit-prompt', {
    ...payload,
    prompt: summary,
    aspectRatio: resolvePromptAspectRatio(payload.prompt) ?? '16:9',
  });
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
