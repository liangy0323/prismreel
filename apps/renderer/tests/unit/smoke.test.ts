import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { createPinia, setActivePinia } from 'pinia';

import { MODEL_PROVIDER_PRESETS, THEME_ACCENT_PRESETS } from '@prismreel/shared';
import type { ModelProfile, SaveModelProfileInput, ThemeAccent } from '@prismreel/shared';

import { useModelStore } from '../../src/stores/modules/models';
import { useThemeStore } from '../../src/stores/modules/theme';

const dataset: Record<string, string> = {};
const values = new Map<string, string>();
const mockWindow = (electronAPI?: { theme: object } | { models: object }): void => {
  rs.stubGlobal('window', {
    electronAPI,
    matchMedia: () => ({ matches: true }),
    localStorage: { setItem: (key: string, value: string) => values.set(key, value) },
  });
};

beforeEach(() => {
  setActivePinia(createPinia());
  dataset.theme = 'dark';
  dataset.accent = 'cyan';
  values.clear();
  rs.stubGlobal('document', { documentElement: { dataset } });
});

afterEach(() => {
  rs.unstubAllGlobals();
});

describe('工作台主题', () => {
  it('在桌面端恢复主进程强调色并同步全部 6 色、深浅模式及缓存', async () => {
    const api = {
      getAccent: rs.fn(async (): Promise<ThemeAccent> => 'graphite'),
      setAccent: rs.fn(async (_accent: ThemeAccent) => {}),
      setMode: rs.fn(async (_mode: string) => {}),
    };
    mockWindow({ theme: api });
    const store = useThemeStore();
    await store.initTheme();
    expect(dataset.accent).toBe('graphite');
    expect(api.getAccent).toHaveBeenCalledTimes(1);
    store.setMode('light');
    expect(dataset.theme).toBe('light');
    expect(values.get('prismreel:theme-mode')).toBe('light');
    expect(api.setMode).toHaveBeenCalledWith('light');

    for (const preset of THEME_ACCENT_PRESETS) {
      store.setAccent(preset.id);
      expect(dataset.accent).toBe(preset.id);
      expect(values.get('prismreel:theme-accent')).toBe(preset.id);
      expect(api.setAccent).toHaveBeenLastCalledWith(preset.id);
    }
    expect(api.setAccent).toHaveBeenCalledTimes(6);
    store.setMode('dark');
    expect(api.setMode).toHaveBeenLastCalledWith('dark');
  });

  it('纯浏览器预览使用缓存，缺少桌面桥接时仍可切换', async () => {
    mockWindow();
    dataset.theme = 'light';
    dataset.accent = 'violet';
    const store = useThemeStore();
    await store.initTheme();
    expect(store.mode).toBe('light');
    expect(store.accent).toBe('violet');
    const lightColor = store.primaryColor;
    store.setMode('dark');
    store.setAccent('rose');
    expect(dataset).toEqual({ theme: 'dark', accent: 'rose' });
    expect(store.primaryColor).not.toBe(lightColor);
  });
});

describe('模型配置', () => {
  const input: SaveModelProfileInput = {
    name: '本地测试',
    provider: 'ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    modelId: 'test-model',
  };

  it('经 IPC 加载、保存、设默认与删除，始终只接收脱敏模型元数据', async () => {
    const saved: ModelProfile = {
      ...input,
      id: 'local',
      hasApiKey: false,
      apiKeyHint: '',
      isDefault: false,
      createdAt: 1,
      updatedAt: 1,
    };
    const previous: ModelProfile = { ...saved, id: 'previous', provider: 'deepseek', isDefault: true };
    let profiles = [previous];
    const api = {
      list: rs.fn(async () => profiles),
      save: rs.fn(async (_input: SaveModelProfileInput) => {
        profiles = [previous, saved];
        return saved;
      }),
      setDefault: rs.fn(async (id: string) => {
        profiles = profiles.map((profile) => ({ ...profile, isDefault: profile.id === id }));
        return profiles;
      }),
      delete: rs.fn(async () => {
        profiles = [previous];
      }),
    };
    mockWindow({ models: api });
    const store = useModelStore();
    await store.loadModels();
    expect(store.isLoaded).toBe(true);
    expect(store.activeModel?.id).toBe('previous');
    expect(store.hasReadyModel).toBe(false);
    await store.saveModel(input);
    expect(api.save).toHaveBeenCalledWith(input);
    expect(store.modelList).toHaveLength(2);
    await store.setDefaultModel(saved.id);
    expect(api.setDefault).toHaveBeenCalledWith(saved.id);
    expect(store.activeModel?.id).toBe(saved.id);
    expect(store.hasReadyModel).toBe(true);
    await store.deleteModel(saved.id);
    expect(api.delete).toHaveBeenCalledWith(saved.id);
    expect(store.activeModel?.id).toBe('previous');
    expect(store.isSaving).toBe(false);
  });

  it('提供 10 席模型预设，浏览器预览初次加载为空且不持久化模型', async () => {
    mockWindow();
    const store = useModelStore();
    expect(MODEL_PROVIDER_PRESETS).toHaveLength(10);
    expect(await store.loadModels()).toEqual([]);
    await store.saveModel(input);
    expect(store.hasReadyModel).toBe(true);
    expect(values.size).toBe(0);
  });
});
