<script setup lang="ts">
import { Compass, PanelLeftClose, PanelLeftOpen, Settings } from '@lucide/vue';

import prismreelLogo from '@/assets/images/prismreel.svg';
import type { ActiveViewTarget, RecentProjectItem, StudioNavItem } from '@/layouts/types';

interface Props {
  /**
   * 工坊导航入口列表
   */
  studioList: readonly StudioNavItem[];

  /**
   * 本地最近作品与导演会话列表
   */
  recentProjectList: readonly RecentProjectItem[];

  /**
   * 当前激活的视图目标
   */
  activeTarget: ActiveViewTarget;

  /**
   * 侧边栏是否由用户手动折叠
   */
  isCollapsed: boolean;

  /**
   * 是否有新版本待更新提示
   */
  hasUnreadUpdate: boolean;

  /**
   * 设置与外观面板是否处于打开态
   */
  isSettingsOpen: boolean;
}

interface Emits {
  (e: 'select-create'): void;
  (e: 'select-studio', studioId: 'music-visual'): void;
  (e: 'select-project', projectId: string): void;
  (e: 'delete-project', projectId: string): void;
  (e: 'toggle-collapse'): void;
  (e: 'open-settings'): void;
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();

const isCreateActive = computed(() => props.activeTarget.kind === 'create');

const isStudioActive = (studioId: string): boolean => {
  return props.activeTarget.kind === 'studio' && props.activeTarget.studioId === studioId;
};

const isProjectActive = (projectId: string): boolean => {
  return props.activeTarget.kind === 'project' && props.activeTarget.sessionId === projectId;
};

const handleSelectCreate = (): void => {
  emits('select-create');
};

const handleSelectStudio = (studio: StudioNavItem): void => {
  if (!studio.isReady) return;
  emits('select-studio', 'music-visual');
};

const handleSelectProject = (projectId: string): void => {
  emits('select-project', projectId);
};

const handleToggleCollapse = (): void => {
  emits('toggle-collapse');
};

const handleOpenSettings = (): void => {
  emits('open-settings');
};
</script>

<template>
  <aside class="app-sidebar" :class="{ 'app-sidebar--collapsed': props.isCollapsed }" aria-label="工作台导航">
    <div class="app-sidebar__head">
      <div class="app-sidebar__brand" title="返回创作大厅" @click="handleSelectCreate">
        <img :src="prismreelLogo" alt="PrismReel" class="app-sidebar__logo" />
        <span v-if="!props.isCollapsed" class="app-sidebar__brand-name">PrismReel</span>
      </div>

      <div
        class="app-sidebar__fold-btn"
        :title="props.isCollapsed ? '展开侧栏' : '收起侧栏'"
        :aria-label="props.isCollapsed ? '展开侧栏' : '收起侧栏'"
        @click="handleToggleCollapse"
      >
        <panel-left-open v-if="props.isCollapsed" :size="17" :stroke-width="1.75" />
        <panel-left-close v-else :size="17" :stroke-width="1.75" />
      </div>
    </div>

    <div class="app-sidebar__primary-wrap">
      <div
        class="app-sidebar__primary-item"
        :class="{ 'app-sidebar__primary-item--active': isCreateActive }"
        :title="props.isCollapsed ? '创作' : undefined"
        @click="handleSelectCreate"
      >
        <span class="app-sidebar__icon">
          <compass :size="18" :stroke-width="1.85" />
        </span>
        <span v-if="!props.isCollapsed" class="app-sidebar__label">创作</span>
      </div>
    </div>

    <nav class="app-sidebar__nav">
      <section class="app-sidebar__group" aria-label="场景工坊">
        <h2 v-if="!props.isCollapsed" class="app-sidebar__group-title">场景</h2>
        <div
          v-for="studio in props.studioList"
          :key="studio.id"
          class="app-sidebar__item"
          :class="{
            'app-sidebar__item--active': isStudioActive(studio.id),
            'app-sidebar__item--soon': !studio.isReady,
          }"
          :aria-disabled="!studio.isReady"
          :title="props.isCollapsed ? studio.label : studio.tooltip"
          @click="handleSelectStudio(studio)"
        >
          <span class="app-sidebar__icon">
            <component :is="studio.icon" :size="18" :stroke-width="1.75" />
          </span>
          <span v-if="!props.isCollapsed" class="app-sidebar__label">{{ studio.label }}</span>
          <span v-if="!props.isCollapsed && studio.badge" class="app-sidebar__badge">{{ studio.badge }}</span>
        </div>
      </section>

      <section v-if="!props.isCollapsed" class="app-sidebar__group app-sidebar__group--recent" aria-label="最近作品">
        <h2 class="app-sidebar__group-title">最近作品</h2>
        <div
          v-if="!props.recentProjectList.length"
          class="app-sidebar__recent-empty"
          role="button"
          tabindex="0"
          @click="emits('select-studio', 'music-visual')"
          @keydown.enter.prevent="emits('select-studio', 'music-visual')"
          @keydown.space.prevent="emits('select-studio', 'music-visual')"
        >
          <base-icon icon="Music" :size="14" aria-hidden="true" />
          <span><strong>暂无最近作品</strong><small>拖入音频开始创作</small></span>
        </div>
        <div
          v-for="project in props.recentProjectList"
          :key="project.id"
          class="app-sidebar__recent-item"
          :class="{ 'app-sidebar__recent-item--active': isProjectActive(project.id) }"
          @click="handleSelectProject(project.id)"
          title="右键删除作品"
          @contextmenu.prevent="emits('delete-project', project.id)"
        >
          <span class="app-sidebar__recent-title">{{ project.title }}</span>
          <span class="app-sidebar__recent-meta u-tabular">{{ project.aspectRatio }}</span>
        </div>
      </section>
    </nav>

    <div class="app-sidebar__footer">
      <div
        class="app-sidebar__foot-item"
        :class="{ 'app-sidebar__foot-item--active': props.isSettingsOpen }"
        :title="props.hasUnreadUpdate ? '设置（有可用新版本）' : '设置'"
        @click="handleOpenSettings"
      >
        <span class="app-sidebar__icon">
          <settings :size="18" :stroke-width="1.75" />
        </span>
        <span v-if="!props.isCollapsed" class="app-sidebar__label">设置</span>
        <span v-if="props.hasUnreadUpdate" class="app-sidebar__update-dot" aria-label="发现新版本" />
      </div>
    </div>
  </aside>
</template>

<style lang="scss" src="./index.scss" scoped></style>
