<template>
  <div class="create-hub">
    <!-- 上半区：四席左图右文场景工坊横卡 -->
    <section class="create-hub__studios" aria-label="创作场景工坊">
      <button
        v-for="card in props.studioCardList"
        :key="card.id"
        type="button"
        class="studio-card"
        :class="{
          'studio-card--ready': card.isReady,
          'studio-card--selected': activeFilter === card.id,
        }"
        @click="handleClickStudioCard(card)"
      >
        <div class="studio-card__thumb">
          <img :src="card.cover" :alt="card.title" class="studio-card__img" />
        </div>

        <div class="studio-card__body">
          <div class="studio-card__head">
            <span class="studio-card__title">{{ card.title }}</span>
            <span v-if="card.isReady" class="studio-card__ready-mark" title="主力场景已开放">
              <span class="studio-card__ready-dot" aria-hidden="true" />
              <chevron-right :size="15" :stroke-width="2" class="studio-card__arrow" />
            </span>
            <span v-else class="studio-card__status-tag">{{ card.statusLabel }}</span>
          </div>
          <p class="studio-card__desc">{{ card.description }}</p>
        </div>
      </button>
    </section>

    <!-- 下半区：分类筛选条与精选场景灵感画廊 -->
    <section class="create-hub__gallery" aria-label="精选场景灵感">
      <div class="create-hub__filter-bar">
        <div class="create-hub__tabs" role="tablist" @keydown="handleChoiceKeydown" aria-label="按场景筛选灵感">
          <button
            v-for="tab in filterTabs"
            :key="tab.id"
            type="button"
            role="tab"
            :tabindex="activeFilter === tab.id ? 0 : -1"
            class="create-hub__tab"
            :class="{ 'create-hub__tab--active': activeFilter === tab.id }"
            :aria-selected="activeFilter === tab.id"
            @click="handleSelectFilter(tab.id)"
          >
            {{ tab.label }}
          </button>
        </div>

        <span class="create-hub__gallery-meta">本地 60fps 实时渲染 · 零水印直出</span>
      </div>

      <!-- 音乐视效 · 旗舰灵感分组 -->
      <div v-if="showMusicSection" class="create-hub__section">
        <div class="create-hub__section-head">
          <div class="create-hub__section-title-group">
            <h2 class="create-hub__section-title">音乐视效</h2>
            <span class="create-hub__section-sub">点击预览动态舞台，选好画幅再创作</span>
          </div>

          <button type="button" class="create-hub__section-link" @click="handleEnterMusicStudio">
            <span>进入工坊原创</span>
            <arrow-right :size="14" :stroke-width="1.9" />
          </button>
        </div>

        <div class="create-hub__grid">
          <button
            v-for="(demo, index) in musicDemoList"
            :key="demo.id"
            type="button"
            class="demo-card"
            @click="previewIndex = index"
          >
            <div class="demo-card__media">
              <img :src="demo.cover" :alt="demo.title" class="demo-card__img" />

              <div class="demo-card__overlay">
                <span class="demo-card__ratio u-tabular">{{ demo.aspectRatio }}</span>
                <span class="demo-card__cta">
                  <play :size="12" :stroke-width="2.2" />
                  <span>预览</span>
                </span>
              </div>
            </div>

            <div class="demo-card__info">
              <div class="demo-card__title-row">
                <span class="demo-card__title">{{ demo.title }}</span>
                <span class="demo-card__medium">{{ demo.mediumTag }}</span>
              </div>
              <p class="demo-card__desc">{{ demo.description }}</p>
            </div>
          </button>
          <inspiration-preview
            v-if="previewIndex !== null"
            :items="musicDemoList"
            :initial-index="previewIndex"
            @closed="previewIndex = null"
          />
        </div>
      </div>

      <!-- 规划中工坊的克制预告卡 -->
      <div v-else-if="selectedPlannedStudio" class="planned-preview">
        <div class="planned-preview__media">
          <img :src="selectedPlannedStudio.cover" :alt="selectedPlannedStudio.title" class="planned-preview__img" />
        </div>

        <div class="planned-preview__body">
          <span class="planned-preview__badge">规划中场景</span>
          <h2 class="planned-preview__title">{{ selectedPlannedStudio.title }}</h2>
          <p class="planned-preview__desc">
            {{
              selectedPlannedStudio.description
            }}。该场景的专属渲染内核与内置灵感预设正在筹备中，完成后将直接叠加至本创作大厅。
          </p>

          <div class="planned-preview__actions">
            <base-button size="md" variant="primary" @click="handleEnterMusicStudio">
              <span>先体验音乐视效</span>
              <arrow-right :size="14" :stroke-width="1.9" />
            </base-button>
            <base-button size="md" variant="secondary" @click="handleSelectFilter('all')"> 回到全部精选 </base-button>
          </div>
        </div>
      </div>
    </section>
    <personal-templates v-if="showMusicSection" />
  </div>
</template>

<script setup lang="ts">
import { handleChoiceKeydown } from '@/utils';
import { ArrowRight, ChevronRight, Play } from '@lucide/vue';
import PersonalTemplates from './personal-templates.vue';
import type { GalleryFilterId, InspirationDemoItem, StudioCardItem } from '@/types';

interface Props {
  /**
   * 上半区四席场景工坊横卡数据
   */
  studioCardList: readonly StudioCardItem[];

  /**
   * 下半区内置场景灵感预设列表
   */
  inspirationList: readonly InspirationDemoItem[];
}

interface Emits {
  /**
   * 从创作大厅进入工坊
   */
  'enter-studio': [studioId: 'music-visual'];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();

const activeFilter = ref<GalleryFilterId>('all');

const filterTabs: readonly { id: GalleryFilterId; label: string }[] = [
  { id: 'all', label: '精选' },
  { id: 'music-visual', label: '音乐视效' },
  { id: 'beat-promo', label: '卡点宣发' },
  { id: 'data-motion', label: '数据动态' },
  { id: 'screen-polish', label: '录屏成片' },
];

const musicDemoList = computed(() => {
  return props.inspirationList.filter((item) => item.studioId === 'music-visual');
});

const selectedPlannedStudio = computed(() => {
  const filterId = activeFilter.value;
  if (filterId === 'all' || filterId === 'music-visual') return undefined;
  return props.studioCardList.find((item) => item.id === filterId);
});

const showMusicSection = computed(() => {
  return activeFilter.value === 'all' || activeFilter.value === 'music-visual';
});

const handleSelectFilter = (filterId: GalleryFilterId): void => {
  activeFilter.value = filterId;
};

const handleClickStudioCard = (card: StudioCardItem): void => {
  if (card.isReady && card.id === 'music-visual') {
    emits('enter-studio', 'music-visual');
    return;
  }
  activeFilter.value = card.id;
};

const handleEnterMusicStudio = (): void => {
  emits('enter-studio', 'music-visual');
};

const InspirationPreview = defineAsyncComponent(() => import('./inspiration-preview.vue'));
const previewIndex = ref<number | null>(null);
</script>

<style lang="scss" src="./index.scss" scoped></style>
