<template>
  <aside class="director-sidebar" aria-label="AI 导演与手动调整工作区">
    <!-- 顶部双段切换 + 固定单收起钮（Tab 宽度永远恒定不抖动） -->
    <header class="director-sidebar__header">
      <base-segmented
        :model-value="props.activeTab"
        :options="tabOptions"
        label="面板模式切换"
        size="md"
        class="director-sidebar__tabs"
        @update:model-value="emits('update:activeTab', $event)"
      />

      <div class="director-sidebar__actions">
        <base-tooltip text="收起左侧面板" placement="bottom">
          <base-button variant="icon" size="xs" aria-label="收起左侧面板" @click="emits('collapse')">
            <base-icon icon="PanelLeftClose" :size="15" aria-hidden="true" />
          </base-button>
        </base-tooltip>
      </div>
    </header>

    <!-- Tab 1：AI 导演 -->
    <template v-if="props.activeTab === 'director'">
      <div class="director-sidebar__audio-strip">
        <div
          class="director-sidebar__audio-card"
          :class="{ 'director-sidebar__audio-card--loading': props.isLoadingAudio }"
          :aria-busy="props.isLoadingAudio || undefined"
        >
          <span v-if="props.isLoadingAudio" class="director-sidebar__audio-icon" aria-hidden="true">
            <base-loading :size="15" />
          </span>
          <img
            v-else-if="coverPreview"
            :src="coverPreview"
            class="director-sidebar__audio-cover"
            alt="音频内嵌封面"
            @error="coverPreview = ''"
          />
          <span v-else class="director-sidebar__audio-icon" aria-hidden="true">
            <base-icon icon="Music" :size="14" />
          </span>
          <div class="director-sidebar__audio-meta">
            <span class="director-sidebar__audio-title" :title="props.audioTitle">{{ props.audioTitle }}</span>
            <span
              class="director-sidebar__audio-sub u-tabular"
              :class="{ 'director-sidebar__audio-sub--loading': props.isLoadingAudio }"
            >
              {{ props.audioSubtitle }}
            </span>
          </div>
          <base-button
            v-if="!props.isLoadingAudio && coverPreview && props.embeddedCover"
            variant="ghost"
            size="xs"
            :disabled="props.isGenerating"
            @click="emits('upload-background', props.embeddedCover)"
          >
            封面作背景
          </base-button>
          <base-button variant="secondary" size="xs" @click="emits('pick-audio')">更换音频</base-button>
          <span v-if="props.isLoadingAudio" class="director-sidebar__audio-progress" aria-hidden="true" />
        </div>

        <div class="director-sidebar__session-bar">
          <span class="director-sidebar__session-label u-tabular">
            {{ turnCount > 0 ? `导演对话 · ${turnCount} 轮` : '导演对话' }}
          </span>
          <div class="director-sidebar__session-actions">
            <base-button
              size="xs"
              variant="ghost"
              class="director-sidebar__session-btn"
              :disabled="props.isGenerating"
              v-if="canRegenerate"
              @click="handleRetry"
            >
              <base-icon icon="RotateCcw" :size="12" aria-hidden="true" />
              <span>重新生成</span>
            </base-button>
            <base-button
              v-if="props.messages.length > 0"
              size="xs"
              variant="ghost"
              class="director-sidebar__session-btn director-sidebar__session-btn--danger"
              :disabled="props.isGenerating"
              @click="emits('clear-history')"
            >
              <base-icon icon="Trash2" :size="12" aria-hidden="true" />
              <span>清空</span>
            </base-button>
          </div>
        </div>
      </div>

      <base-scrollbar ref="streamScrollRef" class="director-sidebar__scroll">
        <div class="director-sidebar__stream">
          <div v-if="props.messages.length === 0 && !props.isGenerating" class="director-sidebar__empty-guide">
            <p class="director-sidebar__guide-title">向 AI 导演下达创作或精修指令</p>
            <div class="director-sidebar__chips">
              <button
                type="button"
                v-for="chip in starterChips"
                :key="chip.label"
                class="director-sidebar__chip"
                @click="handleQuickPrompt(chip.prompt)"
              >
                <span>{{ chip.label }}</span>
                <base-icon icon="ArrowUp" :size="12" class="director-sidebar__chip-icon" aria-hidden="true" />
              </button>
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
              <details v-if="msg.designNote" class="director-sidebar__design-note">
                <summary>模型创作说明</summary>
                <director-message-markdown :content="msg.designNote" />
              </details>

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
                  @click="emits('restore-version', msg)"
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
          image-roles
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
          @stop="emits('stop')"
        />
      </div>
    </template>

    <!-- Tab 2：唯一手动调整中枢（吸顶四分类：画面 / 封面 / 声场 / 歌词） -->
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
      @update:active-section="emits('update:activeControlSection', $event)"
      @update:params="emits('update:stageParams', $event)"
      @update:lyrics="emits('update:lyrics', $event)"
      @select-post-fx-preset="emits('select-post-fx-preset', $event)"
      @update-post-fx="emits('update-post-fx', $event)"
      @toggle-storyboard="emits('toggle-storyboard', $event)"
      @seek-section="emits('seek-section', $event)"
      @cycle-transition="emits('cycle-transition', $event)"
      @reset-palette="emits('reset-palette')"
      @reset-all="emits('reset-all-params')"
      @enable-smart-cover="emits('enable-smart-cover')"
      @disable-cover="emits('disable-cover')"
      @recompute-cover-placement="emits('recompute-cover-placement')"
      @select-cover-style="emits('select-cover-style', $event)"
      @select-cover-anchor="emits('select-cover-anchor', $event)"
      @update-cover-scale="emits('update-cover-scale', $event)"
      @select-cover-candidate="emits('select-cover-candidate', $event)"
      @search-cover="emits('search-cover', $event)"
      @upload-background="emits('upload-background', $event)"
      @upload-custom-cover="emits('upload-custom-cover', $event)"
      @apply-cover-palette="emits('apply-cover-palette')"
      @select-fx-preset="emits('select-fx-preset', $event)"
      @update-fx-intensity="emits('update-fx-intensity', $event)"
      @update-playback-rate="emits('update-playback-rate', $event)"
      @auto-match-lyrics="emits('auto-match-lyrics')"
    />
  </aside>
</template>

<script setup lang="ts">
import { MUSIC_INSPIRATION_NOTE_ID } from '@prismreel/shared';
import type BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import DirectorActionTrace from '@/components/business/director-action-trace/index.vue';
import DirectorMessageMarkdown from '@/components/business/director-message-markdown/index.vue';
import DirectorProgressSteps from '@/components/business/director-progress-steps/index.vue';
import { MUSIC_PREVIEW_ACCEPT } from '../data/preview';
import PromptComposer from '@/components/business/prompt-composer/index.vue';
import DirectorReasoning from './director-reasoning.vue';

import ControlsPanel from './controls-panel.vue';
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
  WorkspaceSession,
} from '@/types';

interface Props {
  /**
   * 当前打开的工程或灵感会话
   */
  session: WorkspaceSession;

  /**
   * 当前左侧面板激活 Tab（AI 导演 / 手动调整）
   */
  activeTab: 'director' | 'controls';

  /**
   * 当前手动调整面板四分类子页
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
   * 是否正在解析或写入新选择的本地音频
   */
  isLoadingAudio?: boolean;

  /**
   * 本地音频附带的封面，用户选用时才写入工程图片库
   */
  embeddedCover?: File;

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
  /**
   * 导演当前推理文本
   */
  reasoning: string;
  /**
   * 本轮推理开始时间
   */
  reasoningStartedAt: number;

  /**
   * 舞台实时参数快照
   */
  stageParams: MusicStageParams;

  /**
   * 智能封面候选图列表与寻图状态
   */
  coverCandidates: readonly MusicCoverCandidate[];
  /**
   * 是否正在解析封面
   */
  isResolvingCover: boolean;
  /**
   * 封面处理进度或异常提示
   */
  coverStatusMessage: string;

  /**
   * 整曲情绪分镜状态
   */
  storyboardEnabled: boolean;
  /**
   * 按时间排列的分镜段落
   */
  storyboardSections: readonly MusicStoryboardSection[];
  /**
   * 播放头所在分镜的标识
   */
  activeStoryboardSectionId: string | null;

  /**
   * 音频裁剪范围与同步歌词列表
   */
  trimStartSec: number;
  /**
   * 音频裁剪终点，单位秒
   */
  trimEndSec: number;
  /**
   * 当前时间轴的歌词行
   */
  lyrics: readonly MusicLyricLine[];
}

interface Emits {
  /**
   * 切换导演与手动调整面板
   */
  'update:activeTab': [tab: 'director' | 'controls'];
  /**
   * 切换当前手动调整分组
   */
  'update:activeControlSection': [section: EditorControlSection];
  /**
   * 同步场景参数
   */
  'update:stageParams': [next: MusicStageParams];
  /**
   * 提交歌词编辑
   */
  'update:lyrics': [next: MusicLyricLine[]];
  /**
   * 收起导演侧栏
   */
  collapse: [];
  /**
   * 选择本地音频
   */
  'pick-audio': [];
  /**
   * 提交本轮创作指令
   */
  submit: [payload: ComposerSubmitPayload];
  /**
   * 停止当前生成任务
   */
  stop: [];
  /**
   * 重试上次生成
   */
  regenerate: [];
  /**
   * 恢复选定的导演版本
   */
  'restore-version': [msg: EditorDirectorMessage];
  /**
   * 清空当前导演对话
   */
  'clear-history': [];
  /**
   * 还原舞台配色
   */
  'reset-palette': [];
  /**
   * 还原全部舞台参数
   */
  'reset-all-params': [];
  /**
   * 选择画面后期预设
   */
  'select-post-fx-preset': [preset: MusicPostFxPreset];
  /**
   * 更新画面后期参数
   */
  'update-post-fx': [patch: Partial<MusicPostFxConfig>];
  /**
   * 切换分镜模式
   */
  'toggle-storyboard': [enabled: boolean];
  /**
   * 跳转到指定分镜
   */
  'seek-section': [section: MusicStoryboardSection];
  /**
   * 切换分镜转场
   */
  'cycle-transition': [sectionId: string];
  /**
   * 开启智能封面
   */
  'enable-smart-cover': [];
  /**
   * 隐藏舞台封面
   */
  'disable-cover': [];
  /**
   * 重新计算封面位置
   */
  'recompute-cover-placement': [];
  /**
   * 选择封面样式
   */
  'select-cover-style': [style: MusicCoverStyle];
  /**
   * 切换封面锚点
   */
  'select-cover-anchor': [anchor: MusicCoverAnchor];
  /**
   * 调整封面缩放
   */
  'update-cover-scale': [scale: number];
  /**
   * 应用候选封面
   */
  'select-cover-candidate': [candidate: MusicCoverCandidate];
  /**
   * 搜索匹配封面
   */
  'search-cover': [query: string];
  /**
   * 导入本地封面
   */
  'upload-custom-cover': [file: File];
  /**
   * 选择背景素材
   */
  'upload-background': [file: File];
  /**
   * 从封面提取舞台配色
   */
  'apply-cover-palette': [];
  /**
   * 应用声场预设
   */
  'select-fx-preset': [preset: MusicAudioFxPreset];
  /**
   * 调整声场强度
   */
  'update-fx-intensity': [intensity: number];
  /**
   * 调整播放速率
   */
  'update-playback-rate': [rate: number];
  /**
   * 匹配当前音轨的歌词
   */
  'auto-match-lyrics': [];
}

const props = defineProps<Props>();
const turnCount = computed(() => props.messages.filter((message) => message.role === 'user').length);
const emits = defineEmits<Emits>();

const streamScrollRef = useTemplateRef<InstanceType<typeof BaseScrollbar>>('streamScrollRef');
const composer = useTemplateRef<InstanceType<typeof PromptComposer>>('composer');
const canRegenerate = computed(
  () => !!props.session.prompt.trim() || props.messages.some((row) => row.role === 'user')
);
const handleRetry = async () => {
  if (canRegenerate.value && (await composer.value?.ensureLocalModelReady())) emits('regenerate');
};
const promptDraft = ref('');
const coverPreview = ref('');

const tabOptions: readonly SegmentedOption<'director' | 'controls'>[] = [
  { value: 'director', label: 'AI 导演', icon: 'Sparkles' },
  { value: 'controls', label: '手动调整', icon: 'SlidersHorizontal' },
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
  emits('submit', {
    prompt,
    modelId: null,
    attachments: [],
  });
};

const handleComposerSubmit = (payload: ComposerSubmitPayload): void => {
  emits('submit', payload);
};

/**
 * 内嵌封面预览只在当前曲目和侧栏存续期间保留。
 */
watch(
  () => props.embeddedCover,
  (file, _, onCleanup) => {
    const url = file ? URL.createObjectURL(file) : '';
    coverPreview.value = url;
    if (url) onCleanup(() => URL.revokeObjectURL(url));
  },
  { immediate: true }
);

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

<style lang="scss" src="./director-sidebar.scss" scoped></style>
