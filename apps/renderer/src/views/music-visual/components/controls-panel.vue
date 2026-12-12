<template>
  <div class="controls-panel">
    <!-- 顶部四分类极简切签：画面 / 封面 / 声场 / 歌词（清晰唯一归属） -->
    <nav class="controls-panel__subnav" role="tablist" @keydown="handleChoiceKeydown" aria-label="手动调整参数分类">
      <button
        type="button"
        v-for="tab in sectionTabs"
        :key="tab.id"
        role="tab"
        :tabindex="props.activeSection === tab.id ? 0 : -1"
        class="controls-panel__subtab"
        :class="{ 'controls-panel__subtab--active': props.activeSection === tab.id }"
        :aria-selected="props.activeSection === tab.id"
        @click="emits('update:activeSection', tab.id)"
      >
        <span>{{ tab.label }}</span>
        <span v-if="tab.hasBadge" class="controls-panel__subdot" aria-hidden="true" />
      </button>
    </nav>

    <base-scrollbar class="controls-panel__scroll">
      <div class="controls-panel__body">
        <controls-visual
          v-if="props.activeSection === 'visual'"
          :params="props.params"
          :storyboard-enabled="props.storyboardEnabled"
          :storyboard-sections="props.storyboardSections"
          :active-section-id="props.activeStoryboardSectionId"
          @update:params="emits('update:params', $event)"
          @select-post-fx-preset="emits('select-post-fx-preset', $event)"
          @update-post-fx="emits('update-post-fx', $event)"
          @toggle-storyboard="emits('toggle-storyboard', $event)"
          @seek-section="emits('seek-section', $event)"
          @cycle-transition="emits('cycle-transition', $event)"
          @upload-background="emits('upload-background', $event)"
          @reset-palette="emits('reset-palette')"
          @reset-all="emits('reset-all')"
        />

        <controls-cover
          v-else-if="props.activeSection === 'cover'"
          :cover="props.params.cover"
          :cover-candidates="props.coverCandidates"
          :is-resolving-cover="props.isResolvingCover"
          :cover-status-message="props.coverStatusMessage"
          @enable-smart-cover="emits('enable-smart-cover')"
          @disable-cover="emits('disable-cover')"
          @recompute-cover-placement="emits('recompute-cover-placement')"
          @select-cover-style="emits('select-cover-style', $event)"
          @select-cover-anchor="emits('select-cover-anchor', $event)"
          @update-cover-scale="emits('update-cover-scale', $event)"
          @select-cover-candidate="emits('select-cover-candidate', $event)"
          @search-cover="emits('search-cover', $event)"
          @upload-custom-cover="emits('upload-custom-cover', $event)"
          @apply-cover-palette="emits('apply-cover-palette')"
        />

        <controls-audio
          v-else-if="props.activeSection === 'audio'"
          :fx-preset="props.params.audioFxPreset"
          :fx-intensity="props.params.audioFxIntensity"
          :playback-rate="props.params.playbackRate"
          :trim-start-sec="props.trimStartSec"
          :trim-end-sec="props.trimEndSec"
          @select-fx-preset="emits('select-fx-preset', $event)"
          @update-fx-intensity="emits('update-fx-intensity', $event)"
          @update-playback-rate="emits('update-playback-rate', $event)"
        />

        <controls-lyrics
          v-show="props.activeSection === 'lyrics'"
          :params="props.params"
          :lyrics="props.lyrics"
          @update:params="emits('update:params', $event)"
          @update:lyrics="emits('update:lyrics', $event)"
          @auto-match-lyrics="emits('auto-match-lyrics')"
        />
      </div>
    </base-scrollbar>
  </div>
</template>

<script setup lang="ts">
import { handleChoiceKeydown } from '@/utils';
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
  /**
   * 音频裁剪终点，单位秒
   */
  trimEndSec: number;

  /**
   * 同步歌词列表
   */
  lyrics: readonly MusicLyricLine[];
}

interface Emits {
  /**
   * 切换手动调整分组
   */
  'update:activeSection': [section: EditorControlSection];
  /**
   * 提交舞台参数变更
   */
  'update:params': [next: MusicStageParams];
  /**
   * 提交歌词编辑
   */
  'update:lyrics': [next: MusicLyricLine[]];
  /**
   * 选择画面后期预设
   */
  'select-post-fx-preset': [preset: MusicPostFxPreset];
  /**
   * 更新画面后期参数
   */
  'update-post-fx': [patch: Partial<MusicPostFxConfig>];
  /**
   * 切换分镜模式
   */
  'toggle-storyboard': [enabled: boolean];
  /**
   * 跳转到指定分镜
   */
  'seek-section': [section: MusicStoryboardSection];
  /**
   * 切换分镜转场
   */
  'cycle-transition': [sectionId: string];
  /**
   * 还原舞台配色
   */
  'reset-palette': [];
  /**
   * 还原全部手动调整参数
   */
  'reset-all': [];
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
   * 选择背景素材
   */
  'upload-background': [file: File];
  /**
   * 从封面提取舞台配色
   */
  'apply-cover-palette': [];
  /**
   * 应用声场预设
   */
  'select-fx-preset': [preset: MusicAudioFxPreset];
  /**
   * 调整声场强度
   */
  'update-fx-intensity': [intensity: number];
  /**
   * 调整播放速率
   */
  'update-playback-rate': [rate: number];
  /**
   * 匹配当前音轨的歌词
   */
  'auto-match-lyrics': [];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();

const sectionTabs = computed<readonly { id: EditorControlSection; label: string; hasBadge: boolean }[]>(() => [
  { id: 'audio', label: '声场', hasBadge: props.params.audioFxPreset !== 'off' },
  { id: 'cover', label: '封面', hasBadge: props.params.cover.enabled },
  { id: 'lyrics', label: '歌词', hasBadge: props.lyrics.length > 0 && props.params.lyricStyle !== 'hidden' },
  { id: 'visual', label: '画面', hasBadge: props.storyboardEnabled || props.params.enableSoundRail },
]);
</script>

<style lang="scss" src="./controls-panel.scss" scoped></style>
