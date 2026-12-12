import { afterEach, expect, it, rs } from '@rstest/core';
import { createPinia } from 'pinia';
import { createSSRApp, ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { toast } from '../../src/composables';
import { createDefaultStageParams } from '../../src/data/music-inspirations';
import { analyzePcmAudio } from '../../src/engine/audio/pcm-analyzer';
import { useMusicImport } from '../../src/views/music-visual/composables/use-music-import';

afterEach(() => {
  rs.restoreAllMocks();
  rs.unstubAllGlobals();
});

it('新音频解码完成但入库失败时，保留旧文件、播放状态和持久化标识', async () => {
  let fail!: () => void;
  const importAudioAsset = rs.fn(
    () =>
      new Promise((_, reject) => {
        fail = () => reject(new Error('写入失败'));
      })
  );
  rs.stubGlobal('window', {
    electronAPI: { musicVisual: { importAudioAsset }, file: { getPathForFile: () => '' } },
  });
  rs.spyOn(toast, 'error').mockReturnValue(0);
  const session = {
    id: 'project',
    title: '原曲',
    aspectRatio: '16:9' as const,
    prompt: '',
    sourceLabel: '',
    studioLabel: '',
    durationLabel: '',
  };
  const stage = ref(createDefaultStageParams(session));
  const resetTrackCover = rs.fn();
  const flushEdits = rs.fn(async () => {});
  let media!: ReturnType<typeof useMusicImport>;
  const app = createSSRApp({
    setup() {
      media = useMusicImport({ session }, stage, ref(false), {
        flushEdits,
        resetTrackCover,
        cancelCoverLookup: rs.fn(),
        importReference: async () => {
          throw new Error('未预期的图片导入');
        },
        handleUploadBackgroundImage: async () => {},
      });
      return () => null;
    },
  });
  app.use(createPinia());
  await renderToString(app);

  const player = media.playback.player;
  const track = analyzePcmAudio(new Float32Array(16000), 16000);
  const activate = rs.fn(() => track);
  rs.spyOn(player, 'prepareAudioBytes').mockResolvedValue(activate);
  rs.spyOn(player, 'hasLoadedTrack', 'get').mockReturnValue(true);
  const original = new File(['original'], 'original.wav');
  const trim = { startSec: 0.1, endSec: 0.9, fadeInSec: 0, fadeOutSec: 0 };
  media.lyrics.value = [{ timeSec: 0.2, text: '原歌词' }];
  media.applyLocalAudioFile(original, trim, 'audio-original');
  await media.waitForAudio();

  media.applyLocalAudioFile(new File(['next'], 'next.wav'));
  await rs.waitFor(() => expect(importAudioAsset).toHaveBeenCalledOnce());
  expect(media.currentAudioId).toBe('audio-original');
  expect(media.currentAudioFile).toBe(original);
  fail();
  await media.waitForAudio();
  expect(activate).toHaveBeenCalledOnce();
  expect(media.currentAudioId).toBe('audio-original');
  expect(media.currentAudioFile).toBe(original);
  expect(media.audioName.value).toBe(original.name);
  expect(media.audioFailed.value).toBe(false);
  expect(media.playback.trim.value).toEqual(trim);
  expect(media.lyrics.value[0]?.text).toBe('原歌词');
  expect(resetTrackCover).not.toHaveBeenCalled();
  expect(flushEdits).not.toHaveBeenCalled();
});

it('导入超过 10 秒的新音频时默认自动联网匹配歌词，并尊重用户关闭偏好', async () => {
  const resolveLyrics = rs.fn(async () => ({
    trackTitle: '暗号',
    artist: '周杰伦',
    source: 'lrclib' as const,
    text: '[00:12.00]可是你却说',
    message: '已从 LRCLIB 匹配同步歌词',
  }));
  const importAudioAsset = rs.fn(async () => ({ audioId: 'audio-new', fileName: '周杰伦 - 暗号_L.mp3' }));
  const storage = new Map<string, string>();
  rs.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  rs.stubGlobal('window', {
    electronAPI: { musicVisual: { importAudioAsset, resolveLyrics }, file: { getPathForFile: () => '' } },
  });
  rs.spyOn(toast, 'success').mockReturnValue(0);
  const session = {
    id: 'project',
    title: '新曲',
    aspectRatio: '16:9' as const,
    prompt: '',
    sourceLabel: '',
    studioLabel: '',
    durationLabel: '',
  };
  const stage = ref(createDefaultStageParams(session));
  let media!: ReturnType<typeof useMusicImport>;
  const app = createSSRApp({
    setup() {
      media = useMusicImport({ session }, stage, ref(false), {
        flushEdits: rs.fn(async () => {}),
        resetTrackCover: rs.fn(),
        cancelCoverLookup: rs.fn(),
        importReference: async () => {
          throw new Error('未预期的图片导入');
        },
        handleUploadBackgroundImage: async () => {},
      });
      return () => null;
    },
  });
  app.use(createPinia());
  await renderToString(app);

  const longTrack = { ...analyzePcmAudio(new Float32Array(16000), 16000), durationSec: 271 };
  rs.spyOn(media.playback.player, 'prepareAudioBytes').mockResolvedValue(() => longTrack);

  media.applyLocalAudioFile(new File(['song'], '周杰伦 - 暗号_L.mp3'));
  await media.waitForAudio();
  expect(resolveLyrics).toHaveBeenCalledWith(expect.objectContaining({ allowOnline: true, durationSec: 271 }));
  expect(media.lyrics.value[0]?.text).toBe('可是你却说');
  expect(media.isMatchingLyrics.value).toBe(false);

  storage.set('prismreel.lyrics.online', 'false');
  media.applyLocalAudioFile(new File(['song2'], '周杰伦 - 暗号_L.mp3'));
  await media.waitForAudio();
  expect(resolveLyrics).toHaveBeenLastCalledWith(expect.objectContaining({ allowOnline: false }));
});
