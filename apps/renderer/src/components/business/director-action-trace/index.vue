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
        v-for="({ item, status, summary }, index) in rows"
        :key="`${item.tool}-${index}`"
        class="director-trace__item"
        :class="`director-trace__item--${status}`"
      >
        <span class="director-trace__icon" aria-hidden="true">
          <base-loading v-if="item.status === 'running'" :size="12" />
          <base-icon
            v-else
            :icon="status === 'recovered' ? 'Info' : resolveItemIcon(item)"
            :size="13.5"
            :stroke-width="1.8"
          />
        </span>
        <span class="director-trace__label">{{ item.label }}</span>
        <details v-if="summary && item.detail" class="director-trace__diagnostic">
          <summary>{{ summary }}</summary>
          <div class="director-trace__detail director-trace__detail--multiline">{{ item.detail }}</div>
        </details>
        <span
          v-else-if="item.detail"
          class="director-trace__detail u-tabular"
          :class="{
            'director-trace__detail--multiline': status === 'failed' || status === 'rejected',
          }"
          :title="item.detail"
          >{{ item.detail }}</span
        >
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { describeTraceRows } from './trace-display';
import type { DirectorActionTraceRow, LucideIconName } from '@/types';

interface Props {
  /**
   * 与本条导演回复绑定的有序宿主动作执行轨迹
   */
  items: readonly DirectorActionTraceRow[];
}

const props = defineProps<Props>();
const expanded = ref(false);
const rows = computed(() => describeTraceRows(props.items));

const resolveItemIcon = (item: DirectorActionTraceRow): LucideIconName => {
  if (item.icon) return item.icon;
  if (item.status === 'failed' || item.status === 'rejected') return 'CircleAlert';
  if (item.tool === 'web_search') return 'Globe';
  if (item.tool === 'inspect_stage') return item.label.includes('歌词') ? 'FileText' : 'Search';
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
