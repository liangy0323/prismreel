import type { Ref } from 'vue';
import { useMusicPlayback } from './use-music-playback';
import { decodeLrcBytes } from '@prismreel/shared';
import { useMusicProjects } from '@/stores/modules/music-projects';
import { resolveEffectiveClipBounds } from '@/engine/audio/clip-bounds';
import { getElectronApi } from '@/utils';
import { toast } from '@/composables';

import { findCompanionLrc, parseLrc } from '../data/lyrics';
import type {
  AudioTrimRange,
  ComposerAttachment,
  MusicLyricLine,
  MusicStageParams,
  WorkspaceSession,
  MusicImportController,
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
    importReference: (source: File | string) => Promise<unknown>;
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
  let companionLrc: File | undefined;
  let currentAudioFile: File | undefined;
  let currentAudioId: string | undefined;
  let lyricRevision = 0;
  const waveformPeaks = ref<number[]>([]);
  const waveformStatus = ref('');
  let audioGeneration = 0;
  let audioReady: Promise<void> | undefined;
  const lyrics = ref<MusicLyricLine[]>([]);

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
    currentAudioFile = undefined;
    currentAudioId = undefined;
    companionLrc = undefined;
    lyricRevision += 1;
  };

  const applyLocalAudioFile = (
    source: File | Promise<File>,
    savedTrim?: AudioTrimRange,
    savedAudioId?: string | null
  ): void => {
    releaseLocalAudio();
    currentAudioId = savedAudioId ?? undefined;
    const generation = audioGeneration;
    const previousLyricRevision = lyricRevision;
    const initialTitle = stageParams.value.trackTitle,
      initialArtist = stageParams.value.artist;
    if (!savedAudioId) resetTrackCover();
    const api = getElectronApi();
    const projectId = props.session.id;
    hasLocalAudio.value = true;
    audioName.value = source instanceof File ? source.name : '正在读取音轨…';
    audioFailed.value = false;
    audioDurationSec.value = 0;
    waveformPeaks.value = [];
    if (savedTrim) trim.value = { ...savedTrim };
    playback.time = currentTimeSec.value = savedTrim?.startSec ?? 0;
    waveformStatus.value = '正在分析音频…';

    const load = async () => {
      const file = await source;
      if (generation !== audioGeneration) return;
      currentAudioFile = file;
      audioName.value = file.name;
      const bytes = await file.arrayBuffer();
      if (generation !== audioGeneration) return;
      const track = await player.loadAudioBytes(bytes, file.type);
      if (generation !== audioGeneration) return;
      if (!savedTrim) {
        stageParams.value = { ...stageParams.value, lyricsCleared: false };
        if (lyricRevision === previousLyricRevision) lyrics.value = [];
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
      if (!api?.musicVisual) return;
      try {
        let audioId = savedAudioId;
        if (!audioId) {
          const sourcePath = api.file.getPathForFile(file);
          audioId = (
            await api.musicVisual.importAudioAsset({
              projectId,
              fileName: file.name,
              ...(sourcePath ? { sourcePath } : { bytes: new Uint8Array(bytes) }),
            })
          ).audioId;
          if (generation !== audioGeneration) return;
          currentAudioId = audioId;
          projects.replace(projectId, { audioId });
          await flushEdits(true);
        } else if (lyrics.value.length || stageParams.value.lyricsCleared) return;
        const info = await api.musicVisual.resolveLyrics({
          projectId,
          audioId,
          durationSec: track.durationSec,
          allowOnline:
            !savedAudioId &&
            !companionLrc &&
            lyricRevision === previousLyricRevision &&
            localStorage.getItem('prismreel.lyrics.online') === 'true',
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
          applyLyrics(info.text, '');
        if (!savedAudioId || info.text) await flushEdits(true);
      } catch {
        if (generation === audioGeneration) toast.warning('音频素材或伴随歌词无法保存。');
      }
    };
    audioReady = load().catch(() => {
      if (generation !== audioGeneration) return;
      currentAudioFile = undefined;
      audioFailed.value = true;
      hasLocalAudio.value = false;
      audioName.value = '';
      currentAudioId = undefined;
      waveformStatus.value = '';
      toast.error(savedAudioId ? '无法恢复本地音频。' : '无法读取所选音频。');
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

  const applyAttachments = async (attachments: readonly ComposerAttachment[]): Promise<void> => {
    const audio = attachments.find(({ kind, file }) => kind === 'audio' && file)?.file;
    if (audio) applyLocalAudioFile(audio);
    const lyricsFile = findCompanionLrc(attachments, audioName.value);
    if (lyricsFile) companionLrc = lyricsFile;
    await Promise.all([
      lyricsFile && handleAutoMatchLyrics(false),
      ...attachments
        .filter((item) => item.kind === 'image')
        .map(async (item) => {
          if (item.file) await importReference(item.file);
          else if (item.localPath) await importReference(item.localPath);
        }),
    ]);
  };

  const prepareDirectorContext = async (attachments: readonly ComposerAttachment[]): Promise<void> => {
    await applyAttachments(attachments);
    await waitForAudio();
    if (audioFailed.value) throw new Error('音轨读取失败，请重新选择音频后再试。');
  };

  const importStageFiles = async (files: File[]) => {
    const audio = files.find(
      (file) => file.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|ogg|aac)$/i.test(file.name)
    );
    const image = files.find((file) => /^image\/(png|jpeg|webp)$/.test(file.type));
    if (audio) applyLocalAudioFile(audio);
    const candidates = files.filter((item) => /\.lrc$/i.test(item.name));
    const stem = audioName.value.replace(/\.[^.]+$/, '').toLowerCase();
    const lyric =
      candidates.find((item) => item.name.slice(0, -4).toLowerCase() === stem) ??
      (candidates.length === 1 ? candidates[0] : undefined);
    if (lyric) companionLrc = lyric;
    if (!audio && !lyric && !image) toast.info('请导入音频、匹配的 LRC 或 PNG、JPEG、WebP 图片。');
    await Promise.all([image && handleUploadBackgroundImage(image), lyric && handleAutoMatchLyrics(false)]);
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

  return {
    playback,
    audioName,
    audioDurationSec,
    hasLocalAudio,
    audioFailed,
    waveformPeaks,
    waveformStatus,
    lyrics,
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
