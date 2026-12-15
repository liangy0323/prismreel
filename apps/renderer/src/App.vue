<template>
  <app-shell
    :studio-list="STUDIO_NAV_LIST"
    :recent-project-list="sessions"
    :active-target="activeTarget"
    :context-label="label"
    :context-meta="meta"
    :is-sidebar-collapsed="isSidebarCollapsed"
    :has-unread-update="hasUnreadUpdate"
    :is-settings-open="isSettingsOpen"
    @select-create="handleEnterHub"
    @select-studio="handleEnterStudio"
    @select-project="(id) => handleOpenSession(id).catch(projects.report)"
    @delete-project="handleRemoveProject"
    @toggle-sidebar="handleToggleSidebar"
    @open-settings="openSettings()"
  >
    <template v-if="route.name === 'music-studio'" #background>
      <studio-aurora />
    </template>
    <router-view v-slot="{ Component, route: page }">
      <component
        v-if="page.name === 'create-hub'"
        :is="Component"
        :studio-card-list="STUDIO_CARD_LIST"
        :inspiration-list="INSPIRATION_DEMO_LIST"
        @enter-studio="handleEnterStudio"
      />
      <component v-else-if="page.name === 'music-studio'" :is="Component" @submit-prompt="handleCreateSession" />
      <component
        v-else-if="ready && activeSession"
        :is="Component"
        :key="activeSession.id"
        :session="activeSession"
        @save-draft="handleSaveSessionDraft"
        @aspect-ratio-change="handleUpdateSessionAspectRatio"
      />
    </router-view>
  </app-shell>

  <export-task-dock :avoid-timeline="route.name === 'music-editor'" />
  <settings-dialog />
  <base-toast />
  <base-confirm />
</template>

<script setup lang="ts">
import { stripLocalPathsFromText } from '@prismreel/shared';
import ExportTaskDock from '@/components/business/export-task-dock/index.vue';
import SettingsDialog from '@/components/business/settings-dialog/index.vue';
import { INSPIRATION_DEMO_LIST, STUDIO_CARD_LIST, STUDIO_NAV_LIST } from '@/data/showcase';
import { confirmDialog, initWindowCloseGuard, toast, useBusyWindowGuard } from '@/composables';
import AppShell from '@/layouts/index.vue';

import {
  useExportTasksStore,
  useLayoutStore,
  useModelStore,
  useMusicProjects,
  useSettingsStore,
  useThemeStore,
  useUpdateStore,
} from '@/stores';
import type { ActiveViewTarget, AspectRatio, ComposerSubmitPayload, MusicSessionDraft } from '@/types';

const StudioAurora = defineAsyncComponent(() => import('@/views/music-studio/aurora/index.vue'));
const route = useRoute();
const router = useRouter();
const layout = useLayoutStore();
const settings = useSettingsStore();
const model = useModelStore();
const theme = useThemeStore();
const update = useUpdateStore();
const exportTasks = useExportTasksStore();
const projects = useMusicProjects();
const { sessions } = storeToRefs(projects);
const { isSidebarCollapsed } = storeToRefs(layout);
const { isOpen: isSettingsOpen } = storeToRefs(settings);
const { hasUnreadUpdate } = storeToRefs(update);
const { toggleSidebar: handleToggleSidebar } = layout;
const { openSettings, loadExportDirectory } = settings;
const { initUpdateBridge, disposeUpdateBridge } = update;
const { initTheme } = theme;
const { loadModels } = model;
const ready = ref(false);
const activeSession = computed(() => sessions.value.find((session) => session.id === route.params.sessionId));

const activeTarget = computed<ActiveViewTarget>(() => {
  if (route.name === 'music-editor' && activeSession.value)
    return { kind: 'project', sessionId: activeSession.value.id };
  if (route.name === 'music-studio') return { kind: 'studio', studioId: 'music-visual' };
  return { kind: 'create' };
});
const label = computed(() => activeSession.value?.title ?? String(route.meta.title ?? '创作'));
const meta = computed(() => {
  const session = activeSession.value;
  return session ? '音乐视效 · ' + session.aspectRatio : route.name === 'music-studio' ? '创作预览' : '本地优先';
});

let navigation = 0;
const handleEnterStudio = (): void => {
  navigation++;
  void router.push({ name: 'music-studio' });
};
const handleEnterHub = (): void => {
  navigation++;
  void router.push({ name: 'create-hub' });
};
// 移除最后一个可用配置后，允许先在设置中补充模型，关闭设置后若仍无可用模型则退回创作大厅。
watch(isSettingsOpen, (open) => {
  if (open || model.hasReadyModel || (route.name !== 'music-editor' && route.name !== 'music-studio')) return;
  navigation++;
  toast.info('暂无可用模型，已返回创作大厅。');
  void router.replace({ name: 'create-hub' });
});

const handleOpenSession = async (id: string) => {
  const request = ++navigation;
  if (activeSession.value?.id === id) return;
  if (!(await model.ensureCreativeModel()) || request !== navigation) return;
  await projects.hydrate(id);
  if (request === navigation && sessions.value.some((item) => item.id === id))
    await router.push({ name: 'music-editor', params: { sessionId: id } });
};
const handleRemoveProject = async (id: string) => {
  const hasPendingExports = exportTasks.hasPendingTasksForProject(id);
  if (
    !(await confirmDialog({
      title: '删除本地作品',
      message: hasPendingExports
        ? '该作品仍有正在进行的导出任务，删除将同时取消导出，并一并清除工程、对话记录与素材。'
        : '工程、对话记录及该工程的素材将一并删除。',
      type: 'danger',
      confirmText: '删除',
    }))
  )
    return;
  try {
    await exportTasks.cancelTasksForProject(id);
    await projects.remove(id);
    if (route.params.sessionId === id) handleEnterHub();
  } catch (error) {
    projects.report(error);
  }
};
const handleUpdateSessionAspectRatio = (id: string, aspectRatio: AspectRatio) => projects.replace(id, { aspectRatio });
const handleSaveSessionDraft = (id: string, draft: MusicSessionDraft) => projects.replace(id, { draft });
const handleCreateSession = async (payload: ComposerSubmitPayload & { aspectRatio: AspectRatio }) => {
  const request = ++navigation;
  try {
    const clean = stripLocalPathsFromText(payload.prompt) || '音乐视效';
    const title = clean.length > 18 ? clean.slice(0, 18) + '…' : clean;
    const id = await projects.create(
      { title, prompt: payload.prompt, aspectRatio: payload.aspectRatio, modelId: payload.modelId },
      payload.attachments
    );
    if (request === navigation) await router.push({ name: 'music-editor', params: { sessionId: id } });
  } catch (error) {
    projects.report(error);
  }
};
useBusyWindowGuard('global-export', () => (exportTasks.hasActiveTasks ? 'export' : null));

let disposeCloseGuard: (() => void) | undefined;
onMounted(async () => {
  disposeCloseGuard = initWindowCloseGuard();
  try {
    await projects.init();
    if (route.name === 'music-editor') {
      if (activeSession.value) await projects.hydrate(activeSession.value.id);
      else await router.replace({ name: 'music-studio' });
    }
  } catch (error) {
    projects.report(error);
  }
  ready.value = true;
  void initTheme();
  void initUpdateBridge();
  void loadModels().catch(() => {});
  void loadExportDirectory().catch(() => {});
});
onBeforeUnmount(() => {
  disposeCloseGuard?.();
  disposeUpdateBridge();
});
</script>
