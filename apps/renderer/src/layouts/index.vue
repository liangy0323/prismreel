<script setup lang="ts">
import AppSidebar from './components/app-sidebar/index.vue';
import AppTitlebar from './components/app-titlebar/index.vue';
import type { ActiveViewTarget, RecentProjectItem, StudioNavItem } from './types';

interface Props {
  /**
   * 侧边栏工坊入口列表
   */
  studioList: readonly StudioNavItem[];

  /**
   * 最近本地作品列表
   */
  recentProjectList: readonly RecentProjectItem[];

  /**
   * 当前激活视图目标
   */
  activeTarget: ActiveViewTarget;

  /**
   * 顶栏轻量上下文名称
   */
  contextLabel: string;

  /**
   * 顶栏次要元信息
   */
  contextMeta?: string;

  /**
   * 侧边栏是否由用户手动折叠
   */
  isSidebarCollapsed: boolean;

  /**
   * 是否有新版本待更新提示
   */
  hasUnreadUpdate: boolean;

  /**
   * 设置弹窗是否打开
   */
  isSettingsOpen: boolean;
}

interface Emits {
  (e: 'select-create'): void;
  (e: 'select-studio', studioId: 'music-visual'): void;
  (e: 'select-project', projectId: string): void;
  (e: 'delete-project', projectId: string): void;
  (e: 'toggle-sidebar'): void;
  (e: 'open-settings'): void;
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();

const isProjectView = computed(() => props.activeTarget.kind === 'project');

const handleSelectCreate = (): void => {
  emits('select-create');
};

const handleSelectStudio = (studioId: 'music-visual'): void => {
  emits('select-studio', studioId);
};

const handleSelectProject = (projectId: string): void => {
  emits('select-project', projectId);
};

const handleToggleSidebar = (): void => {
  emits('toggle-sidebar');
};

const handleOpenSettings = (): void => {
  emits('open-settings');
};
</script>

<template>
  <div class="app-shell">
    <app-sidebar
      :studio-list="props.studioList"
      :recent-project-list="props.recentProjectList"
      :active-target="props.activeTarget"
      :is-collapsed="props.isSidebarCollapsed"
      :has-unread-update="props.hasUnreadUpdate"
      :is-settings-open="props.isSettingsOpen"
      @select-create="handleSelectCreate"
      @select-studio="handleSelectStudio"
      @select-project="handleSelectProject"
      @delete-project="(id) => emits('delete-project', id)"
      @toggle-collapse="handleToggleSidebar"
      @open-settings="handleOpenSettings"
    />

    <div class="app-shell__stage">
      <app-titlebar
        :context-label="props.contextLabel"
        :context-meta="props.contextMeta"
        :show-back-action="props.activeTarget.kind !== 'create'"
        @back="handleSelectCreate"
      />

      <main
        class="app-shell__workspace"
        :class="{ 'app-shell__workspace--editor': isProjectView }"
        aria-label="主工作区"
      >
        <slot />
      </main>
    </div>
  </div>
</template>

<style lang="scss" src="./index.scss" scoped></style>
