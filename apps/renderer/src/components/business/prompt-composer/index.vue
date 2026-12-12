<template>
  <div
    class="prompt-composer"
    :class="{
      'prompt-composer--compact': props.compact,
      'prompt-composer--focused': isFocused,
      'prompt-composer--dragging': isDraggingOver,
      'prompt-composer--disabled': props.disabled,
    }"
    @dragenter="handleDragEnter"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDropFiles"
  >
    <div v-if="isDraggingOver" class="prompt-composer__drop-mask" aria-hidden="true">
      <div class="prompt-composer__drop-hint">
        <base-icon icon="Upload" :size="18" />
        <span>{{ props.dropHintText }}</span>
      </div>
    </div>

    <!-- 附件列表 -->
    <div v-if="attachmentList.length > 0" class="prompt-composer__attachments">
      <base-scrollbar :max-height="104">
        <div class="prompt-composer__attachment-list">
          <div v-for="item in attachmentList" :key="item.id" class="prompt-composer__attachment-chip">
            <base-icon
              :icon="resolveAttachmentIcon(item)"
              :size="14"
              class="prompt-composer__attachment-icon"
              aria-hidden="true"
            />
            <span class="prompt-composer__attachment-name" :title="item.localPath || item.name">{{ item.name }}</span>
            <base-select
              v-if="props.imageRoles && item.kind === 'image'"
              class="prompt-composer__image-role"
              variant="ghost"
              size="sm"
              :model-value="item.imageRole ?? 'auto'"
              :options="imageRoleOptions"
              :title="'图片用途 · ' + item.name"
              @update:model-value="chooseImageRole(item, $event)"
            />
            <span v-else-if="item.size > 0" class="prompt-composer__attachment-size u-tabular">
              {{ formatFileSize(item.size) }}
            </span>
            <span v-else class="prompt-composer__attachment-size">本地路径</span>
            <button
              type="button"
              class="prompt-composer__attachment-remove"
              :aria-label="`移除附件 ${item.name}`"
              @click="handleRemoveAttachment(item.id)"
            >
              <base-icon icon="X" :size="12" aria-hidden="true" />
            </button>
          </div>
        </div>
      </base-scrollbar>
    </div>

    <!-- 本地图片绝对路径显式导入条 -->
    <div
      v-if="pendingPathCandidates.length > 0"
      class="prompt-composer__path-suggestions"
      role="region"
      aria-label="检测到的本地图片路径"
    >
      <div v-for="candidate in pendingPathCandidates" :key="candidate.normalizedPath" class="prompt-composer__path-bar">
        <base-icon icon="Image" :size="14" class="prompt-composer__path-icon" aria-hidden="true" />
        <span class="prompt-composer__path-text" :title="candidate.normalizedPath">
          检测到本地图片：<strong>{{ candidate.fileName }}</strong>
        </span>
        <base-button variant="ghost" size="xs" @click="handleConfirmDetectedPath(candidate)">导入这张图</base-button>
        <base-button
          variant="icon"
          size="xs"
          :aria-label="`忽略路径 ${candidate.fileName}`"
          @click="handleDismissDetectedPath(candidate.normalizedPath)"
        >
          <base-icon icon="X" :size="12" aria-hidden="true" />
        </base-button>
      </div>
    </div>

    <!-- 文件校验提示 -->
    <div v-if="fileNotice" class="prompt-composer__notice" role="status">
      <span class="prompt-composer__notice-text">{{ fileNotice }}</span>
      <base-button variant="icon" size="xs" aria-label="关闭提示" @click="handleClearFileNotice">
        <base-icon icon="X" :size="12" aria-hidden="true" />
      </base-button>
    </div>

    <!-- 主文本编辑区 -->
    <div class="prompt-composer__editor">
      <textarea
        ref="textareaRef"
        v-model="promptText"
        class="prompt-composer__textarea"
        :placeholder="props.placeholder"
        :disabled="props.disabled"
        :rows="props.minRows"
        @input="handleSyncTextareaHeight"
        @focus="isFocused = true"
        @blur="isFocused = false"
        @keydown="handleTextareaKeydown"
        @paste="handlePaste"
      />
    </div>

    <input
      ref="fileInputRef"
      type="file"
      :accept="fileInputAccept"
      :multiple="props.maxFiles > 1"
      hidden
      @change="handleFileInputChange"
    />

    <!-- 底部工具栏 -->
    <div class="prompt-composer__toolbar">
      <div class="prompt-composer__toolbar-left">
        <base-select
          v-model="selectedModelValue"
          class="prompt-composer__model-select"
          :options="modelSelectOptions"
          size="sm"
          variant="ghost"
          placeholder="选择模型"
          empty-text="尚未配置本地模型"
          :dropdown-min-width="252"
          :disabled="props.disabled || props.isGenerating"
          @change="handleModelChange"
        >
          <template #selected="{ option }">
            <span class="prompt-composer__model-selected">
              <provider-logo :provider="resolveOptionProvider(option.value)" :size="15" />
              <span class="prompt-composer__model-name">{{ option.label }}</span>
            </span>
          </template>

          <template #option="{ option }">
            <span class="prompt-composer__model-option">
              <provider-logo :provider="resolveOptionProvider(option.value)" :size="16" />
              <span class="prompt-composer__model-option-copy">
                <span class="prompt-composer__model-option-name">{{ option.label }}</span>
                <span v-if="option.description" class="prompt-composer__model-option-desc">
                  {{ option.description }}
                </span>
              </span>
            </span>
          </template>

          <template #empty="{ close }">
            <div class="prompt-composer__model-empty">
              <span>暂无可用模型</span>
              <base-button variant="ghost" size="xs" @click="handleOpenModelSettings(close)">去设置中配置</base-button>
            </div>
          </template>

          <template #footer="{ close }">
            <button type="button" class="prompt-composer__model-manage" @click="handleOpenModelSettings(close)">
              <base-icon icon="Settings" :size="13" aria-hidden="true" />
              <span>管理本地模型</span>
            </button>
          </template>
        </base-select>

        <base-button
          v-if="props.showFilePicker"
          variant="ghost"
          size="sm"
          :disabled="props.disabled || props.isGenerating"
          title="选择本地音频或参考图片"
          @click="handleTriggerFilePick"
        >
          <base-icon icon="Paperclip" :size="14" aria-hidden="true" />
          <span>{{ props.filePickerLabel }}</span>
        </base-button>

        <slot name="toolbar-left" />
      </div>

      <div class="prompt-composer__toolbar-right">
        <slot name="toolbar-right" />

        <base-button
          v-if="props.isGenerating"
          variant="secondary"
          size="sm"
          class="prompt-composer__stop-btn"
          @click="handleStop"
        >
          <base-spark-loading :size="14" label="" />
          <span>停止</span>
        </base-button>

        <button
          v-else
          type="button"
          class="prompt-composer__send-btn"
          :class="{
            'prompt-composer__send-btn--ready': !isSubmitDisabled,
            'prompt-composer__send-btn--labeled': !props.compact && Boolean(props.submitLabel),
          }"
          :disabled="isSubmitDisabled"
          :title="props.submitLabel || '发送给 AI 导演'"
          :aria-label="props.submitLabel || '发送给 AI 导演'"
          @click="handleSubmit"
        >
          <base-icon icon="ArrowUp" :size="15" :stroke-width="2.2" aria-hidden="true" />
          <span v-if="!props.compact && props.submitLabel">{{ props.submitLabel }}</span>
        </button>
      </div>
    </div>

    <!-- 未配置模型拦截提示弹窗 -->
    <base-dialog v-model="isModelRequiredDialogOpen" title="尚未配置本地模型" :width="420" align-center>
      <div class="prompt-composer__model-guard">
        <span class="prompt-composer__model-guard-icon" aria-hidden="true">
          <base-icon icon="Cpu" :size="19" />
        </span>
        <p class="prompt-composer__model-guard-desc">{{ modelGuardMessage }}</p>
      </div>

      <template #footer="{ close: handleClose }">
        <base-button variant="secondary" @click="handleClose">稍后再说</base-button>
        <base-button variant="primary" @click="handleConfirmConfigureModel">立即去配置</base-button>
      </template>
    </base-dialog>
  </div>
</template>

<script setup lang="ts">
import ProviderLogo from '@/components/business/provider-logo/index.vue';
import { MODEL_PROVIDER_PRESETS, useModelStore, useSettingsStore } from '@/stores';
import type { ModelProviderId } from '@prismreel/shared';
import type {
  ComposerAttachment,
  ComposerSubmitPayload,
  DetectedLocalImagePath,
  LucideIconName,
  SelectOption,
  SelectValue,
} from '@/types';

import { formatFileSize, useComposerFiles } from './composables/use-composer-files';
import { useComposerModelResume } from './composables/use-composer-model-resume';
import { detectLocalImagePathsInText, removeDetectedPathFromText } from './utils/local-path-detector';

const promptText = defineModel<string>({ default: '' });

interface Props {
  /**
   * 为音乐工坊显示图片用途选择器
   */
  imageRoles?: boolean;

  /**
   * 占位提示文案
   */
  placeholder?: string;

  /**
   * 拖拽悬停提示文案
   */
  dropHintText?: string;

  /**
   * 提交按钮文案
   */
  submitLabel?: string;

  /**
   * 是否紧凑模式（适配制作台右侧栏）
   */
  compact?: boolean;

  /**
   * 是否展示选文件按钮
   */
  showFilePicker?: boolean;

  /**
   * 选文件按钮文案
   */
  filePickerLabel?: string;

  /**
   * 最小行数
   */
  minRows?: number;

  /**
   * 文本域最大自动增高像素
   */
  maxTextareaHeight?: number;

  /**
   * 是否允许拖拽文件
   */
  allowDrop?: boolean;

  /**
   * 是否探测粘贴的本地图片绝对路径
   */
  allowLocalPathDetect?: boolean;

  /**
   * 允许的文件后缀或 MIME 前缀
   */
  accept?: string[];

  /**
   * 最大附件数量
   */
  maxFiles?: number;

  /**
   * 单文件上限（MB）
   */
  maxFileSizeMb?: number;

  /**
   * 发送前是否校验本地已配置可用模型
   */
  requireModel?: boolean;
  /**
   * 是否允许仅发送附件
   */
  allowAttachmentOnly?: boolean;

  /**
   * 是否处于 AI 生成中状态
   */
  isGenerating?: boolean;

  /**
   * 是否禁用
   */
  disabled?: boolean;

  /**
   * 发送成功后是否自动清空草稿
   */
  clearOnSubmit?: boolean;

  /**
   * 自动续发归属作用域键
   */
  resumeScopeKey?: string;
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '描述你想生成的 2D 光影、3D 舞台或画面氛围，也可以直接拖入本地音频与专辑封面…',
  dropHintText: '松开鼠标即可添加到当前创作指令',
  submitLabel: '发送',
  compact: false,
  showFilePicker: true,
  filePickerLabel: '选择文件',
  minRows: 3,
  maxTextareaHeight: 168,
  allowDrop: true,
  allowLocalPathDetect: true,
  accept: () => [],
  maxFiles: 6,
  maxFileSizeMb: 200,
  requireModel: true,
  isGenerating: false,
  disabled: false,
  clearOnSubmit: false,
  resumeScopeKey: 'default',
});

interface Emits {
  /**
   * 提交本轮创作指令
   */
  submit: [payload: ComposerSubmitPayload];
  /**
   * 停止当前生成任务
   */
  stop: [];
  /**
   * 附件列表发生变化
   */
  filesChange: [attachments: ComposerAttachment[]];
  /**
   * 切换当前导演模型
   */
  modelChange: [modelId: string | null];
}

const emits = defineEmits<Emits>();

const modelStore = useModelStore();
const { modelList, activeModel, isLoaded: isModelStoreLoaded } = storeToRefs(modelStore);
const { loadModels, setActiveModelId } = modelStore;

const settingsStore = useSettingsStore();
const { isOpen: isSettingsOpen } = storeToRefs(settingsStore);
const { openSettings } = settingsStore;

const textareaRef = useTemplateRef<HTMLTextAreaElement>('textareaRef');
const fileInputRef = useTemplateRef<HTMLInputElement>('fileInputRef');
const isFocused = ref(false);
const isSubmittingGuard = ref(false);
const isModelRequiredDialogOpen = ref(false);
const modelGuardMessage = ref(
  '当前本地尚未配置可用的 AI 模型，请先完成模型配置后再发送创作指令（支持 DeepSeek、通义千问、Gemini、OpenAI、Claude 或免 Key 的本地 Ollama）。'
);
const dismissedPaths = ref<string[]>([]);

const {
  attachmentList,
  isDraggingOver,
  fileNotice,
  addFiles,
  addConfirmedLocalPath,
  removeAttachment,
  clearAttachments,
  clearFileNotice: handleClearFileNotice,
  handleDragEnter,
  handleDragOver,
  handleDragLeave,
  handleDrop,
} = useComposerFiles({
  allowDrop: () => props.allowDrop && !props.disabled,
  accept: () => props.accept,
  maxFiles: () => props.maxFiles,
  maxFileSizeMb: () => props.maxFileSizeMb,
});

const imageRoleOptions = [
  { value: 'auto', label: '自动' },
  { value: 'background', label: '背景' },
  { value: 'reference', label: '参考' },
] as const;

const chooseImageRole = (item: ComposerAttachment, value: unknown) => {
  const role = imageRoleOptions.find((option) => option.value === value)?.value;
  if (!role) return;
  if (role === 'background') {
    for (const other of attachmentList.value) {
      if (other.id !== item.id && other.imageRole === 'background') other.imageRole = 'reference';
    }
  }
  item.imageRole = role;
  emits('filesChange', [...attachmentList.value]);
};

const providerLabelMap = new Map(MODEL_PROVIDER_PRESETS.map((preset) => [preset.id, preset.name]));

const modelProviderById = computed(() => {
  return new Map<string, ModelProviderId>(modelList.value.map((profile) => [profile.id, profile.provider]));
});

const resolveOptionProvider = (value: string | number): ModelProviderId | null => {
  return typeof value === 'string' ? (modelProviderById.value.get(value) ?? null) : null;
};

const modelSelectOptions = computed<SelectOption[]>(() => {
  return modelList.value.map((profile) => {
    const providerName = providerLabelMap.get(profile.provider) ?? profile.provider;
    return {
      value: profile.id,
      label: profile.name,
      description: `${providerName} · ${profile.modelId}`,
      group: providerName,
    };
  });
});

const selectedModelValue = computed<SelectValue>({
  get: () => activeModel.value?.id ?? null,
  set: (value) => {
    setActiveModelId(typeof value === 'string' ? value : null);
  },
});

const fileInputAccept = computed<string>(() => props.accept.join(','));

const isSubmitDisabled = computed<boolean>(() => {
  if (props.disabled || props.isGenerating || isSubmittingGuard.value) {
    return true;
  }
  return promptText.value.trim().length === 0 && attachmentList.value.length === 0;
});

const pendingPathCandidates = computed<DetectedLocalImagePath[]>(() => {
  if (!props.allowLocalPathDetect || props.disabled) {
    return [];
  }
  const detected = detectLocalImagePathsInText(promptText.value);
  if (detected.length === 0) {
    return [];
  }

  const attachedPaths = new Set(
    attachmentList.value.map((item) => item.localPath?.toLowerCase()).filter((item): item is string => Boolean(item))
  );
  const dismissedSet = new Set(dismissedPaths.value.map((item) => item.toLowerCase()));

  return detected.filter((item) => {
    const key = item.normalizedPath.toLowerCase();
    return !attachedPaths.has(key) && !dismissedSet.has(key);
  });
});

const resolveAttachmentIcon = (attachment: ComposerAttachment): LucideIconName => {
  if (attachment.kind === 'audio') return 'Music';
  if (attachment.kind === 'video') return 'Video';
  if (attachment.kind === 'image') return 'Image';
  return 'FileText';
};

const handleSyncTextareaHeight = (): void => {
  const el = textareaRef.value;
  if (!el) return;

  el.style.height = 'auto';
  const nextHeight = Math.min(el.scrollHeight, props.maxTextareaHeight);
  el.style.height = `${nextHeight}px`;
  el.style.overflowY = el.scrollHeight > props.maxTextareaHeight ? 'auto' : 'hidden';
};

const handleModelChange = (value: SelectValue): void => {
  emits('modelChange', typeof value === 'string' ? value : null);
};

const handleOpenModelSettings = (closeDropdown?: () => void): void => {
  closeDropdown?.();
  openSettings('models');
};

const handleTriggerFilePick = (): void => {
  if (props.disabled || props.isGenerating) return;
  fileInputRef.value?.click();
};

const handleFileInputChange = (event: Event): void => {
  const input = event.target as HTMLInputElement;
  const files = input.files;
  if (files && files.length > 0) {
    const added = addFiles(files);
    if (added.length > 0) {
      emits('filesChange', [...attachmentList.value]);
    }
  }
  input.value = '';
};

const handlePaste = (event: ClipboardEvent): void => {
  if (props.disabled) return;
  const files = event.clipboardData?.files;
  if (files && files.length > 0) {
    const added = addFiles(files);
    if (added.length > 0) {
      event.preventDefault();
      emits('filesChange', [...attachmentList.value]);
    }
  }
};

const handleConfirmDetectedPath = (candidate: DetectedLocalImagePath): void => {
  const added = addConfirmedLocalPath(candidate.normalizedPath, candidate.fileName);
  if (!added) return;
  promptText.value = removeDetectedPathFromText(promptText.value, candidate.rawMatch);
  emits('filesChange', [...attachmentList.value]);
  void nextTick(handleSyncTextareaHeight);
};

const handleDismissDetectedPath = (normalizedPath: string): void => {
  if (!dismissedPaths.value.includes(normalizedPath)) {
    dismissedPaths.value = [...dismissedPaths.value, normalizedPath];
  }
};

const handleDropFiles = (event: DragEvent): void => {
  const added = handleDrop(event);
  if (added.length > 0) {
    emits('filesChange', [...attachmentList.value]);
  }
};

const handleRemoveAttachment = (id: string): void => {
  removeAttachment(id);
  emits('filesChange', [...attachmentList.value]);
};

const reset = (): void => {
  promptText.value = '';
  dismissedPaths.value = [];
  clearAttachments();
  emits('filesChange', []);
  void nextTick(handleSyncTextareaHeight);
};

const focus = (): void => {
  textareaRef.value?.focus();
};

const resolveReadyLocalModel = async () => {
  if (!isModelStoreLoaded.value || modelList.value.length === 0) {
    await loadModels().catch(() => undefined);
  }
  const target = activeModel.value ?? modelList.value[0] ?? null;
  if (!target) return null;
  if (target.provider !== 'ollama' && !target.hasApiKey) return null;
  return target;
};

const dispatchComposerSubmit = (payload: ComposerSubmitPayload): void => {
  emits('submit', payload);
  if (props.clearOnSubmit) {
    reset();
  }
};

const { stageBlockedSubmit, armResumeAfterSettings, cancelIfNotArmed, clearPendingResume } = useComposerModelResume({
  resumeScopeKey: () => props.resumeScopeKey,
  isSettingsOpen,
  isDisabled: () => props.disabled,
  isGenerating: () => props.isGenerating,
  resolveReadyModel: resolveReadyLocalModel,
  onResumeSubmit: dispatchComposerSubmit,
});

const ensureLocalModelReady = async (): Promise<boolean> => {
  if (!props.requireModel) return true;
  if (await resolveReadyLocalModel()) return true;

  const target = activeModel.value ?? modelList.value[0] ?? null;
  if (!target) {
    modelGuardMessage.value =
      '当前本地尚未配置任何 AI 模型，请先完成模型配置后再发送创作指令（支持 DeepSeek、通义千问、Gemini、OpenAI、Claude 或免 Key 的本地 Ollama）。';
    isModelRequiredDialogOpen.value = true;
    return false;
  }

  modelGuardMessage.value = `当前选中的模型「${target.name}」尚未填写 API Key，请先前往设置补充密钥或切换为本地 Ollama 模型后再发送。`;
  isModelRequiredDialogOpen.value = true;
  return false;
};

const handleConfirmConfigureModel = (): void => {
  armResumeAfterSettings();
  isModelRequiredDialogOpen.value = false;
  openSettings('models');
};

const handleSubmit = async (): Promise<void> => {
  if (isSubmitDisabled.value) return;

  isSubmittingGuard.value = true;
  try {
    const payload: ComposerSubmitPayload = {
      prompt: promptText.value.trim(),
      modelId: activeModel.value?.id ?? null,
      attachments: attachmentList.value.map((item) => ({ ...item })),
    };

    const ready =
      (props.allowAttachmentOnly && !payload.prompt && payload.attachments.length > 0) ||
      (await ensureLocalModelReady());
    if (!ready) {
      stageBlockedSubmit(payload);
      return;
    }

    clearPendingResume();
    dispatchComposerSubmit({ ...payload, modelId: activeModel.value?.id ?? null });
  } finally {
    isSubmittingGuard.value = false;
  }
};

const handleStop = (): void => {
  emits('stop');
};

const handleTextareaKeydown = (event: KeyboardEvent): void => {
  if (event.key !== 'Enter' || event.shiftKey) return;
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) void handleSubmit();
};

watch(isModelRequiredDialogOpen, (open) => {
  if (!open) cancelIfNotArmed();
});

watch(
  () => props.resumeScopeKey,
  (nextScope, prevScope) => {
    if (nextScope !== prevScope) {
      isModelRequiredDialogOpen.value = false;
    }
  }
);

watch(promptText, (nextVal) => {
  if (!nextVal.trim() && dismissedPaths.value.length > 0) {
    dismissedPaths.value = [];
  }
  void nextTick(handleSyncTextareaHeight);
});

onMounted(() => {
  void nextTick(handleSyncTextareaHeight);
});

defineExpose({ ensureLocalModelReady, focus, reset, addFiles });
</script>

<style lang="scss" src="./index.scss" scoped></style>
