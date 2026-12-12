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
      <slot name="background" />
      <app-titlebar
        :is-project="isProjectView"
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

<script setup lang="ts">
import AppSidebar from './components/app-sidebar/index.vue';
import AppTitlebar from './components/app-titlebar/index.vue';
import type { ActiveViewTarget, RecentProjectItem, StudioNavItem } from '@/types';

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
  /**
   * 返回创作大厅
   */
  'select-create': [];
  /**
   * 切换到指定工坊
   */
  'select-studio': [studioId: 'music-visual'];
  /**
   * 打开指定历史工程
   */
  'select-project': [projectId: string];
  /**
   * 请求删除指定工程
   */
  'delete-project': [projectId: string];
  /**
   * 切换侧栏展开状态
   */
  'toggle-sidebar': [];
  /**
   * 打开设置中心
   */
  'open-settings': [];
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

<style lang="scss" scoped>
.app-shell {
  display: flex;
  width: 100%;
  height: 100%;
  background-color: var(--bg-canvas);
  color: var(--text-primary);
  overflow: hidden;

  &__stage {
    position: relative;
    isolation: isolate;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    height: 100%;
    background-color: var(--bg-canvas);
  }

  &__workspace {
    display: flex;
    flex-direction: column;
    flex: 1;
    width: 100%;
    min-width: 0;
    min-height: 0;
    padding: 0 32px 28px;
    overflow-y: auto;

    &--editor {
      padding: 4px 16px 16px;
      overflow: hidden;
    }
  }
}
</style>
