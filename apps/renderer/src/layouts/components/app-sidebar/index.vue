<template>
  <aside class="app-sidebar" :class="{ 'app-sidebar--collapsed': props.isCollapsed }" aria-label="工作台导航">
    <div class="app-sidebar__head">
      <button type="button" class="app-sidebar__brand" title="返回创作大厅" @click="handleSelectCreate">
        <img :src="prismreelLogo" alt="PrismReel" class="app-sidebar__logo" />
        <span v-if="!props.isCollapsed" class="app-sidebar__brand-name">PrismReel</span>
      </button>

      <button
        type="button"
        class="app-sidebar__fold-btn"
        :title="props.isCollapsed ? '展开侧栏' : '收起侧栏'"
        :aria-label="props.isCollapsed ? '展开侧栏' : '收起侧栏'"
        @click="handleToggleCollapse"
      >
        <panel-left-open v-if="props.isCollapsed" :size="17" :stroke-width="1.75" />
        <panel-left-close v-else :size="17" :stroke-width="1.75" />
      </button>
    </div>

    <div class="app-sidebar__primary-wrap">
      <button
        type="button"
        class="app-sidebar__primary-item"
        :class="{ 'app-sidebar__primary-item--active': isCreateActive }"
        :title="props.isCollapsed ? '创作' : undefined"
        :aria-current="isCreateActive ? 'page' : undefined"
        @click="handleSelectCreate"
      >
        <span class="app-sidebar__icon">
          <compass :size="18" :stroke-width="1.85" />
        </span>
        <span v-if="!props.isCollapsed" class="app-sidebar__label">创作</span>
      </button>
    </div>

    <nav class="app-sidebar__nav">
      <section class="app-sidebar__group" aria-label="场景工坊">
        <h2 v-if="!props.isCollapsed" class="app-sidebar__group-title">场景</h2>
        <button
          v-for="studio in props.studioList"
          :key="studio.id"
          type="button"
          class="app-sidebar__item"
          :class="{
            'app-sidebar__item--active': isStudioActive(studio.id),
            'app-sidebar__item--soon': !studio.isReady,
          }"
          :aria-current="isStudioActive(studio.id) ? 'page' : undefined"
          :disabled="!studio.isReady"
          :title="props.isCollapsed ? studio.label : studio.tooltip"
          @click="handleSelectStudio(studio)"
        >
          <span class="app-sidebar__icon">
            <component :is="studio.icon" :size="18" :stroke-width="1.75" />
          </span>
          <span v-if="!props.isCollapsed" class="app-sidebar__label">{{ studio.label }}</span>
          <span v-if="!props.isCollapsed && studio.badge" class="app-sidebar__badge">{{ studio.badge }}</span>
        </button>
      </section>

      <section
        v-if="!props.isCollapsed && props.recentProjectList.length > 0"
        class="app-sidebar__group app-sidebar__group--recent"
        aria-label="最近作品"
      >
        <h2 class="app-sidebar__group-title">最近作品</h2>
        <div
          v-for="project in props.recentProjectList"
          :key="project.id"
          class="app-sidebar__recent-row"
          :data-open="menu?.id === project.id"
          @contextmenu.prevent="openMenu($event, project.id)"
        >
          <button
            type="button"
            class="app-sidebar__recent-item"
            :aria-current="isProjectActive(project.id) ? 'page' : undefined"
            :class="{ 'app-sidebar__recent-item--active': isProjectActive(project.id) }"
            @click="handleSelectProject(project.id)"
          >
            <span class="app-sidebar__recent-title">{{ project.title }}</span>
            <span class="app-sidebar__recent-meta u-tabular">{{ project.aspectRatio }}</span>
          </button>
          <button
            class="app-sidebar__more"
            type="button"
            :aria-label="'更多操作 ' + project.title"
            aria-haspopup="menu"
            :aria-expanded="menu?.id === project.id"
            @click.stop="openMenu($event, project.id)"
          >
            <more-horizontal :size="16" />
          </button>
        </div>
      </section>
    </nav>

    <teleport to="body"
      ><div v-if="menu" role="menu" class="app-sidebar__menu" :style="{ top: menu.top + 'px', left: menu.left + 'px' }">
        <button type="button" role="menuitem" ref="menuButton" @click.stop="handleRemoveSelected">
          <trash2 :size="15" />删除作品
        </button>
      </div></teleport
    >
    <div class="app-sidebar__footer">
      <button
        type="button"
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
      </button>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { MoreHorizontal, Trash2, Compass, PanelLeftClose, PanelLeftOpen, Settings } from '@lucide/vue';

import prismreelLogo from '@/assets/images/prismreel.svg';
import type { ActiveViewTarget, RecentProjectItem, StudioNavItem } from '@/types';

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
   * 展开或收起导航
   */
  'toggle-collapse': [];
  /**
   * 打开设置中心
   */
  'open-settings': [];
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
const menu = ref<{ id: string; left: number; top: number }>();
const menuButton = useTemplateRef<HTMLButtonElement>('menuButton');
let trigger: HTMLElement | undefined;
const closeMenu = (focus = false) => {
  menu.value = undefined;
  if (focus) trigger?.focus();
};
const openMenu = (event: MouseEvent, id: string) => {
  if (menu.value?.id === id && event.type === 'click') {
    closeMenu(true);
    return;
  }
  const current = event.currentTarget as HTMLElement;
  trigger = current.querySelector<HTMLElement>('.app-sidebar__more') ?? current;
  const rect = trigger.getBoundingClientRect();
  menu.value = {
    id,
    left: Math.max(8, Math.min(window.innerWidth - 158, rect.right - 144)),
    top: Math.min(window.innerHeight - 60, rect.bottom + 4),
  };
  void nextTick(() => menuButton.value?.focus());
};
const dismiss = (event: Event) => {
  if (event.target instanceof Element && !event.target.closest('.app-sidebar__menu,.app-sidebar__more')) closeMenu();
};
const escape = (event: KeyboardEvent) => {
  if (menu.value && event.key === 'Escape') {
    event.preventDefault();
    closeMenu(true);
  }
};
const handleRemoveSelected = () => {
  const id = menu.value?.id;
  closeMenu();
  if (id) emits('delete-project', id);
};
onMounted(() => {
  document.addEventListener('pointerdown', dismiss, true);
  document.addEventListener('focusin', dismiss);
  document.addEventListener('keydown', escape);
  window.addEventListener('resize', dismiss);
  document.addEventListener('scroll', dismiss, true);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', dismiss, true);
  document.removeEventListener('focusin', dismiss);
  document.removeEventListener('keydown', escape);
  window.removeEventListener('resize', dismiss);
  document.removeEventListener('scroll', dismiss, true);
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
