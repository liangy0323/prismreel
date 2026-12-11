<script setup lang="ts">
import SettingsDialog from '@/components/business/settings-dialog/index.vue';
import { STUDIO_CARD_LIST, STUDIO_NAV_LIST } from '@/data/showcase';
import AppShell from '@/layouts/index.vue';
import type { ActiveViewTarget, AspectRatio, MusicSessionDraft, WorkspaceSession } from '@/layouts/types';
import { useLayoutStore, useModelStore, useSettingsStore, useThemeStore, useUpdateStore } from '@/stores';
import type { ComposerSubmitPayload } from '@/types';

const route = useRoute();
const router = useRouter();
const layout = useLayoutStore();
const settings = useSettingsStore();
const model = useModelStore();
const theme = useThemeStore();
const update = useUpdateStore();
const sessions = shallowRef<WorkspaceSession[]>([]);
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

const enterStudio = (): void => {
  void router.push({ name: 'music-studio' });
};
const enterHub = (): void => {
  void router.push({ name: 'create-hub' });
};
const openSession = (id: string): void => {
  void router.push({ name: 'music-editor', params: { sessionId: id } });
};

const updateSessionAspectRatio = (id: string, aspectRatio: AspectRatio): void => {
  const current = sessions.value.find((session) => session.id === id);
  if (current && current.aspectRatio !== aspectRatio) {
    sessions.value = sessions.value.map((session) => (session.id === id ? { ...session, aspectRatio } : session));
  }
};

const saveSessionDraft = (id: string, draft: MusicSessionDraft): void => {
  sessions.value = sessions.value.map((session) => (session.id === id ? { ...session, draft } : session));
};

const createSession = (payload: ComposerSubmitPayload & { aspectRatio: AspectRatio }): void => {
  const id = crypto.randomUUID();
  const title = payload.prompt.length > 18 ? payload.prompt.slice(0, 18) + '…' : payload.prompt;
  sessions.value = [
    {
      id,
      title,
      sourceLabel: '当前会话',
      studioLabel: '音乐视效',
      aspectRatio: payload.aspectRatio,
      durationLabel: '00:00',
      prompt: payload.prompt,
      modelId: payload.modelId,
      attachments: payload.attachments,
    },
    ...sessions.value,
  ];
  openSession(id);
};

watchEffect(() => {
  if (route.name === 'music-editor' && !activeSession.value) void router.replace({ name: 'music-studio' });
});
onMounted(() => {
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
    @select-project="openSession"
    @toggle-sidebar="layout.toggleSidebar"
    @open-settings="settings.openSettings()"
  >
    <router-view v-slot="{ Component, route: page }">
      <component
        v-if="page.name === 'create-hub'"
        :is="Component"
        :studio-card-list="STUDIO_CARD_LIST"
        @enter-studio="enterStudio"
      />
      <component v-else-if="page.name === 'music-studio'" :is="Component" @submit-prompt="createSession" />
      <component
        v-else-if="activeSession"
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
