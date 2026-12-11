<script setup lang="ts">
const props = defineProps<{ content: string; startedAt?: number; durationMs?: number; streaming?: boolean }>();
const clock = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;
const seconds = computed(() =>
  ((props.durationMs ?? Math.max(0, clock.value - (props.startedAt ?? clock.value))) / 1000).toFixed(1)
);
onMounted(() => {
  if (props.streaming)
    timer = setInterval(() => {
      clock.value = Date.now();
    }, 500);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <details v-if="props.content" class="director-reasoning" :open="props.streaming">
    <summary>模型推理 · {{ seconds }} 秒</summary>
    <div class="director-reasoning__content">{{ props.content }}</div>
  </details>
</template>

<style lang="scss" scoped>
.director-reasoning {
  margin-block: 4px 10px;
  font-size: 12px;
  color: var(--text-secondary);

  summary {
    cursor: pointer;
  }

  &__content {
    max-height: 180px;
    padding: 8px 12px;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    border-left: 1px solid var(--border-subtle);
  }
}
</style>
