<template>
  <base-button variant="ghost" size="sm" aria-label="存为个人模板" @click="handleStart">存为模板</base-button>
  <base-dialog v-model="open" title="存为个人模板" :width="420" align-center>
    <form id="save-music-template" @submit.prevent="handleSubmit">
      <label for="music-template-title">模板名称</label>
      <base-input id="music-template-title" v-model="name" maxlength="512" placeholder="输入模板名称" />
    </form>
    <template #footer>
      <base-button variant="secondary" :disabled="pending" @click="open = false">取消</base-button>
      <base-button
        variant="primary"
        form="save-music-template"
        type="submit"
        :loading="pending"
        :disabled="!name.trim()"
        >保存</base-button
      >
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import { toast } from '@/composables';
import { useMusicProjects } from '@/stores/modules/music-projects';

interface Props {
  /**
   * 模板来源工程标识
   */
  projectId: string;
  /**
   * 模板默认名称
   */
  title: string;
  /**
   * 保存模板前提交当前编辑
   */
  flushEdits: () => Promise<void>;
}

const props = defineProps<Props>();
const projects = useMusicProjects();
const open = ref(false);
const name = ref('');
const pending = ref(false);

const handleStart = (): void => {
  name.value = props.title;
  open.value = true;
};

const handleSubmit = async (): Promise<void> => {
  if (pending.value || !name.value.trim()) return;
  pending.value = true;
  try {
    await props.flushEdits();
    await projects.saveTemplate(props.projectId, name.value.trim());
    open.value = false;
    toast.success('已保存到个人模板');
  } catch (error) {
    projects.report(error);
  } finally {
    pending.value = false;
  }
};
</script>
