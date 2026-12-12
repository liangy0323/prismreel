<script setup lang="ts">
import type {
  EditorControlSection,
  MusicAudioFxPreset,
  MusicCoverAnchor,
  MusicCoverCandidate,
  MusicCoverStyle,
  MusicLyricLine,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicStageParams,
  MusicStoryboardSection,
} from '@/types';

import ControlsAudio from './controls-audio.vue';
import ControlsCover from './controls-cover.vue';
import ControlsLyrics from './controls-lyrics.vue';
import ControlsVisual from './controls-visual.vue';

interface Props {
  /**
   * 当前激活的四分类子页
   */
  activeSection: EditorControlSection;

  /**
   * 舞台参数快照
   */
  params: MusicStageParams;

  /**
   * 候选封面图列表
   */
  coverCandidates: readonly MusicCoverCandidate[];

  /**
   * 是否正在寻图或计算 AI 择位
   */
  isResolvingCover: boolean;

  /**
   * 智能封面状态提示
   */
  coverStatusMessage: string;

  /**
   * 整曲情绪分镜是否开启
   */
  storyboardEnabled: boolean;

  /**
   * 整曲分镜段落列表
   */
  storyboardSections: readonly MusicStoryboardSection[];

  /**
   * 当前命中分镜段落 ID
   */
  activeStoryboardSectionId: string | null;

  /**
   * 音频裁剪区间（供声场慢放估算成片时长）
   */
  trimStartSec: number;
  trimEndSec: number;

  /**
   * 同步歌词列表
   */
  lyrics: readonly MusicLyricLine[];
}

interface Emits {
  'update:activeSection': [section: EditorControlSection];
  'update:params': [next: MusicStageParams];
  'update:lyrics': [next: MusicLyricLine[]];
  'select-post-fx-preset': [preset: MusicPostFxPreset];
  'update-post-fx': [patch: Partial<MusicPostFxConfig>];
  'toggle-storyboard': [enabled: boolean];
  'seek-section': [section: MusicStoryboardSection];
  'cycle-transition': [sectionId: string];
  'reset-palette': [];
  'reset-all': [];
  'enable-smart-cover': [];
  'disable-cover': [];
  'recompute-cover-placement': [];
  'select-cover-style': [style: MusicCoverStyle];
  'select-cover-anchor': [anchor: MusicCoverAnchor];
  'update-cover-scale': [scale: number];
  'select-cover-candidate': [candidate: MusicCoverCandidate];
  'search-cover': [query: string];
  'upload-custom-cover': [file: File];
  'upload-background': [file: File];
  'apply-cover-palette': [];
  'select-fx-preset': [preset: MusicAudioFxPreset];
  'update-fx-intensity': [intensity: number];
  'update-playback-rate': [rate: number];
  'auto-match-lyrics': [];
}

const props = defineProps<Props>();
const emit = defineEmits<Emits>();

const sectionTabs = computed<readonly { id: EditorControlSection; label: string; hasBadge: boolean }[]>(() => [
  { id: 'audio', label: '声场', hasBadge: props.params.audioFxPreset !== 'off' },
  { id: 'cover', label: '封面', hasBadge: props.params.cover.enabled },
  { id: 'lyrics', label: '歌词', hasBadge: props.lyrics.length > 0 && props.params.lyricStyle !== 'hidden' },
  { id: 'visual', label: '画面', hasBadge: props.storyboardEnabled || props.params.enableSoundRail },
]);
</script>

<template>
  <div class="controls-panel">
    <!-- 顶部四分类极简切签：画面 / 封面 / 声场 / 歌词（清晰唯一归属） -->
    <nav class="controls-panel__subnav" role="tablist" aria-label="精调参数分类">
      <div
        v-for="tab in sectionTabs"
        :key="tab.id"
        role="tab"
        tabindex="0"
        class="controls-panel__subtab"
        :class="{ 'controls-panel__subtab--active': props.activeSection === tab.id }"
        :aria-selected="props.activeSection === tab.id"
        @click="emit('update:activeSection', tab.id)"
        @keydown.enter.prevent="emit('update:activeSection', tab.id)"
      >
        <span>{{ tab.label }}</span>
        <span v-if="tab.hasBadge" class="controls-panel__subdot" aria-hidden="true" />
      </div>
    </nav>

    <base-scrollbar class="controls-panel__scroll">
      <div class="controls-panel__body">
        <controls-visual
          v-if="props.activeSection === 'visual'"
          :params="props.params"
          :storyboard-enabled="props.storyboardEnabled"
          :storyboard-sections="props.storyboardSections"
          :active-section-id="props.activeStoryboardSectionId"
          @update:params="emit('update:params', $event)"
          @select-post-fx-preset="emit('select-post-fx-preset', $event)"
          @update-post-fx="emit('update-post-fx', $event)"
          @toggle-storyboard="emit('toggle-storyboard', $event)"
          @seek-section="emit('seek-section', $event)"
          @cycle-transition="emit('cycle-transition', $event)"
          @upload-background="emit('upload-background', $event)"
          @reset-palette="emit('reset-palette')"
          @reset-all="emit('reset-all')"
        />

        <controls-cover
          v-else-if="props.activeSection === 'cover'"
          :cover="props.params.cover"
          :cover-candidates="props.coverCandidates"
          :is-resolving-cover="props.isResolvingCover"
          :cover-status-message="props.coverStatusMessage"
          @enable-smart-cover="emit('enable-smart-cover')"
          @disable-cover="emit('disable-cover')"
          @recompute-cover-placement="emit('recompute-cover-placement')"
          @select-cover-style="emit('select-cover-style', $event)"
          @select-cover-anchor="emit('select-cover-anchor', $event)"
          @update-cover-scale="emit('update-cover-scale', $event)"
          @select-cover-candidate="emit('select-cover-candidate', $event)"
          @search-cover="emit('search-cover', $event)"
          @upload-custom-cover="emit('upload-custom-cover', $event)"
          @apply-cover-palette="emit('apply-cover-palette')"
        />

        <controls-audio
          v-else-if="props.activeSection === 'audio'"
          :fx-preset="props.params.audioFxPreset"
          :fx-intensity="props.params.audioFxIntensity"
          :playback-rate="props.params.playbackRate"
          :trim-start-sec="props.trimStartSec"
          :trim-end-sec="props.trimEndSec"
          @select-fx-preset="emit('select-fx-preset', $event)"
          @update-fx-intensity="emit('update-fx-intensity', $event)"
          @update-playback-rate="emit('update-playback-rate', $event)"
        />

        <controls-lyrics
          v-show="props.activeSection === 'lyrics'"
          :params="props.params"
          :lyrics="props.lyrics"
          @update:params="emit('update:params', $event)"
          @update:lyrics="emit('update:lyrics', $event)"
          @auto-match-lyrics="emit('auto-match-lyrics')"
        />
      </div>
    </base-scrollbar>
  </div>
</template>

<style lang="scss" src="./controls-panel.scss" scoped></style>
