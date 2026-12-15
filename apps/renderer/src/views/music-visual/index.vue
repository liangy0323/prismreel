<template>
  <section class="project-editor" aria-label="音乐视效制作台">
    <teleport to="#project-title-slot">
      <project-title
        v-model="projectTitle"
        :saving="saving"
        :error="saveError"
        :is-local="hasProjectStorage"
        @retry="flushEdits(true).catch(projects.report)"
      />
    </teleport>
    <input
      ref="audioInputRef"
      type="file"
      multiple
      accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.aac,.lrc"
      hidden
      @change="handleAudioFileChange"
    />

    <!-- 左侧唯一控制中枢：AI 导演 + 手动调整（画面 / 封面 / 声场 / 歌词） -->
    <director-sidebar
      v-if="!isPanelCollapsed"
      :session="props.session"
      :active-tab="activePanelTab"
      :active-control-section="activeControlSection"
      :audio-title="displayAudioName"
      :audio-subtitle="audioSubtitle"
      :is-loading-audio="isLoadingAudio"
      :embedded-cover="embeddedCover"
      :messages="messages"
      :active-version-id="activeVersionId"
      :is-generating="isGenerating"
      :generating-title="generatingTitle"
      :progress-steps="progressSteps"
      :streaming-content="streamingContent"
      :reasoning="reasoning"
      :reasoning-started-at="startedAt"
      :stage-params="stageParams"
      :cover-candidates="coverCandidates"
      :is-resolving-cover="isResolvingCover"
      :cover-status-message="coverStatusMessage"
      :storyboard-enabled="showStoryboard"
      :storyboard-sections="storyboardSections"
      :active-storyboard-section-id="activeSection?.id ?? null"
      :trim-start-sec="trim.startSec"
      :trim-end-sec="trim.endSec"
      :lyrics="lyrics"
      @update:active-tab="activePanelTab = $event"
      @update:active-control-section="activeControlSection = $event"
      @update:stage-params="stageParams = reduceStage(stageParams, $event)"
      @update:lyrics="handleUpdateLyrics"
      @collapse="isPanelCollapsed = true"
      @pick-audio="handleTriggerAudioPick"
      @submit="handleDirectorSubmit"
      @stop="director.stop"
      @regenerate="handleRegenerate"
      @restore-version="director.restore"
      @clear-history="clearHistory().catch(projects.report)"
      @reset-palette="handleResetPalette"
      @reset-all-params="handleResetAllParams"
      @select-post-fx-preset="handleSelectPostFxPreset"
      @update-post-fx="handleUpdatePostFx"
      @toggle-storyboard="handleToggleStoryboard"
      @seek-section="handleSelectSection"
      @cycle-transition="handleCycleTransition"
      @upload-background="handleUploadBackgroundImage"
      @enable-smart-cover="handleEnableSmartCover"
      @disable-cover="handleDisableCover"
      @recompute-cover-placement="handleRecomputeCoverPlacement"
      @select-cover-style="handleSelectCoverStyle"
      @select-cover-anchor="handleSelectCoverAnchor"
      @update-cover-scale="handleUpdateCoverScale"
      @select-cover-candidate="handleSelectCoverCandidate"
      @search-cover="handleSearchCover"
      @upload-custom-cover="handleUploadCustomCover"
      @apply-cover-palette="handleApplyCoverPalette"
      @select-fx-preset="handleSelectFxPreset"
      @update-fx-intensity="handleUpdateFxIntensity"
      @update-playback-rate="handleUpdatePlaybackRate"
      @auto-match-lyrics="handleAutoMatchLyrics"
    />

    <!-- 右侧纯净影院监视器：看片工具条 + 永不遮挡舞台 + 波形时间轴 -->
    <div class="project-editor__preview">
      <!-- 顶部纯净监视器与出片工具条 -->
      <header class="project-editor__stage-bar" role="toolbar" aria-label="预览与导出控制栏">
        <div class="project-editor__bar-left">
          <base-tooltip v-if="isPanelCollapsed" text="展开左侧面板" placement="bottom">
            <base-button
              variant="secondary"
              size="sm"
              class="project-editor__expand-btn"
              @click="isPanelCollapsed = false"
            >
              <base-icon icon="PanelLeftOpen" :size="14" aria-hidden="true" />
              <span class="project-editor__expand-label">面板</span>
            </base-button>
          </base-tooltip>

          <base-segmented
            :model-value="stageParams.aspectRatio"
            :options="aspectRatioOptions"
            label="画幅比例切换"
            size="sm"
            class="project-editor__ratio-seg"
            @update:model-value="handleChangeAspectRatio"
          />

          <span class="project-editor__spec-badge u-tabular">{{ stageResolutionLabel }}</span>
        </div>

        <div class="project-editor__bar-right">
          <div ref="safeAreaBtnRef" class="project-editor__popover-anchor">
            <base-tooltip text="平台安全区参考线（抖音 / B 站 / 小红书）" placement="bottom">
              <base-button
                :variant="
                  stageParams.safeAreaPreset !== 'none' || activePopover === 'safe-area' ? 'secondary' : 'ghost'
                "
                size="sm"
                class="project-editor__tool-btn"
                :class="{ 'project-editor__tool-btn--active': stageParams.safeAreaPreset !== 'none' }"
                aria-label="平台安全区参考线"
                @click="togglePopover('safe-area')"
              >
                <base-icon icon="Shield" :size="14" aria-hidden="true" />
                <span class="project-editor__tool-label">{{ safeAreaBtnLabel }}</span>
              </base-button>
            </base-tooltip>
          </div>

          <div ref="trimBtnRef" class="project-editor__popover-anchor">
            <base-tooltip text="音频高潮片段裁剪与淡入淡出" placement="bottom">
              <base-button
                :variant="isTrimActive || activePopover === 'trim' ? 'secondary' : 'ghost'"
                size="sm"
                class="project-editor__tool-btn"
                :class="{ 'project-editor__tool-btn--active': isTrimActive }"
                aria-label="片段裁剪"
                :disabled="!hasLocalAudio"
                @click="togglePopover('trim')"
              >
                <base-icon icon="Scissors" :size="14" aria-hidden="true" />
                <span class="project-editor__tool-label">片段裁剪</span>
              </base-button>
            </base-tooltip>
          </div>

          <span class="project-editor__bar-sep" aria-hidden="true" />

          <save-template
            v-if="hasProjectStorage && hasVisual"
            :project-id="props.session.id"
            :title="projectTitle"
            :flush-edits="() => flushEdits(true)"
          />
          <base-button
            variant="primary"
            size="sm"
            class="project-editor__export-btn"
            :disabled="!hasVisual"
            @click="handleOpenExportDialog"
          >
            <base-icon icon="Download" :size="14" aria-hidden="true" />
            <span>导出 MP4</span>
          </base-button>
        </div>

        <!-- 预览工具浮层宿主（安全区 / 片段裁剪） -->
        <div class="project-editor__popover-host">
          <base-popover-card
            :open="activePopover !== null"
            :title="popoverMeta?.title ?? ''"
            :subtitle="popoverMeta?.subtitle"
            :width="popoverMeta?.width"
            :outside-exceptions="[safeAreaBtnRef, trimBtnRef]"
            @close="activePopover = null"
          >
            <base-segmented
              v-if="activePopover === 'safe-area'"
              :model-value="stageParams.safeAreaPreset"
              :options="safeAreaOptions"
              label="平台安全区预设"
              layout="tiles"
              size="md"
              @update:model-value="handleSelectSafeArea"
            />

            <trim-popover
              v-else-if="activePopover === 'trim'"
              :duration-sec="audioDurationSec"
              :waveform-peaks="waveformPeaks"
              :trim="trim"
              :current-time-sec="currentTimeSec"
              @update:trim="trim = $event"
              @seek="handleSeek"
            />
          </base-popover-card>
        </div>
      </header>

      <!-- 首帧成功绘制前，灵感舞台与原创工程共用同一占位。 -->
      <div
        class="project-editor__stage"
        :class="{ 'project-editor__stage--dragover': isStageDragOver }"
        @dragenter.prevent="isStageDragOver = true"
        @dragover.prevent="isStageDragOver = true"
        @dragleave.self="isStageDragOver = false"
        @drop.prevent="handleStageDrop"
      >
        <div v-if="isStageDragOver" class="project-editor__drop-mask" aria-hidden="true">
          <base-icon icon="Music" :size="24" />
          <span>松开鼠标导入音轨或背景图片</span>
        </div>

        <div class="project-editor__stage-frame" :class="stageFrameRatioClass">
          <canvas
            v-show="showPreview"
            ref="backgroundCanvas"
            class="project-editor__engine-background"
            :data-rendered="engine.currentFrameReady.value"
          />
          <canvas
            v-show="showPreview"
            ref="foregroundCanvas"
            class="project-editor__engine-foreground"
            :aria-label="lyrics[activeLyricIndex]?.text || '舞台前景'"
          />
          <stage-placeholder
            v-if="!showPreview"
            class="project-editor__stage-preparing"
            :loading-label="stageLoadingLabel"
            :error="engine.renderError.value"
            @select-stage="
              isPanelCollapsed = false;
              activePanelTab = 'controls';
              activeControlSection = 'visual';
            "
          />
          <safe-area-overlay v-else :preset="stageParams.safeAreaPreset" />
          <transition name="stage-loading-fade">
            <div
              v-if="showPreview && isLoadingAudio"
              class="project-editor__audio-loading"
              role="status"
              aria-live="polite"
            >
              <base-loading :size="14" />
              <span class="project-editor__audio-loading-text">{{ stageAudioLoadingLabel }}</span>
            </div>
          </transition>
        </div>
      </div>

      <!-- 底部音频波形时间轴与情绪分镜 -->
      <stage-timeline
        :is-playing="isPlaying"
        :is-muted="isMuted"
        :is-loading="isLoadingAudio"
        :current-time-sec="currentTimeSec"
        :duration-sec="audioDurationSec"
        :audio-name="displayAudioName"
        :effective-rate="hasLocalAudio ? effectiveAudioDsp.time.playbackRate : 1"
        :trim="trim"
        :waveform-peaks="waveformPeaks"
        :waveform-status="waveformStatus"
        :show-storyboard="showStoryboard"
        :storyboard-loop="Boolean(stageParams.storyboard?.loop)"
        :storyboard-sections="storyboardSections"
        :active-section-id="activeSection?.id ?? null"
        @toggle-play="handleTogglePlay"
        @toggle-mute="isMuted = !isMuted"
        @seek="handleSeek"
        @select-section="handleSelectSection"
      />
    </div>

    <!-- 无水印高清 MP4 导出弹窗 -->
    <export-dialog
      v-model="isExportDialogOpen"
      :aspect-ratio="stageParams.aspectRatio"
      :audio="exportAudioSummary"
      :suggested-file-name="suggestedFileName"
      @start="handleStartExport"
    />
  </section>
</template>

<script setup lang="ts">
import { isIdentityAudioDsp, resolveAudioTiming, resolveEffectiveAudioDsp } from '@prismreel/shared';
import { useMusicPersistence } from './composables/use-music-persistence';
import { createDefaultStageParams } from '@/data/music-inspirations';
import { persistentStage, useExportTasksStore, useMusicProjects } from '@/stores';
import { createSilentAudioFrame } from '@/engine/audio/silent-frame';
import { resolveEffectiveClipBounds } from '@/engine/audio/clip-bounds';
import { buildRuleBasedStoryboard, resolveStoryboardTiming } from '@/engine/storyboard/storyboard-engine';
import { detectAudioSections } from '@/engine/audio/song-segmenter';
import ExportDialog from '@/components/business/export-dialog/index.vue';
import { getElectronApi, hasOpenModalDialog } from '@/utils';
import SaveTemplate from './components/save-template.vue';
import { toast, useBusyWindowGuard } from '@/composables';

import DirectorSidebar from './components/director-sidebar.vue';
import SafeAreaOverlay from './components/safe-area-overlay.vue';
import ProjectTitle from './components/project-title.vue';
import StagePlaceholder from './components/stage-placeholder.vue';
import StageTimeline from './components/stage-timeline.vue';
import TrimPopover from './components/trim-popover.vue';
import { useMusicEngine } from './composables/use-music-engine';
import { useMusicCover } from './composables/use-music-cover';
import { useMusicDirector } from './composables/use-music-director';
import { builtinStageLabel, formatAssetDisplayName } from './domain/music-stage-controls';
import { changeAudioFx, changePostFx, reduceStage, toVisualScene } from './domain/scene-reducer';
import { findLyricIndex } from './data/lyrics';
import { AUDIO_FX_PRESETS, formatTimecode, resolveDefaultPalette } from './data/preview';
import { useMusicImport } from './composables/use-music-import';
import type {
  AspectRatio,
  ComposerSubmitPayload,
  EditorControlSection,
  ExportDialogAudioSummary,
  ExportDialogStartPayload,
  MusicAudioFxPreset,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicSafeAreaPreset,
  MusicSessionDraft,
  MusicStageParams,
  MusicStoryboardSection,
  MusicTransitionStyle,
  SegmentedOption,
  WorkspaceSession,
} from '@/types';

interface Props {
  /**
   * 当前打开的工程或灵感预设会话
   */
  session: WorkspaceSession;
}

const props = defineProps<Props>();

interface Emits {
  /**
   * 同步工程目标画幅
   */
  'aspect-ratio-change': [sessionId: string, aspectRatio: AspectRatio];
  /**
   * 保存当前工程草稿
   */
  'save-draft': [sessionId: string, draft: MusicSessionDraft];
}

const emits = defineEmits<Emits>();

const backgroundCanvas = useTemplateRef<HTMLCanvasElement>('backgroundCanvas');
const foregroundCanvas = useTemplateRef<HTMLCanvasElement>('foregroundCanvas');

const safeAreaBtnRef = useTemplateRef<HTMLDivElement>('safeAreaBtnRef');
const trimBtnRef = useTemplateRef<HTMLDivElement>('trimBtnRef');

const isPanelCollapsed = ref(false);
const activePanelTab = ref<'director' | 'controls'>('director');
const activeControlSection = ref<EditorControlSection>('audio');
const activePopover = ref<'safe-area' | 'trim' | null>(null);
const isStageDragOver = ref(false);

const stageParams = ref<MusicStageParams>(createDefaultStageParams(props.session));
const embeddedCover = shallowRef<File>();
const media = useMusicImport(props, stageParams, isStageDragOver, {
  flushEdits: (force): Promise<void> => flushEdits(force),
  cancelCoverLookup: (): void => cancelCoverLookup(),
  resetTrackCover: (): void => resetTrackCover(),
  setEmbeddedCover: (file) => {
    embeddedCover.value = file;
  },
  importReference: (source) => importReference(source),
  handleUploadBackgroundImage: (file): Promise<void> => handleUploadBackgroundImage(file),
});
const {
  playback,
  audioName,
  audioDurationSec,
  hasLocalAudio,
  audioFailed,
  isLoadingAudio,
  loadingAudioName,
  waveformPeaks,
  waveformStatus,
  lyrics,
  isMatchingLyrics,
  handleAutoMatchLyrics,
  handleUpdateLyrics,
  handleTriggerAudioPick,
  releaseLocalAudio,
  applyLocalAudioFile,
  waitForAudio,
  applyAttachments,
  prepareDirectorContext,
  handleAudioFileChange,
  handleStageDrop,
} = media;
const { player, trim, isPlaying, isMuted, currentTimeSec, handleSeek, handleTogglePlay, previewDurationSec } = playback;
const showStoryboard = computed(() => Boolean(stageParams.value.storyboard?.enabled));
const storyboardSections = computed<MusicStoryboardSection[]>(() => {
  const { storyboard, palette } = stageParams.value;
  const imageAssets = storyboard?.imageAssets ?? [];
  return (storyboard?.sections ?? []).map((section) => {
    const imgId = section.scenePatch.backgroundImagePatch?.assetId;
    const imgName = imgId
      ? formatAssetDisplayName(
          imageAssets.find((item) => item.assetId === imgId)?.fileName ||
            assetSummaries.value.find((item) => item.assetId === imgId)?.fileName,
          section.label || imgId
        )
      : undefined;
    const visualStyle = imgName
      ? '图片 · ' + imgName
      : section.scenePatch.shaderId && section.scenePatch.shaderId !== 'image-backdrop'
        ? builtinStageLabel(section.scenePatch.shaderId)
        : '延续当前舞台';
    return {
      ...section,
      kind: section.kind === 'pre-chorus' ? 'verse' : section.kind,
      shortLabel: section.label,
      visualStyle,
      color: section.scenePatch.palette?.accent ?? palette.accent,
    };
  });
});

/* ==================== 高清 MP4 导出状态机 ==================== */
const isExportDialogOpen = ref(false);

const aspectRatioOptions: readonly SegmentedOption<AspectRatio>[] = [
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' },
];

const safeAreaOptions: readonly SegmentedOption<MusicSafeAreaPreset>[] = [
  { value: 'none', label: '关闭参考线', description: '纯净全画幅预览' },
  { value: 'douyin', label: '抖音信息流', description: '避让右列互动与底部文案' },
  { value: 'bilibili', label: 'B 站播放页', description: '避让顶栏弹幕与底控制条' },
  { value: 'xiaohongshu', label: '小红书视频', description: '避让右列按钮与底部标签' },
];

const activeSection = computed<MusicStoryboardSection | null>(() => {
  const list = storyboardSections.value;
  if (!list.length) return null;
  const { activeIndex } = resolveStoryboardTiming(stageParams.value.storyboard, currentTimeSec.value);
  return activeIndex >= 0 ? (list[activeIndex] ?? null) : null;
});

const activeLyricIndex = computed(() =>
  findLyricIndex(lyrics.value, currentTimeSec.value - stageParams.value.lyricOffsetSec)
);

const stageResolutionLabel = computed(() => {
  if (stageParams.value.aspectRatio === '9:16') return '1080×1920 · 60fps';
  if (stageParams.value.aspectRatio === '1:1') return '1080×1080 · 60fps';
  return '1920×1080 · 60fps';
});

const stageFrameRatioClass = computed(() => {
  if (stageParams.value.aspectRatio === '9:16') return 'project-editor__stage-frame--portrait';
  if (stageParams.value.aspectRatio === '1:1') return 'project-editor__stage-frame--square';
  return 'project-editor__stage-frame--landscape';
});

const displayAudioName = computed(() => (isLoadingAudio.value && loadingAudioName.value) || audioName.value);

const stageAudioLoadingLabel = computed(() => {
  const status = waveformStatus.value || '正在解析音轨与波形…';
  return loadingAudioName.value ? `${status.replace(/…$/, '')}「${loadingAudioName.value}」…` : status;
});

const audioSubtitle = computed(() => {
  if (isLoadingAudio.value) return waveformStatus.value || '正在解析音轨与波形…';
  if (audioFailed.value) return '无法解码此音频';
  if (!hasLocalAudio.value) return '未导入音频';
  if (!audioDurationSec.value) return '正在读取音轨…';
  const lyricStatus = lyrics.value.length
    ? 'LRC 同步歌词'
    : isMatchingLyrics.value
      ? '正在匹配歌词…'
      : '可添加 .lrc 歌词';
  return `${formatTimecode(audioDurationSec.value)} · ${lyricStatus}`;
});

const isTrimActive = computed(() => trim.value.startSec > 0.15 || trim.value.endSec < audioDurationSec.value - 0.15);

const effectiveAudioDsp = computed(() => resolveEffectiveAudioDsp(stageParams.value));

const activeFxStageLabel = computed(() => {
  const dsp = effectiveAudioDsp.value;
  if (isIdentityAudioDsp({ spec: dsp })) return '';
  if (dsp.customized) return '自定义组合声场';
  return AUDIO_FX_PRESETS.find((item) => item.id === dsp.recipe)?.label ?? '';
});

const safeAreaBtnLabel = computed(() => {
  if (stageParams.value.safeAreaPreset === 'douyin') return '抖音';
  if (stageParams.value.safeAreaPreset === 'bilibili') return 'B 站';
  if (stageParams.value.safeAreaPreset === 'xiaohongshu') return '小红书';
  return '安全区';
});

const popoverMeta = computed(() => {
  if (activePopover.value === 'safe-area') {
    return {
      title: '平台安全区参考线',
      subtitle: '仅预览期间辅助排版避让，导出 MP4 时自动隐藏',
      width: 348,
    };
  }
  if (activePopover.value === 'trim') {
    return {
      title: '音频高潮片段裁剪',
      subtitle: '拖动左右手柄设置音频片段',
      width: 486,
    };
  }
  return null;
});

const exportAudioSummary = computed<ExportDialogAudioSummary | undefined>(() => {
  if (!hasLocalAudio.value || !audioDurationSec.value) return undefined;
  const { trimStartSec, trimEndSec } = resolveEffectiveClipBounds(audioDurationSec.value, trim.value);
  const clipLen = resolveAudioTiming(
    trimStartSec,
    trimEndSec,
    effectiveAudioDsp.value.time.playbackRate
  ).outputDurationSec;
  const fxNote = activeFxStageLabel.value ? ` · ${activeFxStageLabel.value}` : '';
  const fadeDesc = [
    trim.value.fadeInSec ? '淡入 ' + trim.value.fadeInSec + 's' : '',
    trim.value.fadeOutSec ? '淡出 ' + trim.value.fadeOutSec + 's' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    trackTitle: audioName.value,
    durationSec: clipLen,
    rangeLabel: `${formatTimecode(trimStartSec)} — ${formatTimecode(trimEndSec)}（成片 ${clipLen.toFixed(1)}s）`,
    summaryLabel: `${audioName.value}（48kHz AAC${fxNote}${fadeDesc ? ' · ' + fadeDesc : ''}）`,
  };
});

const suggestedFileName = computed(() => {
  const safeName = stageParams.value.trackTitle.replace(/[\\/:*?"<>|]/g, '').trim() || 'prismreel-music';
  return `${safeName}-${stageParams.value.aspectRatio.replace(':', 'x')}.mp4`;
});

const handleSelectSection = (section: MusicStoryboardSection): void => {
  handleSeek(section.startSec);
};

const handleChangeAspectRatio = (nextRatio: AspectRatio): void => {
  stageParams.value = {
    ...stageParams.value,
    aspectRatio: nextRatio,
  };
};

const handleSelectSafeArea = (preset: MusicSafeAreaPreset): void => {
  stageParams.value = {
    ...stageParams.value,
    safeAreaPreset: preset,
  };
  activePopover.value = null;
};

const togglePopover = (target: 'safe-area' | 'trim'): void => {
  activePopover.value = activePopover.value === target ? null : target;
};

/* ==================== 智能封面与手动调整事件处理器 ==================== */
const handleSelectFxPreset = (preset: MusicAudioFxPreset): void => {
  stageParams.value = reduceStage(stageParams.value, changeAudioFx(stageParams.value, { audioFxPreset: preset }));
};

const handleUpdateFxIntensity = (audioFxIntensity: number): void => {
  stageParams.value = reduceStage(stageParams.value, changeAudioFx(stageParams.value, { audioFxIntensity }));
};

const handleUpdatePlaybackRate = (playbackRate: number): void => {
  stageParams.value = reduceStage(stageParams.value, changeAudioFx(stageParams.value, { playbackRate }));
};

const handleSelectPostFxPreset = (preset: MusicPostFxPreset): void => {
  handleUpdatePostFx({ preset });
};

const handleUpdatePostFx = (patch: Partial<MusicPostFxConfig>): void => {
  stageParams.value = reduceStage(stageParams.value, changePostFx(stageParams.value, patch));
};

const handleCycleTransition = (sectionId: string): void => {
  const order: readonly MusicTransitionStyle[] = ['crossfade', 'beat-flash', 'zoom-cut'];
  const stage = stageParams.value;
  const storyboard = stage.storyboard;
  if (!storyboard) return;
  const sections = storyboard.sections.map((section) => {
    if (section.id !== sectionId) return section;
    const next = (order.indexOf(section.transition) + 1) % order.length;
    return { ...section, transition: order[next]! };
  });
  stageParams.value = reduceStage(stage, { storyboard: { ...storyboard, sections } });
};

const handleResetPalette = (): void => {
  stageParams.value = {
    ...stageParams.value,
    palette: resolveDefaultPalette(stageParams.value.shaderId),
  };
  toast.info('已还原默认氛围色板');
};

const handleResetAllParams = (): void => {
  const { intensity, speed, enableSoundRail, exposure, vignette, postFx } = createDefaultStageParams(props.session);
  stageParams.value = {
    ...stageParams.value,
    intensity,
    speed,
    enableSoundRail,
    exposure,
    vignette,
    postFx,
    palette: resolveDefaultPalette(stageParams.value.shaderId),
  };
  toast.info('已恢复当前舞台的光影、律动与后期参数');
};

const handleToggleStoryboard = (enabled: boolean): void => {
  const stage = stageParams.value;
  const track = player.track;
  if (!stage.shaderId) {
    toast.info('生成画面或选择舞台后可开启分镜。');
    return;
  }
  if (enabled && !track && !stage.storyboard?.sections.length) {
    toast.info('导入音轨后可生成整曲分镜。');
    return;
  }
  const storyboard = stage.storyboard?.sections.length
    ? stage.storyboard
    : track
      ? buildRuleBasedStoryboard(toVisualScene(stage), detectAudioSections(track, trim.value, lyrics.value))
      : undefined;
  if (storyboard) stageParams.value = reduceStage(stage, { storyboard: { ...storyboard, enabled } });
};

const engine = useMusicEngine({
  resolveImage: (id): Promise<HTMLImageElement> => resolveImage(id),
  background: backgroundCanvas,
  foreground: foregroundCanvas,
  stage: stageParams,
  lyrics,
  time: () => playback.time,
  audio: (time) => player.sampleFrame(time, player.isPlaying) ?? createSilentAudioFrame(previewDurationSec),
});
const {
  cancelCoverLookup,
  resetTrackCover,
  importReference,
  assetSummaries,
  resolveBackgroundAsset,
  resolveImage,
  coverCandidates,
  isResolvingCover,
  coverStatusMessage,
  handleUploadBackgroundImage,
  handleRecomputeCoverPlacement,
  handleEnableSmartCover,
  handleDisableCover,
  handleSelectCoverStyle,
  handleSelectCoverAnchor,
  handleUpdateCoverScale,
  handleSelectCoverCandidate,
  handleSearchCover,
  handleUploadCustomCover,
  handleApplyCoverPalette,
} = useMusicCover(
  props.session.id,
  async () => {
    await waitForAudio();
    return media.currentAudioId;
  },
  stageParams,
  () => lyrics.value.length > 0,
  engine.sampleComposition,
  () => audioDurationSec.value
);
const projects = useMusicProjects();
const hasProjectStorage = Boolean(getElectronApi()?.musicVisual);
const projectTitle = ref(props.session.title);
const {
  flush: flushEdits,
  start: watchPersistence,
  saving,
  saveError,
} = useMusicPersistence(
  props.session.id,
  () => ({
    title: projectTitle.value,
    audioId: media.currentAudioId ?? null,
    stage: stageParams.value,
    lyrics: lyrics.value,
    trim: trim.value,
    activeVersionId: director.activeVersionId.value,
  }),
  (): Promise<unknown> | undefined => director.waitForCommit()
);
const director = useMusicDirector({
  projectId: props.session.id,
  flushEdits,
  prepareContext: prepareDirectorContext,
  resolveImage,
  stage: stageParams,
  compile: { ...engine.compile, imageAsset: resolveBackgroundAsset },
  context: () => {
    const track = player.track;
    const clipEnd = trim.value.endSec || track?.durationSec || audioDurationSec.value;
    return {
      trimRange: [trim.value.startSec, clipEnd],
      audio: hasLocalAudio.value
        ? {
            title: audioName.value,
            durationSec: track?.durationSec,
            bpm: track?.bpm,
            sections: track ? detectAudioSections(track, trim.value, lyrics.value) : [],
          }
        : null,
      lyrics: { lineCount: lyrics.value.length, lines: lyrics.value },
      imageAssets: assetSummaries.value.map(({ assetId, fileName, width, height }) => ({
        assetId,
        fileName,
        width,
        height,
      })),
      coverAvailable: Boolean(stageParams.value.cover.dataUrl),
    };
  },
});
const {
  messages,
  activeVersionId,
  isGenerating,
  progressSteps,
  streamingContent,
  reasoning,
  startedAt,
  generatingTitle,
} = director;
const hasVisual = computed(() => Boolean(stageParams.value.shaderId));
const showPreview = computed(() => hasVisual.value && engine.renderedFrame.value && !engine.renderError.value);
const stageLoadingLabel = computed(() => {
  if (engine.renderError.value) return '';
  if (hasVisual.value) return '正在加载舞台…';
  if (isGenerating.value) return generatingTitle.value;
  return isLoadingAudio.value ? waveformStatus.value || '正在解析音轨与波形…' : '';
});
let attachmentRevision = 0;
const handleDirectorSubmit = (payload: ComposerSubmitPayload): void => {
  const revision = ++attachmentRevision;
  if (!payload.prompt.trim()) {
    const selected = payload.attachments
      .filter(({ kind }) => kind === 'image')
      .findIndex(({ imageRole }) => imageRole === 'background');
    const before = stageParams.value;
    void applyAttachments(payload.attachments)
      .then(async (ids) => {
        const id = ids[selected];
        if (!id) return;
        const backgroundImage = await resolveBackgroundAsset(id);
        const live = stageParams.value;
        if (
          revision === attachmentRevision &&
          before.shaderId === live.shaderId &&
          before.backgroundImage === live.backgroundImage
        ) {
          stageParams.value = reduceStage(live, { shaderId: 'image-backdrop', backgroundImage });
        }
      })
      .catch(projects.report);
    return;
  }
  void director.submit(payload);
};
const handleRegenerate = (): void => {
  const latest = [...messages.value].reverse().find(({ role }) => role === 'user');
  void director.submit(
    {
      modelId: null,
      prompt: latest?.content ?? props.session.prompt,
      attachments: [],
    },
    true
  );
};
const exportTasks = useExportTasksStore();

/**
 * 打开导出配置弹窗，提交后任务交由全局后台队列执行。
 */
const handleOpenExportDialog = (): void => {
  activePopover.value = null;
  isExportDialogOpen.value = true;
};

const handleStartExport = (options: ExportDialogStartPayload): void => {
  const result = exportTasks.enqueueMusicExport(
    {
      projectId: props.session.id,
      projectTitle: projectTitle.value,
      stage: stageParams.value,
      trim: trim.value,
      track: player.track,
      audio: player.decodedBuffer,
      sourceAsset: media.currentAudioId ? { projectId: props.session.id, audioId: media.currentAudioId } : undefined,
      hasAudio: hasLocalAudio.value,
      overlay: engine.getOverlay(),
      resolveImage,
      suggestedFileName: suggestedFileName.value,
    },
    options
  );
  if (!result.ok) {
    toast.warning(result.reason);
    return;
  }
  isExportDialogOpen.value = false;
  if (result.position === 0) {
    toast.info('已开始后台导出，可在右下角查看进度');
  } else {
    toast.info(`已加入后台导出队列（排队第 ${result.position} 位）`);
  }
};

useBusyWindowGuard('music-director', () => (isGenerating.value ? 'director' : null));

const handleKeydownSpace = (event: KeyboardEvent): void => {
  if (event.code !== 'Space' || event.defaultPrevented || event.repeat || event.isComposing) return;
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest(
        'input, textarea, select, button, summary, [role="combobox"], a, [role="button"], [role="radio"], [role="slider"], [role="tab"], [role="dialog"]'
      ))
  )
    return;
  if (hasOpenModalDialog()) return;
  event.preventDefault();
  handleTogglePlay();
};

const initSessionState = (session: WorkspaceSession): void => {
  releaseLocalAudio();
  director.clear();

  const duration = previewDurationSec;
  audioDurationSec.value = duration;
  audioName.value = '未选择音频';
  audioFailed.value = false;
  waveformStatus.value = '';
  waveformPeaks.value = [];
  lyrics.value = [];
  trim.value = { startSec: 0, endSec: duration, fadeInSec: 0, fadeOutSec: 0 };

  isPlaying.value = false;
  playback.time = 0;
  currentTimeSec.value = 0;
  activePopover.value = null;
  isResolvingCover.value = false;
  coverStatusMessage.value = '';
  coverCandidates.value = [];
  activePanelTab.value = 'director';
  activeControlSection.value = 'audio';

  const saved = session.draft;
  if (saved) {
    if (saved.audio) applyLocalAudioFile(saved.audio, saved.trim, session.audioId);
    else if (session.audioId) {
      const audioId = session.audioId;
      const readFile = async () => {
        const api = getElectronApi()?.musicVisual;
        if (!api) throw new Error('本地素材服务不可用。');
        const { data, fileName } = await api.readAudioFile({ projectId: session.id, audioId });
        return new File([Uint8Array.from(data)], fileName);
      };
      applyLocalAudioFile(readFile(), saved.trim, audioId);
    }
    // 早期版本在首轮失败时会把默认极光写进工程。保留真实版本与手选舞台。
    const legacyFailure =
      session.prompt.trim() &&
      saved.stage.shaderId === 'prism-aurora' &&
      !saved.activeVersionId &&
      !saved.messages.some((message) => message.snapshot) &&
      saved.messages.some(
        (message) =>
          message.content.startsWith('本轮产物未通过检查，当前舞台已保留。') &&
          message.actionTrace?.some((action) => action.status === 'rejected')
      );
    stageParams.value = legacyFailure ? { ...saved.stage, shaderId: null } : saved.stage;
    lyrics.value = saved.lyrics;
    media.companionLrc = saved.companionLrc;
    director.loadHistory(saved.messages, saved.activeVersionId);
    return;
  }
  stageParams.value = createDefaultStageParams(session);

  void nextTick(() => {
    if (props.session.id === session.id)
      void director.submit({
        modelId: session.modelId ?? null,
        prompt: session.prompt,
        attachments: session.attachments ?? [],
      });
  });
};

watch(
  () => props.session.id,
  () => {
    initSessionState(props.session);
  },
  { immediate: true }
);

watch(
  [() => props.session.id, () => stageParams.value.aspectRatio],
  ([sessionId, aspectRatio]) => emits('aspect-ratio-change', sessionId, aspectRatio),
  { flush: 'post' }
);

watchPersistence();
const clearHistory = async () => {
  director.stop();
  await projects.clearMessages(props.session.id);
  director.clear();
};

onMounted(() => {
  window.addEventListener('keydown', handleKeydownSpace);
});

onBeforeUnmount(() => {
  attachmentRevision++;
  window.removeEventListener('keydown', handleKeydownSpace);
  void flushEdits().catch(projects.report);
  emits('save-draft', props.session.id, {
    stage: persistentStage(stageParams.value),
    messages: [...messages.value],
    activeVersionId: activeVersionId.value,
    audio: media.currentAudioFile,
    companionLrc: media.companionLrc,
    lyrics: lyrics.value,
    trim: trim.value,
  });
  releaseLocalAudio();
  player.dispose();
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
