import type { Ref } from 'vue';
import { useMusicPlayback } from './use-music-playback';
import { decodeLrcBytes } from '@prismreel/shared';
import { useMusicProjects } from '@/stores/modules/music-projects';
import { resolveEffectiveClipBounds } from '@/engine/audio/clip-bounds';
import { getElectronApi } from '@/utils';
import { toast } from '@/composables';

import { readId3Cover } from '../data/id3-cover';
import { findCompanionLrc, parseLrc } from '../data/lyrics';
import type {
  AudioTrimRange,
  ComposerAttachment,
  MusicLyricLine,
  MusicStageParams,
  WorkspaceSession,
  MusicImportController,
  MusicAssetsController,
} from '@/types';

/**
 * 将本地音频和附件载入制作台，同步波形、歌词与播放状态。
 */
export const useMusicImport = (
  props: Readonly<{ session: WorkspaceSession }>,
  stageParams: Ref<MusicStageParams>,
  isStageDragOver: Ref<boolean>,
  hooks: {
    flushEdits: (force?: boolean) => Promise<void>;
    cancelCoverLookup: () => void;
    resetTrackCover: () => void;
    setEmbeddedCover?: (file?: File) => void;
    importReference: MusicAssetsController['importReference'];
    handleUploadBackgroundImage: (file: File) => Promise<void>;
  }
): MusicImportController => {
  const projects = useMusicProjects();
  const { flushEdits, cancelCoverLookup, resetTrackCover, importReference, handleUploadBackgroundImage } = hooks;
  const audioInputRef = useTemplateRef<HTMLInputElement>('audioInputRef');
  const audioName = ref('');
  const audioDurationSec = ref(0);
  const hasLocalAudio = ref(false);
  const audioFailed = ref(false);
  const isLoadingAudio = ref(false);
  const loadingAudioName = ref('');
  let companionLrc: File | undefined;
  let currentAudioFile: File | undefined;
  let currentAudioId: string | undefined;
  let lyricRevision = 0;
  const waveformPeaks = ref<number[]>([]);
  const waveformStatus = ref('');
  let audioGeneration = 0;
  let rejectedGeneration = -1;
  let audioReady: Promise<void> | undefined;
  const lyrics = ref<MusicLyricLine[]>([]);
  const isMatchingLyrics = ref(false);
  const isOnlineLyricsEnabled = (): boolean =>
    typeof localStorage === 'undefined' || localStorage.getItem('prismreel.lyrics.online') !== 'false';

  const playback = useMusicPlayback(stageParams, audioDurationSec, hasLocalAudio, audioFailed);
  const { player, trim, currentTimeSec, pausePlayback } = playback;
  const applyLyrics = (text: string, description: string) => {
    const lines = parseLrc(text);
    if (!lines.length) {
      toast.warning('歌词文件中没有可识别的歌词。');
      return false;
    }
    handleUpdateLyrics(lines);
    if (description) toast.success(description);
    return true;
  };

  const handleAutoMatchLyrics = async (online = true) => {
    const file = companionLrc;
    const revision = ++lyricRevision;
    isMatchingLyrics.value = true;
    try {
      if (file) {
        const text = decodeLrcBytes(new Uint8Array(await file.arrayBuffer()));
        if (revision !== lyricRevision) return;
        if (applyLyrics(text, '已同步歌词「' + file.name + '」')) await flushEdits(true);
        return;
      }
      if (!currentAudioId) {
        toast.info('请先选择音频或导入歌词。');
        return;
      }
      const result = await getElectronApi()?.musicVisual.resolveLyrics({
        projectId: props.session.id,
        audioId: currentAudioId,
        trackTitle: stageParams.value.trackTitle,
        artist: stageParams.value.artist,
        durationSec: audioDurationSec.value,
        allowOnline: online,
      });
      if (revision !== lyricRevision || !result) return;
      if (!result.text) {
        toast.info(result.message);
        return;
      }
      if (applyLyrics(result.text, result.message)) await flushEdits(true);
    } catch {
      if (revision === lyricRevision) toast.error('无法读取或保存歌词。');
    } finally {
      if (revision === lyricRevision) isMatchingLyrics.value = false;
    }
  };
  const handleUpdateLyrics = (next: MusicLyricLine[]): void => {
    lyricRevision += 1;
    lyrics.value = next;
    stageParams.value = {
      ...stageParams.value,
      lyricsCleared: !next.length,
      lyricStyle:
        next.length && stageParams.value.lyricStyle === 'hidden' ? 'focus-depth' : stageParams.value.lyricStyle,
    };
    if (!next.length) companionLrc = undefined;
  };

  const handleTriggerAudioPick = (): void => {
    audioInputRef.value?.click();
  };

  const releaseLocalAudio = (): void => {
    audioGeneration += 1;
    audioReady = undefined;
    cancelCoverLookup();
    player.clearTrack();
    pausePlayback();
    hasLocalAudio.value = false;
    isLoadingAudio.value = false;
    loadingAudioName.value = '';
    currentAudioFile = undefined;
    hooks.setEmbeddedCover?.();
    currentAudioId = undefined;
    companionLrc = undefined;
    isMatchingLyrics.value = false;
    lyricRevision += 1;
  };

  const applyLocalAudioFile = (
    source: File | Promise<File>,
    savedTrim?: AudioTrimRange,
    savedAudioId?: string | null,
    lyricFile?: File
  ): void => {
    const generation = ++audioGeneration;
    const previousLyricRevision = ++lyricRevision;
    const initialTitle = stageParams.value.trackTitle,
      initialArtist = stageParams.value.artist;
    const api = getElectronApi();
    const projectId = props.session.id;
    player.cancelPendingLoad();
    player.pause();
    pausePlayback();
    cancelCoverLookup();
    // 恢复时先沿用工程记录。换歌期间保留原音轨、封面和歌词，避免自动保存写入空音轨。
    if (savedAudioId) currentAudioId = savedAudioId;
    if (savedTrim) trim.value = { ...savedTrim };
    isLoadingAudio.value = true;
    loadingAudioName.value = source instanceof File ? source.name : '';
    waveformStatus.value = source instanceof File ? '正在解析音轨与波形…' : '正在读取本地音轨…';
    let failureMessage = savedAudioId ? '无法恢复本地音频。' : '无法读取所选音频。';

    const load = async () => {
      const file = await source;
      if (generation !== audioGeneration) return;
      loadingAudioName.value = file.name;
      waveformStatus.value = '正在解析音轨与波形…';
      const bytes = await file.arrayBuffer();
      if (generation !== audioGeneration) return;
      const activate = await player.prepareAudioBytes(bytes, file.type);
      if (generation !== audioGeneration) return;
      let audioId = savedAudioId;
      if (!audioId && api?.musicVisual) {
        failureMessage = '无法保存所选音频，请检查本地存储空间。';
        waveformStatus.value = '正在写入工程素材…';
        const sourcePath = api.file.getPathForFile(file);
        audioId = (
          await api.musicVisual.importAudioAsset({
            projectId,
            fileName: file.name,
            ...(sourcePath ? { sourcePath } : { bytes: new Uint8Array(bytes) }),
          })
        ).audioId;
        if (generation !== audioGeneration) return;
        failureMessage = '无法读取所选音频。';
      }

      const track = activate();
      pausePlayback();
      currentAudioFile = file;
      hooks.setEmbeddedCover?.(readId3Cover(bytes, file.name));
      currentAudioId = audioId ?? undefined;
      audioName.value = file.name;
      audioFailed.value = false;
      hasLocalAudio.value = true;
      isLoadingAudio.value = false;
      loadingAudioName.value = '';
      if (!savedTrim) {
        resetTrackCover();
        if (lyricRevision === previousLyricRevision) {
          companionLrc = lyricFile;
          stageParams.value = { ...stageParams.value, lyricsCleared: false };
          lyrics.value = [];
        }
      }
      const bounds = resolveEffectiveClipBounds(track.durationSec, savedTrim);
      audioDurationSec.value = track.durationSec;
      waveformPeaks.value = Array.from(track.waveformPeaks);
      if (!savedAudioId || savedTrim?.endSec === 0)
        trim.value = {
          startSec: bounds.trimStartSec,
          endSec: bounds.trimEndSec,
          fadeInSec: savedTrim?.fadeInSec ?? 0,
          fadeOutSec: savedTrim?.fadeOutSec ?? 0,
        };
      playback.time = currentTimeSec.value = bounds.trimStartSec;
      waveformStatus.value = track.waveformPeaks.length ? '' : '离线波形分析不可用';
      if (audioId && !savedAudioId) projects.replace(projectId, { audioId });
      if (lyricFile && lyricRevision === previousLyricRevision) await handleAutoMatchLyrics(false);
      if (generation !== audioGeneration || !api?.musicVisual || !audioId) return;
      try {
        if (!savedAudioId) await flushEdits(true);
        else if (lyrics.value.length || stageParams.value.lyricsCleared) return;
        if (generation !== audioGeneration) return;
        const allowOnline =
          !savedAudioId &&
          !companionLrc &&
          lyricRevision === previousLyricRevision &&
          track.durationSec > 10 &&
          isOnlineLyricsEnabled();
        isMatchingLyrics.value = true;
        const info = await api.musicVisual.resolveLyrics({
          projectId,
          audioId,
          durationSec: track.durationSec,
          allowOnline,
        });
        if (generation !== audioGeneration) return;
        if (!savedAudioId) {
          const now = stageParams.value;
          stageParams.value = {
            ...now,
            trackTitle: !now.manualTrackTitle && now.trackTitle === initialTitle ? info.trackTitle : now.trackTitle,
            artist: !now.manualArtist && now.artist === initialArtist ? info.artist : now.artist,
          };
        }
        if (!companionLrc && lyricRevision === previousLyricRevision && !lyrics.value.length && info.text)
          applyLyrics(info.text, savedAudioId ? '' : info.message);
        if (!savedAudioId || info.text) await flushEdits(true);
      } catch {
        if (generation === audioGeneration) toast.warning('音频素材或伴随歌词无法保存。');
      } finally {
        if (generation === audioGeneration) isMatchingLyrics.value = false;
      }
    };
    audioReady = load().catch(() => {
      if (generation !== audioGeneration) return;
      player.cancelPendingLoad();
      rejectedGeneration = generation;
      isLoadingAudio.value = false;
      loadingAudioName.value = '';
      audioFailed.value = !player.hasLoadedTrack;
      waveformStatus.value = player.hasLoadedTrack && !waveformPeaks.value.length ? '离线波形分析不可用' : '';
      toast.error(failureMessage);
    });
  };

  /**
   * 换歌会替换正在等待的任务，只读取最后一次选择的音轨。
   */
  const waitForAudio = async () => {
    while (audioReady) {
      const pending = audioReady;
      await pending;
      if (pending === audioReady) break;
    }
  };

  const applyAttachments = async (attachments: readonly ComposerAttachment[]): Promise<string[]> => {
    const audio = attachments.find(({ kind, file }) => kind === 'audio' && file)?.file;
    const lyricsFile = findCompanionLrc(attachments, audio?.name ?? audioName.value);
    if (audio) applyLocalAudioFile(audio, undefined, undefined, lyricsFile);
    else if (lyricsFile) companionLrc = lyricsFile;
    const images = attachments.filter((item) => item.kind === 'image');
    const [ids] = await Promise.all([
      Promise.all(
        images.map(async (item) => {
          const source = item.file ?? item.localPath;
          if (!source) throw new Error('无法读取所选图片，请重新添加。');
          const { summary } = await importReference(source);
          return summary.assetId;
        })
      ),
      !audio && lyricsFile && handleAutoMatchLyrics(false),
    ]);
    return ids;
  };

  const prepareDirectorContext = async (attachments: readonly ComposerAttachment[]): Promise<string[]> => {
    const ids = await applyAttachments(attachments);
    await waitForAudio();
    if (
      audioFailed.value ||
      (rejectedGeneration === audioGeneration && attachments.some(({ kind }) => kind === 'audio'))
    )
      throw new Error('音轨读取失败，请重新选择音频后再试。');
    return ids;
  };

  const isImage = (file: File): boolean =>
    /^image\/(png|jpeg|webp)$/.test(file.type) || (!file.type && /\.(png|jpe?g|webp)$/i.test(file.name));

  const importStageFiles = async (files: File[]) => {
    const audio = files.find(
      (file) => file.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|ogg|aac)$/i.test(file.name)
    );
    const image = files.find(isImage);
    const candidates = files.filter((item) => /\.lrc$/i.test(item.name));
    const stem = (audio?.name ?? audioName.value).replace(/\.[^.]+$/, '').toLowerCase();
    const lyric =
      candidates.find((item) => item.name.slice(0, -4).toLowerCase() === stem) ??
      (candidates.length === 1 ? candidates[0] : undefined);
    if (audio) applyLocalAudioFile(audio, undefined, undefined, lyric);
    else if (lyric) companionLrc = lyric;
    if (!audio && !lyric && !image) toast.info('请导入音频、匹配的 LRC 或 PNG、JPEG、WebP 图片。');
    await Promise.all([image && handleUploadBackgroundImage(image), !audio && lyric && handleAutoMatchLyrics(false)]);
  };
  const handleAudioFileChange = (event: Event) => {
    const input = event.target as HTMLInputElement;
    void importStageFiles(Array.from(input.files ?? []));
    input.value = '';
  };
  const handleStageDrop = (event: DragEvent) => {
    isStageDragOver.value = false;
    void importStageFiles(Array.from(event.dataTransfer?.files ?? []));
  };

  /**
   * 舞台接收系统剪贴板中的图片。文本编辑、导演附件和浮层保留各自的粘贴语义。
   */
  const handleStagePaste = (event: ClipboardEvent): void => {
    if (event.defaultPrevented || !event.clipboardData?.files.length) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.closest('input, textarea, select, [role="textbox"], [role="dialog"], .prompt-composer'))
    )
      return;
    if (Array.from(document.querySelectorAll('[aria-modal="true"]')).some((dialog) => dialog.getClientRects().length))
      return;
    const image = Array.from(event.clipboardData.files).find(isImage);
    if (!image) return;
    event.preventDefault();
    void handleUploadBackgroundImage(image);
  };

  onMounted(() => window.addEventListener('paste', handleStagePaste));
  onBeforeUnmount(() => window.removeEventListener('paste', handleStagePaste));

  return {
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
    get currentAudioId() {
      return currentAudioId;
    },
    get currentAudioFile() {
      return currentAudioFile;
    },
    get companionLrc() {
      return companionLrc;
    },
    set companionLrc(file: File | undefined) {
      companionLrc = file;
    },
  };
};
