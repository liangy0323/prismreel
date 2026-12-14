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
          'studio-card--selected': !card.isReady && activeTab === card.id,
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

    <!-- 下半区：四席场景 Tab 与精选灵感画廊 -->
    <section class="create-hub__gallery" aria-label="精选场景灵感">
      <div class="create-hub__filter-bar">
        <div class="create-hub__tabs" role="tablist" @keydown="handleChoiceKeydown" aria-label="切换创作场景">
          <button
            v-for="tab in props.studioCardList"
            :key="tab.id"
            type="button"
            role="tab"
            :tabindex="activeTab === tab.id ? 0 : -1"
            class="create-hub__tab"
            :class="{ 'create-hub__tab--active': activeTab === tab.id }"
            :aria-selected="activeTab === tab.id"
            @click="handleSelectTab(tab.id)"
          >
            {{ tab.title }}
          </button>
        </div>
      </div>

      <!-- 当前场景主副标题与内容区 -->
      <div class="create-hub__section">
        <div class="create-hub__section-head">
          <div class="create-hub__section-title-group">
            <h2 class="create-hub__section-title">{{ activeStudio.title }}</h2>
            <span class="create-hub__section-sub">{{ activeStudioSubtitle }}</span>
          </div>

          <button
            v-if="activeStudio.isReady"
            type="button"
            class="create-hub__section-link"
            @click="handleEnterMusicStudio"
          >
            <span>进入工坊原创</span>
            <arrow-right :size="14" :stroke-width="1.9" />
          </button>
        </div>

        <!-- 音乐视效 · 分区展示（8 席动态舞台 + 16 席电影原画灵感，卡片保持零标签纯粹画廊感） -->
        <div v-if="activeStudio.isReady" class="create-hub__groups">
          <div v-for="group in galleryGroups" :key="group.id" class="create-hub__group">
            <div class="create-hub__group-head">
              <h3 class="create-hub__group-title">{{ group.title }}</h3>
              <span class="create-hub__group-sub">{{ group.subtitle }}</span>
            </div>

            <div class="create-hub__grid">
              <article
                v-for="(demo, index) in group.items"
                :key="demo.id"
                role="button"
                tabindex="0"
                class="demo-card"
                @click="previewIndex = group.offset + index"
                @keydown.enter.prevent="previewIndex = group.offset + index"
                @keydown.space.prevent="previewIndex = group.offset + index"
              >
                <div class="demo-card__media">
                  <img
                    :src="demo.cover"
                    :style="{ objectPosition: getArtworkPosition(demo, 16 / 9) }"
                    alt=""
                    class="demo-card__img"
                    :loading="group.offset + index < 8 ? 'eager' : 'lazy'"
                    decoding="async"
                  />

                  <div class="demo-card__overlay">
                    <span class="demo-card__ratio u-tabular">{{ demo.mediumTag }}</span>
                    <span class="demo-card__cta">
                      <span>{{ demo.kind === 'stage' ? '预览舞台' : '查看灵感' }}</span>
                    </span>
                  </div>
                </div>

                <div class="demo-card__info">
                  <h4 class="demo-card__title">{{ demo.title }}</h4>
                  <p class="demo-card__desc">{{ demo.description }}</p>
                </div>
              </article>
            </div>
          </div>

          <inspiration-preview
            v-if="previewIndex !== null"
            :items="orderedMusicDemoList"
            :initial-index="previewIndex"
            @closed="previewIndex = null"
          />
        </div>

        <!-- 其余场景空占位 -->
        <div v-else class="create-hub__empty-panel">
          <base-empty
            variant="template"
            size="md"
            :title="`暂无${activeStudio.title}灵感`"
            description="该场景的灵感预设正在筹备中，可以先去音乐视效挑选舞台体验创作。"
          >
            <base-button size="sm" variant="secondary" @click="handleSelectTab('music-visual')">
              回到音乐视效
            </base-button>
          </base-empty>
        </div>
      </div>
    </section>
    <personal-templates v-if="activeStudio.isReady" />
  </div>
</template>

<script setup lang="ts">
import { handleChoiceKeydown } from '@/utils';
import { getArtworkPosition } from '@/data/music-inspirations';
import { ArrowRight, ChevronRight } from '@lucide/vue';
import PersonalTemplates from './personal-templates.vue';
import type { InspirationDemoItem, StudioCardItem } from '@/types';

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

const STUDIO_SECTION_SUBTITLES: Readonly<Record<StudioCardItem['id'], string>> = {
  'music-visual': '打造属于你的音乐视听感受，让旋律长出画面',
  'beat-promo': '重拍卡点与大字快闪，把节奏做成高燃宣发',
  'data-motion': '让数字流畅生长，把数据演成动态视觉叙事',
  'screen-polish': '自动跟焦与丝滑运镜，让演示自带成片质感',
};

const activeTab = ref<StudioCardItem['id']>('music-visual');
const activeStudio = computed(
  () => props.studioCardList.find((card) => card.id === activeTab.value) ?? props.studioCardList[0]!
);
const activeStudioSubtitle = computed(
  () => STUDIO_SECTION_SUBTITLES[activeStudio.value.id] ?? activeStudio.value.description
);
const musicDemoList = computed(() => props.inspirationList.filter((item) => item.studioId === 'music-visual'));
const stageDemoList = computed(() => musicDemoList.value.filter((item) => item.kind === 'stage'));
const artworkDemoList = computed(() => musicDemoList.value.filter((item) => item.kind === 'artwork'));
const orderedMusicDemoList = computed(() => [...stageDemoList.value, ...artworkDemoList.value]);

const galleryGroups = computed(() =>
  [
    {
      id: 'stage' as const,
      title: '动态舞台',
      subtitle: '实时音频驱动 · 3D 与光影原生渲染',
      offset: 0,
      items: stageDemoList.value,
    },
    {
      id: 'artwork' as const,
      title: '电影原画灵感',
      subtitle: '支持替换本地主角图 · 由 AI 导演现场编排运镜与光效',
      offset: stageDemoList.value.length,
      items: artworkDemoList.value,
    },
  ].filter((group) => group.items.length > 0)
);

const handleSelectTab = (studioId: StudioCardItem['id']): void => {
  activeTab.value = studioId;
};

const handleClickStudioCard = (card: StudioCardItem): void => {
  if (card.isReady && card.id === 'music-visual') {
    emits('enter-studio', 'music-visual');
    return;
  }
  activeTab.value = card.id;
};

const handleEnterMusicStudio = (): void => {
  emits('enter-studio', 'music-visual');
};

const InspirationPreview = defineAsyncComponent(() => import('./inspiration-preview.vue'));
const previewIndex = ref<number | null>(null);
</script>

<style lang="scss" src="./index.scss" scoped></style>
