<template>
  <div v-if="props.items.length > 0" class="director-trace">
    <button
      type="button"
      v-if="props.items.length > 4"
      class="director-trace__toggle"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <base-icon icon="Terminal" :size="13.5" class="director-trace__icon" aria-hidden="true" />
      <span class="u-tabular">执行了 {{ props.items.length }} 项导演任务</span>
      <base-icon :icon="expanded ? 'ChevronDown' : 'ChevronRight'" :size="12" aria-hidden="true" />
    </button>

    <ul v-if="props.items.length <= 4 || expanded" class="director-trace__items" aria-label="导演执行记录">
      <li
        v-for="(item, index) in props.items"
        :key="`${item.tool}-${index}`"
        class="director-trace__item"
        :class="`director-trace__item--${item.tool === 'inspect_stage' && item.status === 'skipped' ? 'read' : item.status}`"
      >
        <span class="director-trace__icon" aria-hidden="true">
          <base-loading v-if="item.status === 'running'" :size="12" />
          <base-icon v-else :icon="resolveItemIcon(item)" :size="13.5" :stroke-width="1.8" />
        </span>
        <span class="director-trace__label">{{ item.label }}</span>
        <span v-if="item.detail" class="director-trace__detail u-tabular">{{ item.detail }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import type { DirectorActionTraceRow, LucideIconName } from '@/types';

interface Props {
  /**
   * 与本条导演回复绑定的有序宿主动作执行轨迹
   */
  items: readonly DirectorActionTraceRow[];
}

const props = defineProps<Props>();
const expanded = ref(false);

const resolveItemIcon = (item: DirectorActionTraceRow): LucideIconName => {
  if (item.icon) return item.icon;
  if (item.status === 'failed' || item.status === 'rejected') return 'CircleAlert';
  if (item.tool === 'inspect_stage') return 'Search';
  if (item.status === 'skipped') return 'Info';
  if (item.tool.includes('image') || item.tool.includes('compress')) return 'Image';
  if (item.tool.includes('search') || item.tool.includes('asset')) return 'Search';
  if (item.tool.includes('storyboard')) return 'Clapperboard';
  if (item.tool.includes('safe_area')) return 'Shield';
  if (item.tool.includes('verify') || item.tool.includes('pipeline') || item.tool.includes('command')) {
    return 'Terminal';
  }
  if (item.tool.includes('tune') || item.tool.includes('rhythm') || item.tool.includes('post_fx')) {
    return 'SlidersHorizontal';
  }
  return 'Pencil';
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
