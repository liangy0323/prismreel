<template>
  <section class="models-panel" aria-labelledby="settings-models-title">
    <header class="models-panel__header">
      <div class="models-panel__header-copy">
        <h2 id="settings-models-title" class="models-panel__title">模型与密钥</h2>
        <p class="models-panel__subtitle">
          配置用于 AI 视觉导演的大模型服务。元数据存入本地 SQLite，API Key 经系统安全存储加密保存。
        </p>
      </div>

      <base-button v-if="!isEditing" variant="primary" size="sm" @click="handleStartCreate()">
        <base-icon icon="Plus" :size="14" aria-hidden="true" />
        <span>添加模型</span>
      </base-button>
    </header>

    <div v-if="activeFeedbackError" class="models-panel__error" role="alert">
      <base-icon icon="CircleAlert" :size="15" aria-hidden="true" />
      <span>{{ activeFeedbackError }}</span>
    </div>

    <!-- 新增 / 编辑表单 -->
    <form v-if="isEditing" class="models-panel__form" @submit.prevent="handleSubmitForm">
      <div class="models-panel__form-head">
        <h3 class="models-panel__form-title">{{ formState.id ? '编辑模型配置' : '新增模型配置' }}</h3>
        <base-button variant="ghost" size="sm" :disabled="isSaving" @click="handleCancelEdit">返回列表</base-button>
      </div>

      <div class="models-panel__field">
        <label class="models-panel__label">模型提供商</label>
        <base-select
          v-model="providerSelectModel"
          :options="providerSelectOptions"
          :disabled="isSaving"
          @change="handleProviderChange"
        >
          <template #selected="{ option }">
            <span class="models-panel__provider-option">
              <provider-logo :provider="String(option.value)" :size="15" />
              <span>{{ option.label }}</span>
            </span>
          </template>

          <template #option="{ option }">
            <span class="models-panel__provider-option">
              <provider-logo :provider="String(option.value)" :size="16" />
              <span class="models-panel__provider-option-copy">
                <span class="models-panel__provider-option-name">{{ option.label }}</span>
                <span v-if="option.description" class="models-panel__provider-option-desc">
                  {{ option.description }}
                </span>
              </span>
            </span>
          </template>
        </base-select>
        <p v-if="activePreset" class="models-panel__hint">{{ activePreset.description }}</p>
      </div>

      <div class="models-panel__grid">
        <div class="models-panel__field">
          <label class="models-panel__label" for="model-form-name">显示名称</label>
          <base-input
            id="model-form-name"
            v-model="formState.name"
            placeholder="例如：DeepSeek Chat、千问 Plus"
            maxlength="60"
            :disabled="isSaving"
          />
        </div>

        <div class="models-panel__field">
          <label class="models-panel__label" for="model-form-model-id">模型标识 (Model ID)</label>
          <base-input
            id="model-form-model-id"
            v-model="formState.modelId"
            placeholder="例如：deepseek-chat、gemini-2.5-pro"
            maxlength="120"
            :disabled="isSaving"
          />
        </div>
      </div>

      <div class="models-panel__field">
        <label class="models-panel__label" for="model-form-base-url">接口地址 (Base URL)</label>
        <base-input
          id="model-form-base-url"
          v-model="formState.baseUrl"
          type="url"
          placeholder="https://api.deepseek.com/v1"
          :disabled="isSaving"
        />
      </div>

      <div v-if="activePreset?.requiresApiKey" class="models-panel__field">
        <div class="models-panel__label-row">
          <label class="models-panel__label" for="model-form-api-key">API Key</label>
          <span v-if="editingExistingKeyHint && !formState.clearApiKey" class="models-panel__key-badge">
            <base-icon icon="ShieldCheck" :size="13" aria-hidden="true" />
            <span>已加密保存 {{ editingExistingKeyHint }}</span>
          </span>
        </div>

        <base-input
          :key="formState.id || 'new-model'"
          id="model-form-api-key"
          v-model="formState.apiKey"
          type="password"
          show-password
          :placeholder="apiKeyPlaceholder"
          autocomplete="off"
          :disabled="isSaving || formState.clearApiKey"
        />

        <label v-if="formState.id && editingExistingKeyHint" class="models-panel__switch-row">
          <base-switch v-model="formState.clearApiKey" :disabled="isSaving" />
          <span>保存时清除已存储的 API Key</span>
        </label>
      </div>

      <label class="models-panel__switch-row">
        <base-switch v-model="formState.isDefault" :disabled="isSaving" />
        <span>设为工作台默认模型（创作输入框将优先选用）</span>
      </label>

      <div class="models-panel__form-actions">
        <base-button variant="secondary" :disabled="isSaving" @click="handleCancelEdit">取消</base-button>
        <base-button variant="primary" type="submit" :loading="isSaving">
          {{ isSaving ? '保存中…' : '保存配置' }}
        </base-button>
      </div>
    </form>

    <!-- 加载态 -->
    <div v-else-if="isLoading" class="models-panel__loading">
      <base-loading :size="20" />
      <span>正在读取本地模型配置…</span>
    </div>

    <!-- 空态 -->
    <div v-else-if="modelList.length === 0" class="models-panel__empty">
      <base-empty
        size="sm"
        title="还没有配置本地模型"
        description="选择常用模型厂商快速创建配置，保存后即可在创作输入框中选择使用。"
      >
        <div class="models-panel__quick-presets">
          <base-button
            v-for="preset in quickPresets"
            :key="preset.id"
            variant="secondary"
            size="sm"
            @click="handleStartCreate(preset.id)"
          >
            <provider-logo :provider="preset.id" :size="14" />
            <span>{{ preset.name }}</span>
          </base-button>
        </div>
      </base-empty>
    </div>

    <!-- 模型配置列表 -->
    <div v-else class="models-panel__list">
      <article v-for="item in modelList" :key="item.id" class="models-panel__card">
        <div class="models-panel__card-main">
          <div class="models-panel__card-top">
            <provider-logo :provider="item.provider" :size="17" />
            <h3 class="models-panel__card-name">{{ item.name }}</h3>
            <span v-if="item.isDefault" class="models-panel__badge models-panel__badge--primary">默认</span>
            <span class="models-panel__badge">{{ getProviderName(item.provider) }}</span>
          </div>

          <div class="models-panel__card-meta">
            <span>{{ item.modelId }}</span>
            <span class="models-panel__sep" aria-hidden="true">·</span>
            <span class="models-panel__url" :title="item.baseUrl">{{ item.baseUrl }}</span>
          </div>

          <div class="models-panel__card-key">
            <base-icon
              :icon="item.hasApiKey ? 'ShieldCheck' : 'KeyRound'"
              :size="13"
              class="models-panel__card-key-icon"
              :class="{ 'models-panel__card-key-icon--ready': item.hasApiKey || item.provider === 'ollama' }"
              aria-hidden="true"
            />
            <span v-if="item.hasApiKey">密钥已加密 · {{ item.apiKeyHint }}</span>
            <span v-else-if="item.provider === 'ollama'">本地运行 · 免 API Key</span>
            <span v-else>尚未填写 API Key</span>
          </div>
        </div>

        <div class="models-panel__card-actions">
          <base-button
            v-if="!item.isDefault"
            variant="ghost"
            size="xs"
            :disabled="isSaving || !isCreativeModelReady(item)"
            @click="handleSetDefault(item)"
          >
            设为默认
          </base-button>

          <base-button
            variant="icon"
            size="sm"
            title="编辑模型"
            aria-label="编辑模型"
            :disabled="isSaving"
            @click="handleStartEdit(item)"
          >
            <base-icon icon="Pencil" :size="14" aria-hidden="true" />
          </base-button>

          <base-button
            variant="icon"
            size="sm"
            class="models-panel__delete-btn"
            title="删除模型"
            aria-label="删除模型"
            :disabled="isSaving"
            @click="handleRequestDelete(item)"
          >
            <base-icon icon="Trash2" :size="14" aria-hidden="true" />
          </base-button>
        </div>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import ProviderLogo from '@/components/business/provider-logo/index.vue';
import { confirmDialog, toast } from '@/composables';
import { MODEL_PROVIDER_PRESETS, useModelStore } from '@/stores';
import { getModelBaseUrlError, isCreativeModelReady } from '@/utils';
import type { ModelProfile, ModelProviderId, ModelProviderPreset } from '@prismreel/shared';
import type { SelectOption, SelectValue } from '@/types';

const modelStore = useModelStore();
const { modelList, isLoading, isSaving, errorMessage } = storeToRefs(modelStore);
const { saveModel, deleteModel, setDefaultModel } = modelStore;

const isEditing = ref(false);
const editingExistingKeyHint = ref('');
const localError = ref('');

const formState = reactive({
  id: '',
  provider: 'deepseek' as ModelProviderId,
  name: '',
  baseUrl: '',
  modelId: '',
  apiKey: '',
  clearApiKey: false,
  isDefault: false,
});

const presetMap = new Map<ModelProviderId, ModelProviderPreset>(
  MODEL_PROVIDER_PRESETS.map((preset) => [preset.id, preset])
);

const quickPresets = MODEL_PROVIDER_PRESETS.slice(0, 8);

const providerSelectOptions: SelectOption[] = MODEL_PROVIDER_PRESETS.map((preset) => ({
  value: preset.id,
  label: preset.name,
  description: preset.defaultModelId || '自定义网关',
}));

const providerSelectModel = computed<SelectValue>({
  get: () => formState.provider,
  set: (value) => {
    if (typeof value === 'string' && presetMap.has(value as ModelProviderId)) {
      formState.provider = value as ModelProviderId;
    }
  },
});

const activePreset = computed(() => presetMap.get(formState.provider));
const activeFeedbackError = computed(() => localError.value || errorMessage.value);

const apiKeyPlaceholder = computed(() => {
  if (formState.id && editingExistingKeyHint.value) {
    return '留空则保留当前已加密保存的密钥';
  }
  return activePreset.value?.placeholderApiKey ?? '填写 API Key';
});

const getProviderName = (provider: ModelProviderId): string => {
  return presetMap.get(provider)?.name ?? provider;
};

const applyPresetDefaults = (providerId: ModelProviderId): void => {
  const preset = presetMap.get(providerId);
  if (!preset) return;
  formState.provider = preset.id;
  formState.name = preset.id === 'openai-compatible' ? '' : preset.name;
  formState.baseUrl = preset.defaultBaseUrl;
  formState.modelId = preset.defaultModelId;
};

const handleStartCreate = (providerId: ModelProviderId = 'deepseek'): void => {
  localError.value = '';
  editingExistingKeyHint.value = '';
  formState.id = '';
  formState.apiKey = '';
  formState.clearApiKey = false;
  formState.isDefault = modelList.value.length === 0;
  applyPresetDefaults(providerId);
  isEditing.value = true;
};

const handleStartEdit = (profile: ModelProfile): void => {
  localError.value = '';
  editingExistingKeyHint.value = profile.hasApiKey ? profile.apiKeyHint : '';
  formState.id = profile.id;
  formState.provider = profile.provider;
  formState.name = profile.name;
  formState.baseUrl = profile.baseUrl;
  formState.modelId = profile.modelId;
  formState.apiKey = '';
  formState.clearApiKey = false;
  formState.isDefault = profile.isDefault;
  isEditing.value = true;
};

const handleCancelEdit = (): void => {
  localError.value = '';
  formState.apiKey = '';
  isEditing.value = false;
};

const handleProviderChange = (value: SelectValue): void => {
  if (formState.id || typeof value !== 'string') return;
  const providerId = value as ModelProviderId;
  if (presetMap.has(providerId)) {
    applyPresetDefaults(providerId);
  }
};

const handleSubmitForm = async (): Promise<void> => {
  localError.value = '';
  const name = formState.name.trim();
  const baseUrl = formState.baseUrl.trim();
  const modelId = formState.modelId.trim();
  const apiKey = formState.apiKey.trim();

  if (!name) {
    localError.value = '请填写模型显示名称';
    return;
  }
  const baseUrlError = getModelBaseUrlError(baseUrl);
  if (baseUrlError) {
    localError.value = baseUrlError;
    return;
  }
  if (!modelId) {
    localError.value = '请填写模型标识 (Model ID)';
    return;
  }

  try {
    await saveModel({
      id: formState.id || undefined,
      provider: formState.provider,
      name,
      baseUrl,
      modelId,
      apiKey: apiKey || undefined,
      clearApiKey: formState.clearApiKey,
      isDefault: formState.isDefault,
    });
    isEditing.value = false;
    toast.success(formState.id ? '已更新模型配置' : '已新增模型配置');
  } catch {
    // Store 已提供表单错误反馈。
  } finally {
    formState.apiKey = '';
  }
};

const handleSetDefault = async (profile: ModelProfile): Promise<void> => {
  try {
    await setDefaultModel(profile.id);
    toast.success(`已将「${profile.name}」设为默认模型`);
  } catch {
    // Store 已提供列表错误反馈。
  }
};

const handleRequestDelete = async (profile: ModelProfile): Promise<void> => {
  const confirmed = await confirmDialog({
    title: '删除模型配置',
    message: `确定删除「${profile.name}」吗？其本地加密存储的 API Key 也将一并清除。`,
    type: 'danger',
    confirmText: '确认删除',
    cancelText: '取消',
    beforeConfirm: async () => {
      await deleteModel(profile.id);
    },
  });

  if (confirmed) {
    toast.success(`已删除「${profile.name}」`);
  }
};
</script>

<style lang="scss" src="./models-panel.scss" scoped></style>
