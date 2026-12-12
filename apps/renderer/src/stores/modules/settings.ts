import type { ExportDirectoryInfo } from '@prismreel/shared';

import type { SettingsSectionId } from '@/types';
import { getElectronApi } from '@/utils';
import { useUpdateStore } from './update';

/**
 * 设置弹窗导航及桌面导出目录状态。
 */
export const useSettingsStore = defineStore('settings', () => {
  const isOpen = ref(false);
  const activeSection = ref<SettingsSectionId>('appearance');
  const exportDirectory = ref('');
  const defaultExportDirectory = ref('');
  const isCustomExportDirectory = ref(false);
  const isPickingDirectory = ref(false);
  const updateStore = useUpdateStore();

  const setActiveSection = (section: SettingsSectionId): void => {
    activeSection.value = section;
    if (section === 'about') updateStore.markUpdateRead();
  };

  const openSettings = (section = activeSection.value): void => {
    isOpen.value = true;
    setActiveSection(section);
  };

  const closeSettings = (): void => {
    isOpen.value = false;
  };

  const applyDirectory = (info: ExportDirectoryInfo): void => {
    exportDirectory.value = info.directory;
    defaultExportDirectory.value = info.defaultDirectory;
    isCustomExportDirectory.value = info.isCustom;
  };

  const loadExportDirectory = async (): Promise<void> => {
    const api = getElectronApi()?.export;
    if (api) applyDirectory(await api.getDirectory());
  };

  const pickExportDirectory = async (): Promise<boolean> => {
    const api = getElectronApi()?.export;
    if (!api || isPickingDirectory.value) return false;
    isPickingDirectory.value = true;
    try {
      const info = await api.pickDirectory();
      if (info.error) throw new Error(info.error);
      applyDirectory(info);
      return !info.canceled;
    } finally {
      isPickingDirectory.value = false;
    }
  };

  const resetExportDirectory = async (): Promise<boolean> => {
    const api = getElectronApi()?.export;
    if (!api) return false;
    applyDirectory(await api.resetDirectory());
    return true;
  };

  const openExportDirectory = async (): Promise<boolean> => (await getElectronApi()?.export.openDirectory()) ?? false;

  return {
    isOpen,
    activeSection,
    exportDirectory,
    defaultExportDirectory,
    isCustomExportDirectory,
    isPickingDirectory,
    openSettings,
    closeSettings,
    setActiveSection,
    loadExportDirectory,
    pickExportDirectory,
    resetExportDirectory,
    openExportDirectory,
  };
});
