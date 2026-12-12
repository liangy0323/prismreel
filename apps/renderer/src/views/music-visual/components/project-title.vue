<template>
  <div class="project-title">
    <input
      v-if="editing"
      ref="field"
      v-model="draft"
      class="project-title__field"
      aria-label="工程名称"
      maxlength="512"
      @blur="handleFinish()"
      @keydown="handleKeydown"
    />
    <button
      v-else
      ref="trigger"
      type="button"
      class="project-title__trigger"
      :title="title + ' · 点击重命名'"
      :aria-label="'重命名工程 ' + title"
      @click="handleEdit"
    >
      <span class="project-title__name">{{ title }}</span>
      <pencil :size="12" aria-hidden="true" />
    </button>
    <div v-if="props.isLocal" class="project-title__status" role="status">
      <button
        v-if="props.error"
        type="button"
        class="project-title__retry"
        :title="props.error"
        :aria-label="'保存失败，点击重试。' + props.error"
        @click="emits('retry')"
      >
        <rotate-cw :size="12" aria-hidden="true" />
        保存失败，重试
      </button>
      <template v-else-if="props.saving">
        <base-loading :size="12" />
        保存中…
      </template>
      <template v-else>
        <check :size="13" aria-hidden="true" />
        已保存
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Check, Pencil, RotateCw } from '@lucide/vue';

const title = defineModel<string>({ required: true });

interface Props {
  /**
   * 是否有待落盘的修改
   */
  saving: boolean;
  /**
   * 保存失败的具体原因
   */
  error: string;
  /**
   * 仅在桌面端接入本地工程存储后展示保存状态
   */
  isLocal: boolean;
}
const props = defineProps<Props>();

interface Emits {
  /**
   * 再次写入当前工程
   */
  retry: [];
}
const emits = defineEmits<Emits>();

const editing = ref(false);
const draft = ref('');
const field = useTemplateRef<HTMLInputElement>('field');
const trigger = useTemplateRef<HTMLButtonElement>('trigger');

const handleEdit = async () => {
  draft.value = title.value;
  editing.value = true;
  await nextTick();
  field.value?.select();
};
const handleFinish = (cancel = false) => {
  if (!editing.value) return;
  editing.value = false;
  const value = draft.value.trim();
  if (!cancel && value) title.value = value;
};
const handleKeydown = async (event: KeyboardEvent) => {
  if (event.isComposing || (event.key !== 'Escape' && event.key !== 'Enter')) return;
  event.preventDefault();
  handleFinish(event.key === 'Escape');
  await nextTick();
  trigger.value?.focus();
};
</script>

<style lang="scss" src="./project-title.scss" scoped></style>
