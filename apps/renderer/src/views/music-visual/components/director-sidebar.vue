<script setup lang="ts">
import { MUSIC_INSPIRATION_NOTE_ID } from '@prismreel/shared';
import type BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import DirectorActionTrace from '@/components/business/director-action-trace/index.vue';
import DirectorMessageMarkdown from '@/components/business/director-message-markdown/index.vue';
import DirectorProgressSteps from '@/components/business/director-progress-steps/index.vue';
import { MUSIC_PREVIEW_ACCEPT } from '../data/preview';
import PromptComposer from '@/components/business/prompt-composer/index.vue';
import DirectorReasoning from './director-reasoning.vue';
import type { WorkspaceSession } from '@/layouts/types';
import type {
  ComposerSubmitPayload,
  DirectorProgressRow,
  EditorControlSection,
  EditorDirectorMessage,
  MusicAudioFxPreset,
  MusicCoverAnchor,
  MusicCoverCandidate,
  MusicCoverStyle,
  MusicLyricLine,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicStageParams,
  MusicStoryboardSection,
  SegmentedOption,
} from '@/types';

import ControlsPanel from './controls-panel.vue';

interface Props {
  /**
   * 当前打开的工程或灵感会话
   */
  session: WorkspaceSession;

  /**
   * 当前左侧面板激活 Tab（AI 导演 / 精调）
   */
  activeTab: 'director' | 'controls';

  /**
   * 当前精调面板四分类子页
   */
  activeControlSection: EditorControlSection;

  /**
   * 绑定音频显示标题
   */
  audioTitle: string;

  /**
   * 绑定音频规格副标
   */
  audioSubtitle: string;

  /**
   * 导演历史对话列表
   */
  messages: readonly EditorDirectorMessage[];

  /**
   * 当前生效的版本消息 ID
   */
  activeVersionId: string | null;

  /**
   * 是否处于 AI 导演编排生成中
   */
  isGenerating: boolean;

  /**
   * 当前回合顶部状态标题
   */
  generatingTitle: string;

  /**
   * 当前回合的分步进度列表
   */
  progressSteps: readonly DirectorProgressRow[];

  /**
   * 当前回合任务结束后正在流式输出的正文
   */
  streamingContent: string;
  reasoning: string;
  reasoningStartedAt: number;

  /**
   * 舞台实时参数快照
   */
  stageParams: MusicStageParams;

  /**
   * 智能封面候选图列表与寻图状态
   */
  coverCandidates: readonly MusicCoverCandidate[];
  isResolvingCover: boolean;
  coverStatusMessage: string;

  /**
   * 整曲情绪分镜状态
   */
  storyboardEnabled: boolean;
  storyboardSections: readonly MusicStoryboardSection[];
  activeStoryboardSectionId: string | null;

  /**
   * 音频裁剪范围与同步歌词列表
   */
  trimStartSec: number;
  trimEndSec: number;
  lyrics: readonly MusicLyricLine[];
}

interface Emits {
  'update:activeTab': [tab: 'director' | 'controls'];
  'update:activeControlSection': [section: EditorControlSection];
  'update:stageParams': [next: MusicStageParams];
  'update:lyrics': [next: MusicLyricLine[]];
  collapse: [];
  'pick-audio': [];
  submit: [payload: ComposerSubmitPayload];
  stop: [];
  regenerate: [];
  'restore-version': [msg: EditorDirectorMessage];
  'clear-history': [];
  'reset-palette': [];
  'reset-all-params': [];
  'select-post-fx-preset': [preset: MusicPostFxPreset];
  'update-post-fx': [patch: Partial<MusicPostFxConfig>];
  'toggle-storyboard': [enabled: boolean];
  'seek-section': [section: MusicStoryboardSection];
  'cycle-transition': [sectionId: string];
  'enable-smart-cover': [];
  'disable-cover': [];
  'recompute-cover-placement': [];
  'select-cover-style': [style: MusicCoverStyle];
  'select-cover-anchor': [anchor: MusicCoverAnchor];
  'update-cover-scale': [scale: number];
  'select-cover-candidate': [candidate: MusicCoverCandidate];
  'search-cover': [query: string];
  'upload-custom-cover': [file: File];
  'upload-background': [file: File];
  'apply-cover-palette': [];
  'select-fx-preset': [preset: MusicAudioFxPreset];
  'update-fx-intensity': [intensity: number];
  'update-playback-rate': [rate: number];
  'auto-match-lyrics': [];
}

const props = defineProps<Props>();
const turnCount = computed(() => props.messages.filter((message) => message.role === 'user').length);
const emit = defineEmits<Emits>();

const streamScrollRef = useTemplateRef<InstanceType<typeof BaseScrollbar>>('streamScrollRef');
const composer = useTemplateRef<InstanceType<typeof PromptComposer>>('composer');
const canRegenerate = computed(
  () => !!props.session.prompt.trim() || props.messages.some((row) => row.role === 'user')
);
const retry = async () => {
  if (canRegenerate.value && (await composer.value?.ensureLocalModelReady())) emit('regenerate');
};
const promptDraft = ref('');

const tabOptions: readonly SegmentedOption<'director' | 'controls'>[] = [
  { value: 'director', label: 'AI 导演', icon: 'Sparkles' },
  { value: 'controls', label: '精调', icon: 'SlidersHorizontal' },
];

const starterChips: readonly { label: string; prompt: string }[] = [
  {
    label: '开启智能封面并切黑胶封套',
    prompt: '帮我开启智能封面并切换为旋转黑胶封套，避开居中歌词区',
  },
  {
    label: '切 9:16 竖屏配杂志歌词',
    prompt: '切换为 9:16 竖屏构图，开启抖音安全区参考并改用杂志爆发歌词排版',
  },
  {
    label: '开启 8D 环绕与 5 段情绪分镜',
    prompt: '开启 8D 环绕声场，并按歌曲起伏编排整曲 5 段情绪分镜',
  },
];

const buildSwatchStyle = (params: MusicStageParams): Record<string, string> => ({
  backgroundImage: `linear-gradient(135deg, ${params.palette.bg} 0%, ${params.palette.c1} 52%, ${params.palette.c2} 100%)`,
});

const scrollToBottom = (): void => {
  void nextTick(() => {
    const wrap = streamScrollRef.value?.wrapRef;
    if (wrap) {
      wrap.scrollTop = wrap.scrollHeight;
    }
  });
};

const handleQuickPrompt = async (prompt: string) => {
  if (!(await composer.value?.ensureLocalModelReady())) return;
  if (props.isGenerating) return;
  emit('submit', {
    prompt,
    modelId: null,
    attachments: [],
  });
};

const handleComposerSubmit = (payload: ComposerSubmitPayload): void => {
  emit('submit', payload);
};

watch(
  () => [props.messages.length, props.isGenerating, props.progressSteps, props.streamingContent.length],
  () => {
    if (props.activeTab === 'director') {
      scrollToBottom();
    }
  },
  { deep: true }
);
</script>

<template>
  <aside class="director-sidebar" aria-label="AI 导演与精调工作区">
    <!-- 顶部双段切换 + 固定单收起钮（Tab 宽度永远恒定不抖动） -->
    <header class="director-sidebar__header">
      <base-segmented
        :model-value="props.activeTab"
        :options="tabOptions"
        label="面板模式切换"
        size="md"
        class="director-sidebar__tabs"
        @update:model-value="emit('update:activeTab', $event)"
      />

      <div class="director-sidebar__actions">
        <base-tooltip text="收起左侧面板" placement="bottom">
          <base-button variant="icon" size="xs" aria-label="收起左侧面板" @click="emit('collapse')">
            <base-icon icon="PanelLeftClose" :size="15" aria-hidden="true" />
          </base-button>
        </base-tooltip>
      </div>
    </header>

    <!-- Tab 1：AI 导演 -->
    <template v-if="props.activeTab === 'director'">
      <div class="director-sidebar__audio-strip">
        <div class="director-sidebar__audio-card">
          <span class="director-sidebar__audio-icon" aria-hidden="true">
            <base-icon icon="Music" :size="14" />
          </span>
          <div class="director-sidebar__audio-meta">
            <span class="director-sidebar__audio-title" :title="props.audioTitle">{{ props.audioTitle }}</span>
            <span class="director-sidebar__audio-sub u-tabular">{{ props.audioSubtitle }}</span>
          </div>
          <base-button variant="secondary" size="xs" @click="emit('pick-audio')">更换音频</base-button>
        </div>

        <div class="director-sidebar__session-bar">
          <span class="director-sidebar__session-label u-tabular">
            {{ turnCount > 0 ? `导演对话 · ${turnCount} 轮` : '导演对话' }}
          </span>
          <div class="director-sidebar__session-actions">
            <button
              type="button"
              class="director-sidebar__session-btn"
              :disabled="props.isGenerating"
              v-if="canRegenerate"
              @click="retry"
            >
              <base-icon icon="RotateCcw" :size="12" aria-hidden="true" />
              <span>重新生成</span>
            </button>
            <button
              v-if="props.messages.length > 0"
              type="button"
              class="director-sidebar__session-btn director-sidebar__session-btn--danger"
              :disabled="props.isGenerating"
              @click="emit('clear-history')"
            >
              <base-icon icon="Trash2" :size="12" aria-hidden="true" />
              <span>清空</span>
            </button>
          </div>
        </div>
      </div>

      <base-scrollbar ref="streamScrollRef" class="director-sidebar__scroll">
        <div class="director-sidebar__stream">
          <div v-if="props.messages.length === 0 && !props.isGenerating" class="director-sidebar__empty-guide">
            <p class="director-sidebar__guide-title">向 AI 导演下达创作或精修指令</p>
            <div class="director-sidebar__chips">
              <div
                v-for="chip in starterChips"
                :key="chip.label"
                role="button"
                tabindex="0"
                class="director-sidebar__chip"
                @click="handleQuickPrompt(chip.prompt)"
                @keydown.enter.prevent="handleQuickPrompt(chip.prompt)"
              >
                <span>{{ chip.label }}</span>
                <base-icon icon="ArrowUp" :size="12" class="director-sidebar__chip-icon" aria-hidden="true" />
              </div>
            </div>
          </div>

          <article
            v-for="msg in props.messages"
            :key="msg.id"
            class="director-sidebar__row"
            :class="`director-sidebar__row--${msg.role}`"
          >
            <div v-if="msg.role === 'user'" class="director-sidebar__user-bubble">
              {{ msg.content }}
            </div>

            <div v-else class="director-sidebar__ai-turn">
              <director-reasoning v-if="msg.reasoning" :content="msg.reasoning" :duration-ms="msg.durationMs" />
              <director-action-trace v-if="msg.actionTrace?.length" :items="msg.actionTrace" />

              <strong v-if="msg.id === MUSIC_INSPIRATION_NOTE_ID">灵感模板说明</strong>
              <director-message-markdown :content="msg.content" />

              <div
                v-if="msg.snapshot"
                class="director-sidebar__version-card"
                :class="{ 'director-sidebar__version-card--active': props.activeVersionId === msg.id }"
              >
                <div class="director-sidebar__version-info">
                  <span class="director-sidebar__swatch" :style="buildSwatchStyle(msg.snapshot)" aria-hidden="true" />
                  <div class="director-sidebar__version-meta">
                    <span class="director-sidebar__version-name">
                      {{ msg.versionLabel ? `${msg.versionLabel} · ` : '' }}{{ msg.versionTitle || '舞台参数版本' }}
                    </span>
                    <span class="director-sidebar__version-sub u-tabular">
                      {{ msg.snapshot.aspectRatio }} · 律动 {{ msg.snapshot.intensity.toFixed(1) }}x
                      <template v-if="msg.modelName"> · {{ msg.modelName }}</template>
                    </span>
                  </div>
                </div>

                <base-button
                  :variant="props.activeVersionId === msg.id ? 'ghost' : 'secondary'"
                  size="xs"
                  :disabled="props.activeVersionId === msg.id || props.isGenerating"
                  @click="emit('restore-version', msg)"
                >
                  {{ props.activeVersionId === msg.id ? '当前版本' : '恢复版本' }}
                </base-button>
              </div>
            </div>
          </article>

          <div v-if="props.isGenerating" class="director-sidebar__row director-sidebar__row--director">
            <div class="director-sidebar__ai-turn">
              <director-reasoning
                v-if="props.reasoning"
                :content="props.reasoning"
                :started-at="props.reasoningStartedAt"
                streaming
              />
              <director-progress-steps
                :title="props.generatingTitle"
                :active="!props.streamingContent"
                :steps="props.progressSteps"
              />
              <director-message-markdown v-if="props.streamingContent" :content="props.streamingContent" streaming />
            </div>
          </div>
        </div>
      </base-scrollbar>

      <div class="director-sidebar__composer">
        <prompt-composer
          ref="composer"
          v-model="promptDraft"
          allow-attachment-only
          :accept="MUSIC_PREVIEW_ACCEPT"
          compact
          clear-on-submit
          :min-rows="2"
          :max-textarea-height="112"
          :is-generating="props.isGenerating"
          :resume-scope-key="props.session.id"
          placeholder="告诉 AI 导演你想调整的画面、封面、声场或歌词…"
          file-picker-label="选择文件"
          submit-label=""
          @submit="handleComposerSubmit"
          @stop="emit('stop')"
        />
      </div>
    </template>

    <!-- Tab 2：唯一手动精调中枢（吸顶四分类：画面 / 封面 / 声场 / 歌词） -->
    <controls-panel
      v-show="props.activeTab !== 'director'"
      :active-section="props.activeControlSection"
      :params="props.stageParams"
      :cover-candidates="props.coverCandidates"
      :is-resolving-cover="props.isResolvingCover"
      :cover-status-message="props.coverStatusMessage"
      :storyboard-enabled="props.storyboardEnabled"
      :storyboard-sections="props.storyboardSections"
      :active-storyboard-section-id="props.activeStoryboardSectionId"
      :trim-start-sec="props.trimStartSec"
      :trim-end-sec="props.trimEndSec"
      :lyrics="props.lyrics"
      @update:active-section="emit('update:activeControlSection', $event)"
      @update:params="emit('update:stageParams', $event)"
      @update:lyrics="emit('update:lyrics', $event)"
      @select-post-fx-preset="emit('select-post-fx-preset', $event)"
      @update-post-fx="emit('update-post-fx', $event)"
      @toggle-storyboard="emit('toggle-storyboard', $event)"
      @seek-section="emit('seek-section', $event)"
      @cycle-transition="emit('cycle-transition', $event)"
      @reset-palette="emit('reset-palette')"
      @reset-all="emit('reset-all-params')"
      @enable-smart-cover="emit('enable-smart-cover')"
      @disable-cover="emit('disable-cover')"
      @recompute-cover-placement="emit('recompute-cover-placement')"
      @select-cover-style="emit('select-cover-style', $event)"
      @select-cover-anchor="emit('select-cover-anchor', $event)"
      @update-cover-scale="emit('update-cover-scale', $event)"
      @select-cover-candidate="emit('select-cover-candidate', $event)"
      @search-cover="emit('search-cover', $event)"
      @upload-background="emit('upload-background', $event)"
      @upload-custom-cover="emit('upload-custom-cover', $event)"
      @apply-cover-palette="emit('apply-cover-palette')"
      @select-fx-preset="emit('select-fx-preset', $event)"
      @update-fx-intensity="emit('update-fx-intensity', $event)"
      @update-playback-rate="emit('update-playback-rate', $event)"
      @auto-match-lyrics="emit('auto-match-lyrics')"
    />
  </aside>
</template>

<style lang="scss" src="./director-sidebar.scss" scoped></style>
