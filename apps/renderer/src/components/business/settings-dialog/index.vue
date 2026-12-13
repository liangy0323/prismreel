<template>
  <base-dialog v-model="isOpen" title="设置" :width="840" :height="580" :show-header="false" :body-padding="false">
    <div class="settings-dialog">
      <aside class="settings-dialog__sidebar" aria-label="设置分类导航">
        <header class="settings-dialog__sidebar-header">
          <h2 class="settings-dialog__sidebar-title">设置</h2>
        </header>

        <base-scrollbar>
          <nav class="settings-dialog__nav">
            <span class="settings-dialog__nav-group">工作台</span>
            <button
              type="button"
              v-for="item in navItems"
              :key="item.id"
              class="settings-dialog__nav-item"
              :class="{ 'settings-dialog__nav-item--active': activeSection === item.id }"
              :aria-current="activeSection === item.id ? 'page' : undefined"
              @click="handleSelectSection(item.id)"
            >
              <base-icon :icon="item.icon" :size="16" class="settings-dialog__nav-icon" aria-hidden="true" />
              <span class="settings-dialog__nav-label">{{ item.label }}</span>
              <span v-if="item.id === 'models' && modelList.length > 0" class="settings-dialog__nav-count u-tabular">
                {{ modelList.length }}
              </span>
              <span
                v-else-if="item.id === 'about' && hasUnreadUpdate"
                class="settings-dialog__nav-dot"
                aria-label="发现可用更新"
              />
            </button>
          </nav>
        </base-scrollbar>
      </aside>

      <main class="settings-dialog__content">
        <base-scrollbar>
          <div class="settings-dialog__panel">
            <appearance-panel v-if="activeSection === 'appearance'" />
            <models-panel v-else-if="activeSection === 'models'" />
            <web-search-panel v-else-if="activeSection === 'web-search'" />
            <export-panel v-else-if="activeSection === 'export'" />
            <about-panel v-else-if="activeSection === 'about'" />
          </div>
        </base-scrollbar>
      </main>
    </div>
  </base-dialog>
</template>

<script setup lang="ts">
import { useModelStore, useSettingsStore, useUpdateStore } from '@/stores';
import type { SettingsNavItem, SettingsSectionId } from '@/types';

import AboutPanel from './components/about-panel.vue';
import AppearancePanel from './components/appearance-panel.vue';
import ExportPanel from './components/export-panel.vue';
import ModelsPanel from './components/models-panel.vue';
import WebSearchPanel from './components/web-search-panel.vue';

const navItems: readonly SettingsNavItem[] = [
  { id: 'appearance', label: '外观与主题', icon: 'Palette' },
  { id: 'models', label: '模型与密钥', icon: 'Cpu' },
  { id: 'web-search', label: '联网搜索', icon: 'Globe' },
  { id: 'export', label: '导出与存储', icon: 'FolderOpen' },
  { id: 'about', label: '关于与更新', icon: 'ShieldCheck' },
];

const settingsStore = useSettingsStore();
const { isOpen, activeSection } = storeToRefs(settingsStore);
const updateStore = useUpdateStore();
const { hasUnreadUpdate } = storeToRefs(updateStore);
const { setActiveSection } = settingsStore;

watch([isOpen, activeSection, hasUnreadUpdate], ([open, section, unread]) => {
  if (open && section === 'about' && unread) updateStore.markUpdateRead();
});

const modelStore = useModelStore();
const { modelList } = storeToRefs(modelStore);

const handleSelectSection = (section: SettingsSectionId): void => {
  setActiveSection(section);
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
