<script setup lang="ts">
import { ArrowRight, ChevronRight, Sparkles } from '@lucide/vue';

import type { StudioCardItem, StudioId } from '@/layouts/types';

type GalleryFilterId = 'all' | StudioId;

interface Props {
  /**
   * 上半区四席场景工坊横卡数据
   */
  studioCardList: readonly StudioCardItem[];
}

interface Emits {
  (e: 'enter-studio', studioId: 'music-visual'): void;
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
</script>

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
        <div class="create-hub__tabs" role="tablist" aria-label="按场景筛选灵感">
          <button
            v-for="tab in filterTabs"
            :key="tab.id"
            type="button"
            role="tab"
            class="create-hub__tab"
            :class="{ 'create-hub__tab--active': activeFilter === tab.id }"
            :aria-selected="activeFilter === tab.id"
            @click="handleSelectFilter(tab.id)"
          >
            {{ tab.label }}
          </button>
        </div>

        <span class="create-hub__gallery-meta">本地创作工坊</span>
      </div>

      <!-- 音乐视效 · 旗舰灵感分组 -->
      <div v-if="showMusicSection" class="create-hub__section">
        <div class="create-hub__section-head">
          <div class="create-hub__section-title-group">
            <h2 class="create-hub__section-title">音乐视效</h2>
            <span class="create-hub__section-sub">使用自有素材开启原创舞台</span>
          </div>

          <button type="button" class="create-hub__section-link" @click="handleEnterMusicStudio">
            <span>进入工坊原创</span>
            <arrow-right :size="14" :stroke-width="1.9" />
          </button>
        </div>

        <div class="create-hub__grid">
          <!-- 原创入口，内置场景将由后续场景列表提供。 -->
          <button type="button" class="demo-custom-card" @click="handleEnterMusicStudio">
            <div class="demo-custom-card__media">
              <span class="demo-custom-card__icon">
                <sparkles :size="20" :stroke-width="1.75" />
              </span>
              <span class="demo-custom-card__prompt">用一句话原创专属视效</span>
              <span class="demo-custom-card__hint">氛围色板 · 声场 · 封面排版</span>
            </div>

            <div class="demo-card__info">
              <div class="demo-card__title-row">
                <span class="demo-card__title">自定义原创舞台</span>
                <span class="demo-card__medium">AI 导演</span>
              </div>
              <p class="demo-card__desc">拖入音频与参考图，预览并精调你的舞台</p>
            </div>
          </button>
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
            <button type="button" class="planned-preview__primary-btn" @click="handleEnterMusicStudio">
              <span>先体验音乐视效</span>
              <arrow-right :size="14" :stroke-width="1.9" />
            </button>
            <button type="button" class="planned-preview__ghost-btn" @click="handleSelectFilter('all')">
              回到全部精选
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style lang="scss" src="./index.scss" scoped></style>
