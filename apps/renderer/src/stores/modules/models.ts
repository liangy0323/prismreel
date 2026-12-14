import type { ModelProfile, SaveModelProfileInput } from '@prismreel/shared';

import { toast } from '@/composables';
import { getElectronApi, isCreativeModelReady, toIpcPayload } from '@/utils';
import { useSettingsStore } from './settings';

/**
 * 在非 Electron 纯浏览器预览态下生成脱敏掩码（仅驻内存，严禁写入 localStorage）
 */
const maskPreviewApiKey = (apiKey?: string): string => {
  const trimmed = apiKey?.trim() ?? '';
  if (!trimmed) {
    return '';
  }
  return trimmed.length <= 8 ? `••••${trimmed.slice(-2)}` : `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
};

/**
 * 提取易读的异常提示文案，避免向界面直接暴露 Electron IPC 堆栈前缀
 */
const formatModelError = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message) {
    const cleaned = error.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim();
    return cleaned || fallback;
  }
  return fallback;
};

/**
 * 本地 AI 模型配置状态 Store
 *
 * 桌面端所有增删改查经 Electron Preload 委托主进程 SQLite 与 safeStorage 完成，
 * 渲染端仅持有脱敏后的模型元数据；纯浏览器预览态仅维护会话内内存副本，绝不持久化敏感密钥。
 */
export const useModelStore = defineStore('models', () => {
  const settings = useSettingsStore();
  const modelList = shallowRef<ModelProfile[]>([]);
  let loading: Promise<ModelProfile[]> | undefined;
  const activeModelId = ref<string | null>(null);
  const isLoading = ref(false);
  const isSaving = ref(false);
  const isLoaded = ref(false);
  const errorMessage = ref('');

  const defaultModel = computed<ModelProfile | null>(() => {
    return modelList.value.find((item) => item.isDefault) ?? modelList.value[0] ?? null;
  });

  const activeModel = computed<ModelProfile | null>(() => {
    if (activeModelId.value) {
      const matched = modelList.value.find((item) => item.id === activeModelId.value);
      if (matched) {
        return matched;
      }
    }
    return defaultModel.value;
  });

  const hasReadyModel = computed(() => isCreativeModelReady(activeModel.value));

  /**
   * 列表变更后校正当前激活模型 ID，优先指向可用模型或默认项
   */
  const syncActiveModelId = (preferredId?: string | null): void => {
    const current = modelList.value.find((item) => item.id === (preferredId ?? activeModelId.value));
    const ready = [current, defaultModel.value, ...modelList.value].find(isCreativeModelReady);
    activeModelId.value = ready?.id ?? defaultModel.value?.id ?? null;
  };

  /**
   * 从主进程 SQLite 读取全部已配置的模型列表，并发调用共享同一次请求。
   *
   * @param force 是否忽略已加载标记强制刷新
   */
  const loadModels = async (force = false): Promise<ModelProfile[]> => {
    if (isLoaded.value && !force) {
      return modelList.value;
    }
    if (loading) return loading;

    const modelsApi = getElectronApi()?.models;
    if (!modelsApi) {
      isLoaded.value = true;
      syncActiveModelId();
      return modelList.value;
    }

    isLoading.value = true;
    errorMessage.value = '';
    loading = modelsApi
      .list()
      .then((list) => {
        modelList.value = list;
        isLoaded.value = true;
        syncActiveModelId();
        return list;
      })
      .catch((error: unknown) => {
        errorMessage.value = formatModelError(error, '读取本地模型配置失败，请重试');
        throw error;
      })
      .finally(() => {
        loading = undefined;
        isLoading.value = false;
      });
    return loading;
  };

  /**
   * 所有进入创作的路径共用此硬门禁：无可用模型时引导至「设置 → 模型服务」。
   */
  const ensureCreativeModel = async (): Promise<boolean> => {
    try {
      await loadModels();
      if (hasReadyModel.value) return true;
    } catch {
      // 设置面板会展示读取失败的详细原因。
    }
    if (!settings.isOpen) toast.warning(errorMessage.value || '开始创作前，请先配置可用的模型服务。');
    settings.openSettings('models');
    return false;
  };

  /**
   * 新增或更新单条模型配置，并刷新全工作台共享的模型列表
   *
   * @param input 待保存的模型配置表单载荷
   */
  const saveModel = async (input: SaveModelProfileInput): Promise<ModelProfile> => {
    isSaving.value = true;
    errorMessage.value = '';
    try {
      const modelsApi = getElectronApi()?.models;
      if (modelsApi) {
        const saved = await modelsApi.save(toIpcPayload(input));
        const list = await modelsApi.list();
        modelList.value = list;
        isLoaded.value = true;
        syncActiveModelId(saved.isDefault || !activeModelId.value ? saved.id : activeModelId.value);
        return saved;
      }

      // 纯浏览器调试态仅维护内存模型副本，绝不落盘到 localStorage。
      const now = Date.now();
      const existing = input.id ? modelList.value.find((item) => item.id === input.id) : undefined;
      const shouldBeDefault = input.isDefault ?? (existing ? existing.isDefault : modelList.value.length === 0);
      const nextHint = input.apiKey?.trim()
        ? maskPreviewApiKey(input.apiKey)
        : input.clearApiKey
          ? ''
          : (existing?.apiKeyHint ?? '');
      const hasApiKey = Boolean(input.apiKey?.trim() || (!input.clearApiKey && existing?.hasApiKey));

      const saved: ModelProfile = {
        id: existing?.id ?? `preview-model-${now}`,
        name: input.name.trim(),
        provider: input.provider,
        baseUrl: input.baseUrl.trim().replace(/\/+$/, ''),
        modelId: input.modelId.trim(),
        hasApiKey,
        apiKeyHint: nextHint,
        isDefault: shouldBeDefault,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      const others = modelList.value
        .filter((item) => item.id !== saved.id)
        .map((item) => (shouldBeDefault ? { ...item, isDefault: false } : item));
      modelList.value = [saved, ...others].sort(
        (left, right) => Number(right.isDefault) - Number(left.isDefault) || right.updatedAt - left.updatedAt
      );
      isLoaded.value = true;
      syncActiveModelId(saved.isDefault || !activeModelId.value ? saved.id : activeModelId.value);
      return saved;
    } catch (error) {
      errorMessage.value = formatModelError(error, '保存模型配置失败，请检查表单内容');
      throw error;
    } finally {
      isSaving.value = false;
    }
  };

  /**
   * 删除指定 ID 的模型配置并同步列表与当前选中项
   *
   * @param id 待删除的模型配置 ID
   */
  const deleteModel = async (id: string): Promise<void> => {
    isSaving.value = true;
    errorMessage.value = '';
    try {
      const modelsApi = getElectronApi()?.models;
      if (modelsApi) {
        await modelsApi.delete(id);
        modelList.value = await modelsApi.list();
      } else {
        const remaining = modelList.value.filter((item) => item.id !== id);
        if (remaining.length > 0 && !remaining.some((item) => item.isDefault)) {
          remaining[0] = { ...remaining[0], isDefault: true };
        }
        modelList.value = remaining;
      }

      if (activeModelId.value === id) {
        activeModelId.value = null;
      }
      syncActiveModelId();
    } catch (error) {
      errorMessage.value = formatModelError(error, '删除模型配置失败，请重试');
      throw error;
    } finally {
      isSaving.value = false;
    }
  };

  /**
   * 将指定模型切换为默认模型，并同步为当前创作选中模型
   *
   * @param id 目标默认模型配置 ID
   */
  const setDefaultModel = async (id: string): Promise<void> => {
    isSaving.value = true;
    errorMessage.value = '';
    try {
      const modelsApi = getElectronApi()?.models;
      if (modelsApi) {
        modelList.value = await modelsApi.setDefault(id);
      } else {
        modelList.value = modelList.value
          .map((item) => ({ ...item, isDefault: item.id === id }))
          .sort((left, right) => Number(right.isDefault) - Number(left.isDefault) || right.updatedAt - left.updatedAt);
      }
      syncActiveModelId(id);
    } catch (error) {
      errorMessage.value = formatModelError(error, '设置默认模型失败，请重试');
      throw error;
    } finally {
      isSaving.value = false;
    }
  };

  /**
   * 更新通用创作输入框当前选用的模型 ID
   *
   * @param id 目标模型 ID，传 null 时清空手动选择并回退默认模型
   */
  const setActiveModelId = (id: string | null): void => {
    activeModelId.value = id;
  };

  return {
    modelList,
    activeModelId,
    activeModel,
    hasReadyModel,
    defaultModel,
    isLoading,
    isSaving,
    isLoaded,
    errorMessage,
    loadModels,
    ensureCreativeModel,
    saveModel,
    deleteModel,
    setDefaultModel,
    setActiveModelId,
  };
});
