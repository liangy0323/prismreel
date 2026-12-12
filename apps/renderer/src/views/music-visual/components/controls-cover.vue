<template>
  <div class="controls-cover">
    <input
      ref="coverUploadRef"
      type="file"
      accept="image/png,image/jpeg,image/webp"
      hidden
      @change="handleCoverFileChange"
    />

    <div class="controls-cover__head">
      <div class="controls-cover__title-wrap">
        <span class="controls-cover__title">智能封面与 AI 择位</span>
        <span class="controls-cover__pill" :class="{ 'controls-cover__pill--muted': !props.cover.enabled }">
          {{ props.cover.enabled ? coverSourceLabel : '未开启' }}
        </span>
      </div>

      <base-switch
        :model-value="props.cover.enabled"
        aria-label="开关智能封面"
        @update:model-value="$event ? emits('enable-smart-cover') : emits('disable-cover')"
      />
    </div>

    <div v-if="!props.cover.enabled" class="controls-cover__gate">
      <p class="controls-cover__gate-desc">
        完整保留当前背景光影。开启后自动执行 检索内嵌封面、同目录封面和 CC 意境图，由 AI
        感知暗区与安全区智能择位叠加前景封面或旋转黑胶封套。
      </p>
      <base-button variant="primary" size="sm" :loading="props.isResolvingCover" @click="emits('enable-smart-cover')">
        <base-icon v-if="!props.isResolvingCover" icon="Sparkles" :size="13" aria-hidden="true" />
        <span>{{ props.isResolvingCover ? '正在寻图与 AI 择位…' : '开启智能封面 · AI 择位' }}</span>
      </base-button>
      <base-button size="xs" variant="secondary" @click="handleTriggerUpload">上传本地封面</base-button>
    </div>

    <template v-else>
      <!-- 封面摘要与快捷操作 -->
      <div class="controls-cover__summary">
        <img :src="props.cover.dataUrl" :alt="props.cover.title" class="controls-cover__thumb" />

        <div class="controls-cover__meta">
          <div class="controls-cover__meta-top">
            <span class="controls-cover__mode-tag">
              {{ props.cover.placementMode === 'auto-ai' ? 'AI 智能择位' : '手动锚点' }}
            </span>
            <span v-if="props.isResolvingCover" class="controls-cover__loading">
              <base-loading :size="11" />
              <span>刷新中…</span>
            </span>
          </div>
          <p class="controls-cover__reason">{{ props.cover.reason }}</p>
        </div>
      </div>

      <div class="controls-cover__quick-actions">
        <base-button
          variant="secondary"
          size="xs"
          :disabled="props.isResolvingCover"
          @click="emits('recompute-cover-placement')"
        >
          <base-icon icon="Crosshair" :size="12" aria-hidden="true" />
          <span>AI 重选位置</span>
        </base-button>
        <base-button variant="secondary" size="xs" @click="handleTriggerUpload">
          <base-icon icon="Upload" :size="12" aria-hidden="true" />
          <span>本地换图</span>
        </base-button>
        <base-button variant="secondary" size="xs" @click="emits('apply-cover-palette')">
          <base-icon icon="Palette" :size="12" aria-hidden="true" />
          <span>同步配色</span>
        </base-button>
      </div>

      <!-- 3 种融合形态 -->
      <div class="controls-cover__group">
        <span class="controls-cover__label">前景融合形态</span>
        <div class="controls-cover__style-grid" role="radiogroup" aria-label="智能封面形态">
          <div
            v-for="item in COVER_STYLE_PRESETS"
            :key="item.id"
            role="radio"
            tabindex="0"
            class="controls-cover__style-card"
            :class="{ 'controls-cover__style-card--active': props.cover.style === item.id }"
            :aria-checked="props.cover.style === item.id"
            @click="emits('select-cover-style', item.id)"
            @keydown.enter.prevent="emits('select-cover-style', item.id)"
          >
            <span class="controls-cover__style-name">{{ item.label }}</span>
            <span class="controls-cover__style-desc">{{ item.subtitle }}</span>
          </div>
        </div>
      </div>

      <!-- 落位锚点与缩放 -->
      <div class="controls-cover__group">
        <span class="controls-cover__label">落位锚点</span>
        <div class="controls-cover__anchor-pills">
          <div
            v-for="opt in COVER_ANCHOR_OPTIONS"
            :key="opt.id"
            role="button"
            tabindex="0"
            class="controls-cover__anchor-pill"
            :class="{ 'controls-cover__anchor-pill--active': props.cover.anchor === opt.id }"
            @click="emits('select-cover-anchor', opt.id)"
            @keydown.enter.prevent="emits('select-cover-anchor', opt.id)"
          >
            {{ opt.label }}
          </div>
        </div>
      </div>

      <base-slider
        :model-value="props.cover.scale"
        label="封面大小"
        :min="0.65"
        :max="1.35"
        :step="0.05"
        :readout="`${Math.round(props.cover.scale * 100)}%`"
        :reset-value="1"
        @update:model-value="emits('update-cover-scale', $event)"
      />
    </template>
    <!-- 搜免费 CC 意境图与候选切换 -->
    <div class="controls-cover__group">
      <span class="controls-cover__label">更换封面图</span>
      <div class="controls-cover__search-row">
        <base-input
          v-model="searchQuery"
          size="sm"
          class="controls-cover__search-input"
          placeholder="搜免费 CC 意境图（如：雨夜 / 黑胶）"
          maxlength="48"
          @keydown.enter.prevent="handleSearchSubmit"
        />
        <base-button variant="secondary" size="sm" :loading="props.isResolvingCover" @click="handleSearchSubmit">
          <base-icon v-if="!props.isResolvingCover" icon="Search" :size="13" aria-hidden="true" />
          <span>搜图</span>
        </base-button>
      </div>

      <div class="controls-cover__candidates" aria-label="候选封面图">
        <div
          v-for="cand in props.coverCandidates"
          :key="cand.id"
          role="button"
          tabindex="0"
          class="controls-cover__cand-item"
          :class="{ 'controls-cover__cand-item--active': cand.id === props.cover.candidateId }"
          :title="cand.attribution ? `${cand.title} · ${cand.attribution}` : cand.title"
          @click="emits('select-cover-candidate', cand)"
          @keydown.enter.prevent="emits('select-cover-candidate', cand)"
        >
          <img :src="cand.dataUrl" :alt="cand.title" class="controls-cover__cand-img" />
        </div>
      </div>

      <p v-if="props.coverStatusMessage" class="controls-cover__note" role="status">{{ props.coverStatusMessage }}</p>
      <p v-if="props.cover.attribution" class="controls-cover__note">来源署名：{{ props.cover.attribution }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { MusicCoverAnchor, MusicCoverAsset, MusicCoverCandidate, MusicCoverStyle } from '@/types';

import { COVER_ANCHOR_OPTIONS, COVER_STYLE_PRESETS } from '../data/preview';

interface Props {
  /**
   * 智能封面资产与 AI 择位状态
   */
  cover: MusicCoverAsset;

  /**
   * 候选封面图列表
   */
  coverCandidates: readonly MusicCoverCandidate[];

  /**
   * 是否正在寻图或计算 AI 择位
   */
  isResolvingCover: boolean;

  /**
   * 状态提示文案
   */
  coverStatusMessage: string;
}

interface Emits {
  /**
   * 开启智能封面
   */
  'enable-smart-cover': [];
  /**
   * 隐藏舞台封面
   */
  'disable-cover': [];
  /**
   * 重新计算封面位置
   */
  'recompute-cover-placement': [];
  /**
   * 选择封面样式
   */
  'select-cover-style': [style: MusicCoverStyle];
  /**
   * 切换封面锚点
   */
  'select-cover-anchor': [anchor: MusicCoverAnchor];
  /**
   * 调整封面缩放
   */
  'update-cover-scale': [scale: number];
  /**
   * 应用候选封面
   */
  'select-cover-candidate': [candidate: MusicCoverCandidate];
  /**
   * 搜索匹配封面
   */
  'search-cover': [query: string];
  /**
   * 导入本地封面
   */
  'upload-custom-cover': [file: File];
  /**
   * 从封面提取舞台配色
   */
  'apply-cover-palette': [];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();

const coverUploadRef = useTemplateRef<HTMLInputElement>('coverUploadRef');
const searchQuery = ref('');

const coverSourceLabel = computed(() => {
  switch (props.cover.source) {
    case 'embedded':
      return '内嵌封面';
    case 'sibling':
      return '同目录图';
    case 'itunes':
      return '曲库高清';
    case 'wikimedia':
      return '维基共享资源';
    case 'openverse':
      return 'CC 意境图';
    case 'custom':
      return '本地自选';
    default:
      return '艺术封套';
  }
});

const handleTriggerUpload = (): void => {
  coverUploadRef.value?.click();
};

const handleCoverFileChange = (event: Event): void => {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0];
  if (file) {
    emits('upload-custom-cover', file);
  }
  if (input) {
    input.value = '';
  }
};

const handleSearchSubmit = (): void => {
  const query = searchQuery.value.trim();
  if (!query || props.isResolvingCover) return;
  emits('search-cover', query);
};
</script>

<style lang="scss" src="./controls-cover.scss" scoped></style>
