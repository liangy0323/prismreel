<template>
  <section class="web-search-panel" aria-labelledby="settings-web-search-title">
    <header class="web-search-panel__header">
      <h2 id="settings-web-search-title" class="web-search-panel__title">联网搜索</h2>
      <p class="web-search-panel__subtitle">
        允许 AI 导演在创作前联网检索歌曲曲风、专辑概念、MV 美学与艺术参考。API Key 仅在本机经系统安全存储加密保存。
      </p>
    </header>

    <div v-if="isLoading" class="web-search-panel__loading">
      <base-loading :size="20" />
      <span>正在读取联网搜索配置…</span>
    </div>

    <template v-else>
      <div class="web-search-panel__group">
        <div class="web-search-panel__toggle-row">
          <div class="web-search-panel__toggle-copy">
            <div class="web-search-panel__toggle-head">
              <span class="web-search-panel__label">允许 AI 导演联网查询</span>
              <span class="web-search-panel__badge" :class="{ 'web-search-panel__badge--active': settings.enabled }">
                {{ settings.enabled ? activeShortName : '已关闭' }}
              </span>
            </div>
            <span class="web-search-panel__desc">
              开启后，当你需要先了解歌曲背景、流派风格或参考意象再创作时，导演可主动发起只读联网检索。
            </span>
          </div>

          <base-switch v-model="enabledModel" :disabled="!isDesktop || isSaving" aria-label="允许 AI 导演联网查询" />
        </div>
      </div>

      <form
        class="web-search-panel__group"
        :class="{ 'web-search-panel__group--muted': !settings.enabled }"
        @submit.prevent="handleSave"
      >
        <h3 class="web-search-panel__group-title">搜索引擎与密钥</h3>

        <div class="web-search-panel__body">
          <div class="web-search-panel__field">
            <label class="web-search-panel__field-label">检索来源</label>
            <base-select
              v-model="providerSelectModel"
              :options="providerSelectOptions"
              :disabled="!isDesktop || isSaving"
            >
              <template #option="{ option }">
                <div class="web-search-panel__option">
                  <div class="web-search-panel__option-head">
                    <span class="web-search-panel__option-name">{{ option.label }}</span>
                    <span v-if="isProviderConfigured(String(option.value))" class="web-search-panel__option-tag">
                      已配密钥
                    </span>
                  </div>
                  <span v-if="option.description" class="web-search-panel__option-desc">
                    {{ option.description }}
                  </span>
                </div>
              </template>
            </base-select>
            <p v-if="activePreset" class="web-search-panel__hint">{{ activePreset.description }}</p>
          </div>

          <div v-if="activePreset?.requiresApiKey" class="web-search-panel__field">
            <div class="web-search-panel__label-row">
              <label class="web-search-panel__field-label" for="web-search-api-key">API Key</label>
              <span v-if="selectedHasSavedKey && !formState.clearApiKey" class="web-search-panel__key-badge">
                <base-icon icon="ShieldCheck" :size="13" aria-hidden="true" />
                <span>{{ selectedKeyBadgeText }}</span>
              </span>
            </div>

            <base-input
              :key="formState.provider"
              id="web-search-api-key"
              v-model="formState.apiKey"
              type="password"
              show-password
              :placeholder="apiKeyPlaceholder"
              autocomplete="off"
              :disabled="!isDesktop || isSaving || formState.clearApiKey"
            />

            <label v-if="selectedHasSavedKey" class="web-search-panel__switch-row">
              <base-switch v-model="formState.clearApiKey" :disabled="!isDesktop || isSaving" />
              <span>保存时清除当前引擎已存储的 API Key</span>
            </label>

            <p v-else class="web-search-panel__hint">
              未填写密钥时，导演联网将自动平滑回退至免 Key 公开聚合模式，不会中断创作。
            </p>
          </div>

          <div v-if="testResult" class="web-search-panel__feedback" :class="testFeedbackClass" role="status">
            <base-icon
              :icon="testResult.ok ? 'Check' : 'CircleAlert'"
              :size="15"
              class="web-search-panel__feedback-icon"
              aria-hidden="true"
            />
            <div class="web-search-panel__feedback-copy">
              <span v-if="testResult.ok">
                连通正常（{{ testResult.providerLabel }} · {{ testResult.durationMs }} ms · 命中
                {{ testResult.resultCount }} 条）
              </span>
              <span v-else>{{ testResult.error || '联网测试失败，请检查网络或密钥。' }}</span>
              <span v-if="testResult.ok && testResult.sampleTitle" class="web-search-panel__feedback-sample">
                示例结果：{{ testResult.sampleTitle }}
              </span>
            </div>
          </div>

          <div class="web-search-panel__actions">
            <base-button
              variant="primary"
              size="sm"
              type="submit"
              :loading="isSaving"
              :disabled="!isDesktop || isTesting"
            >
              {{ isSaving ? '保存中…' : '保存配置' }}
            </base-button>

            <base-button
              variant="secondary"
              size="sm"
              :loading="isTesting"
              :disabled="!isDesktop || isSaving"
              @click="handleTestConnection"
            >
              <base-icon v-if="!isTesting" icon="Globe" :size="13" aria-hidden="true" />
              <span>{{ isTesting ? '正在测试连通…' : '测试连通' }}</span>
            </base-button>
          </div>
        </div>
      </form>

      <div class="web-search-panel__group">
        <div class="web-search-panel__row">
          <div class="web-search-panel__row-meta">
            <span class="web-search-panel__row-label">只读脱敏查询</span>
            <span class="web-search-panel__row-desc">
              仅发送简短检索关键词（如歌曲名与曲风），绝不上传本机音频、图片或任何文件路径；单轮最多触发 3 次查询。
            </span>
          </div>
          <span class="web-search-panel__tag">仅关键词</span>
        </div>

        <div class="web-search-panel__row web-search-panel__row--last">
          <div class="web-search-panel__row-meta">
            <span class="web-search-panel__row-label">系统代理与本地加密</span>
            <span class="web-search-panel__row-desc">
              请求由 Electron 主进程经系统网络栈发出，自动继承系统代理与根证书；所有 BYOK 密钥均经系统安全存储加密。
            </span>
          </div>
          <span class="web-search-panel__tag">safeStorage</span>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { DEFAULT_WEB_SEARCH_SETTINGS, WEB_SEARCH_PROVIDERS } from '@prismreel/shared';
import type {
  WebSearchProviderId,
  WebSearchProviderPreset,
  WebSearchSettings,
  WebSearchTestResult,
} from '@prismreel/shared';

import { toast } from '@/composables';
import type { SelectOption, SelectValue } from '@/types';
import { getElectronApi } from '@/utils';

const webSearchApi = getElectronApi()?.webSearch;
const isDesktop = Boolean(webSearchApi);

const isLoading = ref(isDesktop);
const isSaving = ref(false);
const isTesting = ref(false);
const settings = ref<WebSearchSettings>({ ...DEFAULT_WEB_SEARCH_SETTINGS });
const testResult = ref<WebSearchTestResult | null>(null);

const formState = reactive({
  provider: DEFAULT_WEB_SEARCH_SETTINGS.provider as WebSearchProviderId,
  apiKey: '',
  clearApiKey: false,
});

const presetMap = new Map<WebSearchProviderId, WebSearchProviderPreset>(
  WEB_SEARCH_PROVIDERS.map((preset) => [preset.id, preset])
);

const providerSelectOptions: SelectOption[] = WEB_SEARCH_PROVIDERS.map((preset) => ({
  value: preset.id,
  label: preset.name,
  description: preset.requiresApiKey ? '支持自带 API Key（本机加密）' : '零配置开箱即用',
}));

const activePreset = computed(() => presetMap.get(formState.provider));
const activeShortName = computed(() => presetMap.get(settings.value.provider)?.shortName ?? '公开聚合');

const isProviderConfigured = (providerId: string): boolean =>
  settings.value.configuredProviders.includes(providerId as WebSearchProviderId);

const selectedHasSavedKey = computed(() => {
  if (formState.provider === 'auto') return false;
  if (formState.provider === settings.value.provider) return settings.value.hasApiKey;
  return settings.value.configuredProviders.includes(formState.provider);
});

const selectedKeyBadgeText = computed(() => {
  if (formState.provider === settings.value.provider && settings.value.apiKeyHint) {
    return `已加密保存 ${settings.value.apiKeyHint}`;
  }
  return '已加密保存密钥';
});

const apiKeyPlaceholder = computed(() => {
  if (selectedHasSavedKey.value) return '留空则保留当前已加密保存的密钥';
  return activePreset.value?.keyPlaceholder || '输入 API Key';
});

const testFeedbackClass = computed(() =>
  testResult.value?.ok ? 'web-search-panel__feedback--ok' : 'web-search-panel__feedback--error'
);

const providerSelectModel = computed<SelectValue>({
  get: () => formState.provider,
  set: (value) => {
    if (typeof value === 'string' && presetMap.has(value as WebSearchProviderId)) {
      formState.provider = value as WebSearchProviderId;
      formState.apiKey = '';
      formState.clearApiKey = false;
      testResult.value = null;
    }
  },
});

const applyLoadedSettings = (next: WebSearchSettings): void => {
  settings.value = next;
  formState.provider = next.provider;
  formState.apiKey = '';
  formState.clearApiKey = false;
};

const enabledModel = computed<boolean>({
  get: () => settings.value.enabled,
  set: (value) => {
    void handleToggleEnabled(value);
  },
});

const handleToggleEnabled = async (nextEnabled: boolean): Promise<void> => {
  if (!webSearchApi || isSaving.value) return;
  isSaving.value = true;
  try {
    const updated = await webSearchApi.saveSettings({ enabled: nextEnabled });
    settings.value = updated;
    toast.success(nextEnabled ? '已开启 AI 导演联网搜索。' : '已关闭 AI 导演联网搜索。');
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '更新联网搜索开关失败。');
  } finally {
    isSaving.value = false;
  }
};

const handleSave = async (): Promise<void> => {
  if (!webSearchApi || isSaving.value) return;
  isSaving.value = true;
  try {
    const updated = await webSearchApi.saveSettings({
      provider: formState.provider,
      ...(formState.clearApiKey
        ? { clearApiKey: true }
        : formState.apiKey.trim()
          ? { apiKey: formState.apiKey.trim() }
          : {}),
    });
    applyLoadedSettings(updated);
    testResult.value = null;
    toast.success('已保存联网搜索配置。');
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '保存联网搜索配置失败。');
  } finally {
    isSaving.value = false;
  }
};

const handleTestConnection = async (): Promise<void> => {
  if (!webSearchApi || isTesting.value) return;
  isTesting.value = true;
  testResult.value = null;
  try {
    testResult.value = await webSearchApi.test({
      provider: formState.provider,
      ...(formState.apiKey.trim() ? { apiKey: formState.apiKey.trim() } : {}),
    });
  } catch (error) {
    testResult.value = {
      ok: false,
      providerLabel: activePreset.value?.shortName ?? '联网搜索',
      resultCount: 0,
      durationMs: 0,
      error: error instanceof Error ? error.message : '联网测试执行失败。',
    };
  } finally {
    isTesting.value = false;
  }
};

onMounted(async () => {
  if (!webSearchApi) {
    isLoading.value = false;
    return;
  }
  try {
    applyLoadedSettings(await webSearchApi.getSettings());
  } catch {
    toast.error('读取联网搜索配置失败。');
  } finally {
    isLoading.value = false;
  }
});
</script>

<style lang="scss" src="./web-search-panel.scss" scoped></style>
