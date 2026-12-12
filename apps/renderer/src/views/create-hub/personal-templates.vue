<template>
  <section v-if="projects.templates.length" class="personal-templates" aria-label="个人模板">
    <h2>个人模板</h2>
    <div class="personal-templates__grid">
      <div v-for="item in projects.templates" :key="item.id" class="personal-templates__row">
        <span class="personal-templates__name" :title="item.title">{{ item.title }}</span>
        <base-button size="xs" :disabled="!!pending" @click="apply(item.id)">使用模板</base-button>
        <base-button
          size="xs"
          variant="ghost"
          :disabled="!!pending"
          :aria-label="'删除模板 ' + item.title"
          @click="remove(item)"
          >删除</base-button
        >
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { confirmDialog } from '@/composables';
import { useMusicProjects } from '@/stores/modules/music-projects';
import type { MusicTemplateSummary } from '@prismreel/shared';

const projects = useMusicProjects();
const router = useRouter();
const pending = ref<string | null>(null);

const apply = async (id: string): Promise<void> => {
  if (pending.value) return;
  pending.value = id;
  try {
    const sessionId = await projects.applyTemplate(id);
    if (sessionId) await router.push({ name: 'music-editor', params: { sessionId } });
  } catch (error) {
    projects.report(error);
  } finally {
    pending.value = null;
  }
};

const remove = async (template: MusicTemplateSummary): Promise<void> => {
  if (pending.value) return;
  const confirmed = await confirmDialog({
    title: '删除个人模板',
    message: '删除「' + template.title + '」及其模板素材副本？',
    type: 'danger',
    confirmText: '删除',
  });
  if (!confirmed) return;
  pending.value = template.id;
  try {
    await projects.deleteTemplate(template.id);
  } catch (error) {
    projects.report(error);
  } finally {
    pending.value = null;
  }
};
</script>

<style lang="scss" scoped>
.personal-templates {
  display: grid;
  gap: 12px;
  h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }
  &__grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 10px;
  }
  &__row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 12px;
    border: 1px solid var(--border-subtle);
    border-radius: 10px;
  }
  &__name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
