<script setup lang="ts">
import { stripLocalPathsFromText } from '@prismreel/shared';
import SettingsDialog from '@/components/business/settings-dialog/index.vue';
import { INSPIRATION_DEMO_LIST, STUDIO_CARD_LIST, STUDIO_NAV_LIST } from '@/data/showcase';
import { createInspirationStage } from '@/data/music-inspirations';
import { useMusicProjects } from '@/stores/modules/music-projects';
import { confirmDialog } from '@/composables/use-confirm';
import AppShell from '@/layouts/index.vue';
import type { ActiveViewTarget, AspectRatio, MusicSessionDraft } from '@/layouts/types';
import { useLayoutStore, useModelStore, useSettingsStore, useThemeStore, useUpdateStore } from '@/stores';
import type { ComposerSubmitPayload } from '@/types';

const route = useRoute();
const router = useRouter();
const layout = useLayoutStore();
const settings = useSettingsStore();
const model = useModelStore();
const theme = useThemeStore();
const update = useUpdateStore();
const projects = useMusicProjects();
const sessions = computed(() => projects.sessions);
const ready = ref(false);
const activeSession = computed(() => sessions.value.find((session) => session.id === route.params.sessionId));

const activeTarget = computed<ActiveViewTarget>(() => {
  if (route.name === 'music-editor' && activeSession.value)
    return { kind: 'project', sessionId: activeSession.value.id };
  if (route.name === 'music-studio') return { kind: 'studio', studioId: 'music-visual' };
  return { kind: 'create' };
});
const label = computed(() => activeSession.value?.title ?? (route.name === 'music-studio' ? '音乐视效' : '创作'));
const meta = computed(() => {
  const session = activeSession.value;
  return session ? '音乐视效 · ' + session.aspectRatio : route.name === 'music-studio' ? '创作预览' : '本地优先';
});

let navigation = 0;
const enterStudio = (): void => {
  navigation++;
  void router.push({ name: 'music-studio' });
};
const enterHub = (): void => {
  navigation++;
  void router.push({ name: 'create-hub' });
};
const openSession = async (id: string) => {
  const request = ++navigation;
  if (activeSession.value?.id === id) return;
  await projects.hydrate(id);
  if (request === navigation && sessions.value.some((item) => item.id === id))
    await router.push({ name: 'music-editor', params: { sessionId: id } });
};
const removeProject = async (id: string) => {
  if (
    !(await confirmDialog({
      title: '删除本地作品',
      message: '工程、对话记录及该工程的素材将一并删除。',
      type: 'danger',
      confirmText: '删除',
    }))
  )
    return;
  try {
    await projects.remove(id);
    if (route.params.sessionId === id) enterHub();
  } catch (error) {
    projects.report(error);
  }
};
const updateSessionAspectRatio = (id: string, aspectRatio: AspectRatio) => projects.replace(id, { aspectRatio });
const saveSessionDraft = (id: string, draft: MusicSessionDraft) => projects.replace(id, { draft });
const createSession = async (payload: ComposerSubmitPayload & { aspectRatio: AspectRatio }) => {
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
const openDemo = async (id: string) => {
  const demo = INSPIRATION_DEMO_LIST.find((item) => item.id === id);
  if (!demo) return;
  const request = ++navigation;
  try {
    const projectId = await projects.create({
      title: demo.title,
      aspectRatio: demo.aspectRatio,
      stage: createInspirationStage(id, demo.title),
      inspirationNote: demo.directorNote,
    });
    if (request === navigation) await router.push({ name: 'music-editor', params: { sessionId: projectId } });
  } catch (error) {
    projects.report(error);
  }
};
onMounted(async () => {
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
  void theme.initTheme();
  void update.initUpdateBridge();
  void model.loadModels().catch(() => {});
  void settings.loadExportDirectory().catch(() => {});
});
onBeforeUnmount(update.disposeUpdateBridge);
</script>

<template>
  <app-shell
    :studio-list="STUDIO_NAV_LIST"
    :recent-project-list="sessions"
    :active-target="activeTarget"
    :context-label="label"
    :context-meta="meta"
    :is-sidebar-collapsed="layout.isSidebarCollapsed"
    :has-unread-update="update.hasUnreadUpdate"
    :is-settings-open="settings.isOpen"
    @select-create="enterHub"
    @select-studio="enterStudio"
    @select-project="(id) => openSession(id).catch(projects.report)"
    @delete-project="removeProject"
    @toggle-sidebar="layout.toggleSidebar"
    @open-settings="settings.openSettings()"
  >
    <router-view v-slot="{ Component, route: page }">
      <component
        v-if="page.name === 'create-hub'"
        :is="Component"
        :studio-card-list="STUDIO_CARD_LIST"
        :inspiration-list="INSPIRATION_DEMO_LIST"
        @open-demo="openDemo"
        @enter-studio="enterStudio"
      />
      <component v-else-if="page.name === 'music-studio'" :is="Component" @submit-prompt="createSession" />
      <component
        v-else-if="ready && activeSession"
        :is="Component"
        :key="activeSession.id"
        :session="activeSession"
        @save-draft="saveSessionDraft"
        @aspect-ratio-change="updateSessionAspectRatio"
      />
    </router-view>
  </app-shell>

  <settings-dialog />
  <base-toast />
  <base-confirm />
</template>
