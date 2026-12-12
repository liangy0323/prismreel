<script setup lang="ts">
import { useMusicProjects } from '@/stores/modules/music-projects';
import { createDefaultStageParams } from '@/data/music-inspirations';
import { resolveEffectivePlaybackRate, resolveExportedClipDurationSec } from '@/engine/audio/audio-fx-graph';
import { useMusicExport } from './composables/use-music-export';
import { sampleSyntheticAudioFrame } from '@/engine/audio/synthetic-audio';
import { WebAudioMusicPlayer } from '@/engine/audio/web-audio-player';
import { buildRuleBasedStoryboard } from '@/engine/storyboard/storyboard-engine';
import { detectAudioSections } from '@/engine/audio/song-segmenter';
import ExportDialog from '@/components/business/export-dialog/index.vue';
import { getElectronApi } from '@/utils';
import SaveTemplate from './components/save-template.vue';
import { toast } from '@/composables/use-toast';
import type { AspectRatio, MusicSessionDraft, WorkspaceSession } from '@/layouts/types';
import type {
  AudioTrimRange,
  ComposerAttachment,
  ComposerSubmitPayload,
  EditorControlSection,
  ExportDialogAudioSummary,
  MusicAudioFxPreset,
  MusicLyricLine,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicSafeAreaPreset,
  MusicStageParams,
  MusicStoryboardSection,
  MusicTransitionStyle,
  SegmentedOption,
} from '@/types';

import DirectorSidebar from './components/director-sidebar.vue';
import SafeAreaOverlay from './components/safe-area-overlay.vue';
import StageTimeline from './components/stage-timeline.vue';
import TrimPopover from './components/trim-popover.vue';
import { useMusicEngine } from './composables/use-music-engine';
import { useMusicCover } from './composables/use-music-cover';
import { useMusicDirector } from './composables/use-music-director';
import { reduceStage, toVisualScene } from './domain/scene-reducer';
import { findCompanionLrc, findLyricIndex, parseLrc } from './data/lyrics';
import { AUDIO_FX_PRESETS, POST_FX_PRESETS, formatTimecode, resolveDefaultPalette } from './data/preview';

interface Props {
  /**
   * 当前打开的工程或灵感预设会话
   */
  session: WorkspaceSession;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  'audio-id-change': [audioId: string];
  'aspect-ratio-change': [sessionId: string, aspectRatio: AspectRatio];
  'save-draft': [sessionId: string, draft: MusicSessionDraft];
}>();

const audioInputRef = useTemplateRef<HTMLInputElement>('audioInputRef');
const backgroundCanvas = useTemplateRef<HTMLCanvasElement>('backgroundCanvas');
const foregroundCanvas = useTemplateRef<HTMLCanvasElement>('foregroundCanvas');
const player = new WebAudioMusicPlayer();
const safeAreaBtnRef = useTemplateRef<HTMLDivElement>('safeAreaBtnRef');
const trimBtnRef = useTemplateRef<HTMLDivElement>('trimBtnRef');

const isPanelCollapsed = ref(false);
const activePanelTab = ref<'director' | 'controls'>('director');
const activeControlSection = ref<EditorControlSection>('audio');
const activePopover = ref<'safe-area' | 'trim' | null>(null);
const isStageDragOver = ref(false);

const audioName = ref('');
const audioDurationSec = ref(0);
const hasLocalAudio = ref(false);
const audioFailed = ref(false);
let companionLrc: File | undefined;
let currentAudioFile: File | undefined;
let currentAudioId: string | undefined;
let lyricRevision = 0;
const waveformPeaks = ref<number[]>([]);
const waveformStatus = ref('');
let audioGeneration = 0;
const showStoryboard = computed(() => Boolean(stageParams.value.storyboard?.enabled));
const lyrics = ref<MusicLyricLine[]>([]);

const isPlaying = ref(false);
const isMuted = ref(false);
const currentTimeSec = ref(0);

const trim = ref<AudioTrimRange>({
  startSec: 0,
  endSec: 0,
  fadeInSec: 0,
  fadeOutSec: 0,
});

const stageParams = ref<MusicStageParams>(createDefaultStageParams(props.session));
const storyboardSections = computed<MusicStoryboardSection[]>(() => {
  const { storyboard, palette } = stageParams.value;
  return (storyboard?.sections ?? []).map((section) => ({
    ...section,
    kind: section.kind === 'pre-chorus' ? 'verse' : section.kind,
    shortLabel: section.label,
    visualStyle: section.scenePatch.shaderId ?? '延续当前舞台',
    color: section.scenePatch.palette?.accent ?? palette.accent,
  }));
});

/* ==================== 高清 MP4 导出状态机 ==================== */
const isExportDialogOpen = ref(false);

/* ==================== 60fps 播放引擎（12fps 节流同步 UI） ==================== */
let rafId: number | null = null;
let lastFrameTs = 0;
let lastUiSyncTs = 0;
let internalTimeSec = 0;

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
  const t = currentTimeSec.value;
  return (
    storyboardSections.value.find((sec) => t >= sec.startSec && t < sec.endSec) ??
    storyboardSections.value.at(-1) ??
    null
  );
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

const audioSubtitle = computed(() => {
  if (audioFailed.value) return '无法解码此音频';
  if (!hasLocalAudio.value) return '未导入音频';
  if (!audioDurationSec.value) return '正在读取音轨…';
  const lyricStatus = lyrics.value.length ? 'LRC 同步歌词' : '可添加 .lrc 歌词';
  return `${formatTimecode(audioDurationSec.value)} · ${lyricStatus}`;
});

const isTrimActive = computed(() => trim.value.startSec > 0.15 || trim.value.endSec < audioDurationSec.value - 0.15);

const activeFxStageLabel = computed(() => {
  if (stageParams.value.audioFxPreset === 'off') return '';
  return AUDIO_FX_PRESETS.find((item) => item.id === stageParams.value.audioFxPreset)?.label ?? '';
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
  const clipLen = resolveExportedClipDurationSec(
    trim.value.startSec,
    trim.value.endSec,
    stageParams.value.audioFxPreset,
    stageParams.value.playbackRate
  );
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
    rangeLabel: `${formatTimecode(trim.value.startSec)} — ${formatTimecode(trim.value.endSec)}（成片 ${clipLen.toFixed(1)}s）`,
    summaryLabel: `${audioName.value}（AAC 192kbps${fxNote}${fadeDesc ? ' · ' + fadeDesc : ''}）`,
  };
});

const suggestedFileName = computed(() => {
  const safeName = stageParams.value.trackTitle.replace(/[\\/:*?"<>|]/g, '').trim() || 'prismreel-music';
  return `${safeName}-${stageParams.value.aspectRatio.replace(':', 'x')}.mp4`;
});

const stopPlaybackLoop = (): void => {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
};

// 空舞台也有独立预览时钟；音轨导入后以播放器为准。
const previewDurationSec = 5;
let clockState = { playing: false, hasAudio: false, start: 0, end: previewDurationSec, enable8D: false };
watchEffect(
  () => {
    clockState = {
      playing: isPlaying.value,
      hasAudio: hasLocalAudio.value,
      start: trim.value.startSec,
      end: trim.value.endSec,
      enable8D: stageParams.value.audioFxPreset === '8d-orbit',
    };
  },
  { flush: 'sync' }
);
const tickPlayback = (now: number): void => {
  if (!clockState.playing) return;
  if (clockState.hasAudio) {
    internalTimeSec = player.getCurrentTime();
    if (!player.isPlaying) {
      pausePlayback();
      return;
    }
    if (internalTimeSec >= clockState.end - 0.01) {
      player.seek(clockState.start);
      internalTimeSec = clockState.start;
    }
  } else {
    const dtSec = lastFrameTs ? Math.min(0.1, (now - lastFrameTs) / 1000) : 0;
    lastFrameTs = now;
    internalTimeSec += dtSec;
    if (internalTimeSec >= clockState.end) internalTimeSec = clockState.start;
  }
  if (now - lastUiSyncTs >= 80) {
    currentTimeSec.value = Math.round(internalTimeSec * 100) / 100;
    lastUiSyncTs = now;
  }
  rafId = requestAnimationFrame(tickPlayback);
};
const startPlaybackLoop = (): void => {
  if (isPlaying.value) return;
  isPlaying.value = true;
  lastFrameTs = performance.now();
  lastUiSyncTs = lastFrameTs;
  rafId = requestAnimationFrame(tickPlayback);
};

const pausePlayback = (): void => {
  isPlaying.value = false;
  stopPlaybackLoop();
  currentTimeSec.value = Math.round(internalTimeSec * 100) / 100;
};

const handleTogglePlay = async (): Promise<void> => {
  if (isPlaying.value) {
    player.pause();
    pausePlayback();
    return;
  }
  if (!hasLocalAudio.value) {
    startPlaybackLoop();
    return;
  }
  if (!player.hasLoadedTrack) {
    toast.info('请等待音轨加载完成。');
    return;
  }
  try {
    if (await player.play(internalTimeSec)) startPlaybackLoop();
  } catch {
    toast.error('无法播放所选音轨。');
  }
};

const handleSeek = (nextSec: number): void => {
  const target = Math.min(audioDurationSec.value, Math.max(0, nextSec));
  internalTimeSec = hasLocalAudio.value && player.hasLoadedTrack ? player.seek(target) : target;
  currentTimeSec.value = Math.round(internalTimeSec * 100) / 100;
};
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

/* ==================== 智能封面与精调事件处理器 ==================== */
const handleSelectFxPreset = (preset: MusicAudioFxPreset): void => {
  const meta = AUDIO_FX_PRESETS.find((item) => item.id === preset);
  stageParams.value = {
    ...stageParams.value,
    audioFxPreset: preset,
    audioFxIntensity: meta ? meta.defaultIntensity || stageParams.value.audioFxIntensity : 0.72,
  };
};

const handleSelectPostFxPreset = (preset: MusicPostFxPreset): void => {
  const meta = POST_FX_PRESETS.find((item) => item.id === preset) ?? POST_FX_PRESETS[1]!;
  stageParams.value = {
    ...stageParams.value,
    postFx: {
      preset,
      ...meta.defaults,
    },
  };
};

const handleUpdatePostFx = (patch: Partial<MusicPostFxConfig>): void => {
  stageParams.value = {
    ...stageParams.value,
    postFx: {
      ...stageParams.value.postFx,
      ...patch,
    },
  };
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

const handleAutoMatchLyrics = async (): Promise<void> => {
  const file = companionLrc;
  if (!file) {
    if (currentAudioId) {
      const revision = ++lyricRevision;
      try {
        const raw = await getElectronApi()?.musicVisual.resolveLyrics({
          projectId: props.session.id,
          audioId: currentAudioId,
        });
        if (revision !== lyricRevision) return;
        if (raw) {
          lyrics.value = parseLrc(raw);
          return;
        }
      } catch {
        if (revision !== lyricRevision) return;
      }
    }
    toast.info('可以同时选择音频和 .lrc，或在此直接导入歌词文件。');
    return;
  }
  const revision = ++lyricRevision;
  try {
    const parsed = parseLrc(await file.text());
    if (revision !== lyricRevision) return;
    if (parsed.length === 0) {
      toast.warning('歌词文件中没有可用的 LRC 时间戳。');
      return;
    }
    lyrics.value = parsed;
    toast.success(`已同步歌词「${file.name}」`);
  } catch {
    if (revision === lyricRevision) toast.error('无法读取本地歌词文件。');
  }
};

const handleResetPalette = (): void => {
  stageParams.value = {
    ...stageParams.value,
    palette: resolveDefaultPalette(stageParams.value.shaderId),
  };
  toast.info('已还原默认氛围色板');
};

const handleUpdateLyrics = (next: MusicLyricLine[]): void => {
  lyricRevision += 1;
  lyrics.value = next;
};

const handleResetAllParams = (): void => {
  stageParams.value = createDefaultStageParams(props.session);
  toast.info('已恢复当前作品默认画面参数');
};

const handleTriggerAudioPick = (): void => {
  audioInputRef.value?.click();
};

const releaseLocalAudio = (): void => {
  audioGeneration += 1;
  player.clearTrack();
  pausePlayback();
  hasLocalAudio.value = false;
  currentAudioFile = undefined;
  currentAudioId = undefined;
  companionLrc = undefined;
  lyricRevision += 1;
};

const applyLocalAudioFile = (file: File, savedTrim?: AudioTrimRange, savedAudioId?: string | null): void => {
  releaseLocalAudio();
  currentAudioFile = file;
  currentAudioId = savedAudioId ?? undefined;
  const generation = audioGeneration;
  const previousLyricRevision = lyricRevision;
  const api = getElectronApi();
  const projectId = props.session.id;
  const sourcePath = api?.file.getPathForFile(file);
  hasLocalAudio.value = true;
  audioName.value = file.name;
  audioFailed.value = false;
  audioDurationSec.value = 0;
  waveformPeaks.value = [];
  internalTimeSec = currentTimeSec.value = 0;
  waveformStatus.value = '正在分析音频…';
  void file
    .arrayBuffer()
    .then(async (bytes) => {
      if (generation !== audioGeneration) return;
      const track = await player.loadAudioBytes(bytes, file.type);
      if (generation !== audioGeneration) return;
      if (!savedTrim) {
        stageParams.value = { ...stageParams.value, trackTitle: file.name.replace(/\.[^/.]+$/, '') };
        if (lyricRevision === previousLyricRevision) lyrics.value = [];
      }
      if (!savedAudioId && api?.musicVisual) {
        const persist = async () => {
          const { audioId } = await api.musicVisual.importAudioAsset({
            projectId,
            fileName: file.name,
            ...(sourcePath ? { sourcePath } : { bytes: new Uint8Array(bytes) }),
          });
          if (generation !== audioGeneration) return;
          currentAudioId = audioId;
          emit('audio-id-change', audioId);
          if (companionLrc || lyrics.value.length) return;
          const revision = lyricRevision;
          const raw = await api.musicVisual.resolveLyrics({ projectId, audioId });
          if (raw && generation === audioGeneration && revision === lyricRevision) lyrics.value = parseLrc(raw);
        };
        void persist().catch(() => {
          if (generation === audioGeneration) toast.warning('音频素材或伴随歌词无法保存。');
        });
      }
      audioDurationSec.value = track.durationSec;
      waveformPeaks.value = Array.from(track.waveformPeaks);
      trim.value = savedTrim ?? { startSec: 0, endSec: track.durationSec, fadeInSec: 0, fadeOutSec: 0 };
      waveformStatus.value = track.waveformPeaks.length ? '' : '离线波形分析不可用';
    })
    .catch(() => {
      if (generation !== audioGeneration) return;
      currentAudioFile = undefined;
      audioFailed.value = true;
      waveformStatus.value = '';
      toast.error('无法读取所选音频。');
    });
};

watch(trim, (value) => player.setTrimRange(value), { deep: true });
watch(isMuted, (value) => player.setMuted(value));
watchEffect(() =>
  player.setAudioFx({
    preset: stageParams.value.audioFxPreset,
    intensity: stageParams.value.audioFxIntensity,
    playbackRate: stageParams.value.playbackRate,
  })
);

const applyAttachments = (attachments: readonly ComposerAttachment[]): void => {
  const audio = attachments.find(({ kind, file }) => kind === 'audio' && file)?.file;
  const cover = attachments.find(({ kind, file }) => kind === 'image' && file)?.file;
  if (audio) applyLocalAudioFile(audio);
  if (cover) handleUploadCustomCover(cover);
  const lyricsFile = findCompanionLrc(attachments, audioName.value);
  if (lyricsFile) {
    companionLrc = lyricsFile;
    void handleAutoMatchLyrics();
  }
};

const handleAudioFileChange = (event: Event): void => {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0];
  if (file) {
    applyLocalAudioFile(file);
  }
  if (input) {
    input.value = '';
  }
};

const handleStageDrop = (event: DragEvent): void => {
  isStageDragOver.value = false;
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  if (file.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|ogg|aac)$/i.test(file.name)) {
    applyLocalAudioFile(file);
  } else if (/\.(png|jpe?g|webp)$/i.test(file.name)) {
    void handleUploadBackgroundImage(file);
  } else {
    toast.info('请拖入音频、PNG、JPEG 或 WebP 图片。');
  }
};

const handleToggleStoryboard = (enabled: boolean): void => {
  const stage = stageParams.value;
  const track = player.track;
  if (enabled && !track && !stage.storyboard?.sections.length) {
    toast.info('导入音轨后可生成整曲分镜。');
    return;
  }
  const storyboard =
    stage.storyboard ??
    (track
      ? buildRuleBasedStoryboard(toVisualScene(stage), detectAudioSections(track, trim.value, lyrics.value))
      : undefined);
  if (storyboard) stageParams.value = reduceStage(stage, { storyboard: { ...storyboard, enabled } });
};

const engine = useMusicEngine({
  background: backgroundCanvas,
  foreground: foregroundCanvas,
  stage: stageParams,
  lyrics,
  time: () => internalTimeSec,
  audio: (time) =>
    player.sampleFrame(time, player.isPlaying) ??
    sampleSyntheticAudioFrame(time, {
      animated: clockState.playing,
      enable8D: clockState.enable8D,
      durationSec: previewDurationSec,
    }),
});
const {
  assetSummaries,
  resolveBackgroundAsset,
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
  () => currentAudioId,
  stageParams,
  () => lyrics.value.length > 0,
  engine.sampleComposition
);
const projects = useMusicProjects();
const supportsTemplates = Boolean(getElectronApi()?.musicVisual);
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let dirty = false;
const flushEdits = async (force = false): Promise<void> => {
  clearTimeout(saveTimer);
  const writing = director.waitForCommit();
  if (writing) await writing;
  if (!dirty && !force) return;
  dirty = false;
  try {
    await projects.save(props.session.id, {
      stage: stageParams.value,
      lyrics: lyrics.value,
      trim: trim.value,
      activeVersionId: director.activeVersionId.value,
    });
  } catch (error) {
    dirty = true;
    throw error;
  }
};
const director = useMusicDirector({
  projectId: props.session.id,
  flushEdits,
  stage: stageParams,
  compile: { ...engine.compile, imageAsset: resolveBackgroundAsset },
  context: () => {
    const track = player.track;
    return {
      audio: hasLocalAudio.value
        ? {
            title: audioName.value,
            durationSec: track?.durationSec,
            bpm: track?.bpm,
            sections: track ? detectAudioSections(track, trim.value, lyrics.value) : [],
          }
        : null,
      lyrics: { lineCount: lyrics.value.length },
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
const isStagePreparing = computed(() => isGenerating.value && activeVersionId.value === null);
const handleDirectorSubmit = (payload: ComposerSubmitPayload): void => {
  applyAttachments(payload.attachments);
  void director.submit(payload);
};
const handleRegenerate = (): void => {
  const latest = [...messages.value].reverse().find(({ role }) => role === 'user');
  void director.submit({
    modelId: props.session.modelId ?? null,
    prompt: latest?.content ?? props.session.prompt,
    attachments: [],
  });
};
/**
 * 导出弹窗独立探测桌面能力，由下一阶段的渲染管线承接开始回调。
 */
const handleOpenExportDialog = (): void => {
  handleResetExport();
  activePopover.value = null;
  isExportDialogOpen.value = true;
};

const {
  exportStatus,
  exportProgress,
  exportResult,
  exportErrorMessage,
  handleStartExport,
  handleResetExport,
  handleCancelExport,
} = useMusicExport(() => ({
  stage: stageParams.value,
  trim: trim.value,
  track: player.track,
  audio: player.decodedBuffer,
  hasAudio: hasLocalAudio.value,
  overlay: engine.getOverlay(),
  suggestedFileName: suggestedFileName.value,
}));

const handleKeydownSpace = (event: KeyboardEvent): void => {
  if (event.code !== 'Space' || event.defaultPrevented || event.repeat || event.isComposing) return;
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest(
        'input, textarea, select, button, a, [role="button"], [role="radio"], [role="slider"], [role="tab"], [role="dialog"]'
      ))
  )
    return;
  if (Array.from(document.querySelectorAll('[aria-modal="true"]')).some((dialog) => dialog.getClientRects().length))
    return;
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
  internalTimeSec = 0;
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
      const generation = audioGeneration;
      void getElectronApi()
        ?.musicVisual.readAudioFile({ projectId: session.id, audioId })
        .then(({ data, fileName }) => {
          if (generation !== audioGeneration) return;
          const previousLyrics = lyrics.value;
          const previousStage = stageParams.value;
          applyLocalAudioFile(new File([Uint8Array.from(data)], fileName), saved.trim, audioId);
          lyrics.value = previousLyrics;
          stageParams.value = previousStage;
        })
        .catch(() => {
          if (generation === audioGeneration) toast.warning('无法恢复本地音频。');
        });
    }
    stageParams.value = saved.stage;
    lyrics.value = saved.lyrics;
    companionLrc = saved.companionLrc;
    director.loadHistory(saved.messages, saved.activeVersionId);
    return;
  }
  stageParams.value = createDefaultStageParams(session);

  applyAttachments(session.attachments ?? []);
  void nextTick(() => {
    if (props.session.id === session.id)
      void director.submit({ modelId: session.modelId ?? null, prompt: session.prompt, attachments: [] });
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
  ([sessionId, aspectRatio]) => emit('aspect-ratio-change', sessionId, aspectRatio),
  { flush: 'post' }
);

watch(
  [stageParams, lyrics, trim, director.activeVersionId],
  () => {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void flushEdits().catch(projects.report), 180);
  },
  { deep: true }
);

const clearHistory = async () => {
  director.stop();
  await projects.clearMessages(props.session.id);
  director.clear();
};

onMounted(() => {
  window.addEventListener('keydown', handleKeydownSpace);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydownSpace);
  void flushEdits().catch(projects.report);
  emit('save-draft', props.session.id, {
    stage: stageParams.value,
    messages: [...messages.value],
    activeVersionId: activeVersionId.value,
    audio: currentAudioFile,
    companionLrc,
    lyrics: lyrics.value,
    trim: trim.value,
  });
  releaseLocalAudio();
  player.dispose();
});
</script>

<template>
  <section class="project-editor" aria-label="音乐视效制作台">
    <input
      ref="audioInputRef"
      type="file"
      accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.aac"
      hidden
      @change="handleAudioFileChange"
    />

    <!-- 左侧唯一控制中枢：AI 导演 + 精调（画面 / 封面 / 声场 / 歌词） -->
    <director-sidebar
      v-if="!isPanelCollapsed"
      :session="props.session"
      :active-tab="activePanelTab"
      :active-control-section="activeControlSection"
      :audio-title="audioName"
      :audio-subtitle="audioSubtitle"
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
      @update-fx-intensity="stageParams = { ...stageParams, audioFxIntensity: $event }"
      @update-playback-rate="stageParams = { ...stageParams, playbackRate: $event }"
      @auto-match-lyrics="handleAutoMatchLyrics"
    />

    <!-- 右侧纯净影院监视器：看片工具条 + 永不遮挡舞台 + 波形时间轴 -->
    <div class="project-editor__preview">
      <!-- 顶部纯净监视器与出片工具条 -->
      <header class="project-editor__stage-bar" role="toolbar" aria-label="预览与导出控制栏">
        <div class="project-editor__bar-left">
          <base-tooltip v-if="isPanelCollapsed" text="展开左侧创作与精调面板" placement="bottom">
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
                @click="togglePopover('trim')"
              >
                <base-icon icon="Scissors" :size="14" aria-hidden="true" />
                <span class="project-editor__tool-label">片段裁剪</span>
              </base-button>
            </base-tooltip>
          </div>

          <span class="project-editor__bar-sep" aria-hidden="true" />

          <save-template
            v-if="supportsTemplates"
            :project-id="props.session.id"
            :title="props.session.title"
            :flush-edits="() => flushEdits(true)"
          />
          <base-button variant="primary" size="sm" class="project-editor__export-btn" @click="handleOpenExportDialog">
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

      <!-- 中央纯黑影院预览舞台 -->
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

        <div
          class="project-editor__stage-frame"
          :class="stageFrameRatioClass"
          :style="{ backgroundColor: stageParams.palette.bg }"
        >
          <canvas
            v-show="engine.renderedFrame.value"
            ref="backgroundCanvas"
            class="project-editor__engine-background"
            :data-rendered="engine.renderedFrame.value"
          />
          <canvas
            v-show="engine.renderedFrame.value"
            ref="foregroundCanvas"
            class="project-editor__engine-foreground"
            :aria-label="lyrics[activeLyricIndex]?.text || '舞台前景'"
          />
          <div v-if="isStagePreparing" class="project-editor__stage-preparing" role="status">
            <base-spark-loading :size="26" :duration="1600" label="" />
            <span class="project-editor__preparing-title">{{ generatingTitle }}</span>
          </div>
          <safe-area-overlay :preset="stageParams.safeAreaPreset" />
        </div>
      </div>

      <!-- 底部音频波形时间轴与情绪分镜 -->
      <stage-timeline
        :is-playing="isPlaying"
        :is-muted="isMuted"
        :current-time-sec="currentTimeSec"
        :duration-sec="audioDurationSec"
        :audio-name="audioName"
        :effective-rate="resolveEffectivePlaybackRate(stageParams.audioFxPreset, stageParams.playbackRate)"
        :trim="trim"
        :waveform-peaks="waveformPeaks"
        :waveform-status="waveformStatus"
        :show-storyboard="showStoryboard"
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
      :status="exportStatus"
      :progress="exportProgress"
      :result="exportResult"
      :error-message="exportErrorMessage"
      @start="handleStartExport"
      @cancel="handleCancelExport"
      @reset="handleResetExport"
    />
  </section>
</template>

<style lang="scss" src="./index.scss" scoped></style>
