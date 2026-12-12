import { withOwnerAssets } from './asset-owner-queue';
import { MUSIC_ASSET_CHANNELS as channels } from '@prismreel/shared';
import type { MusicAssetsAPI } from '@prismreel/shared';
import { handleRendererRequest } from '../../ipc/renderer';
import { importAudioAsset, readLocalAudioFile, resolveMusicLyrics, locateAudio } from './audio-service';
import { importProjectImageAsset, readProjectImageAsset, listProjectImageAssets } from './asset-service';
import { resolveMusicCover, searchMusicCover } from './cover-service';

/**
 * 经可信顶层窗口守卫挂载工坊媒体与封面服务。
 */
export const registerMusicAssetHandlers = (exists: (id: string) => boolean, ready: Promise<unknown>): void => {
  const requireProject = (id: string) => {
    if (!exists(id)) throw new Error('工程不存在。');
  };
  const writeFor = <T>(id: string, task: () => Promise<T>): Promise<T> =>
    ready.then(() =>
      withOwnerAssets(id, () => {
        requireProject(id);
        return task();
      })
    );
  handleRendererRequest(
    channels.MUSIC_IMPORT_AUDIO_ASSET,
    (_win, input: Parameters<MusicAssetsAPI['importAudioAsset']>[0]) =>
      writeFor(input.projectId, () => importAudioAsset(input))
  );
  handleRendererRequest(
    channels.MUSIC_READ_AUDIO_FILE,
    async (_win, input: Parameters<MusicAssetsAPI['readAudioFile']>[0]) => {
      await ready;
      requireProject(input.projectId);
      return readLocalAudioFile(input);
    }
  );
  handleRendererRequest(
    channels.MUSIC_RESOLVE_LYRICS,
    async (_win, input: Parameters<MusicAssetsAPI['resolveLyrics']>[0]) => {
      await ready;
      requireProject(input.projectId);
      return resolveMusicLyrics(input);
    }
  );
  handleRendererRequest(
    channels.MUSIC_IMPORT_IMAGE_ASSET,
    (_win, input: Parameters<MusicAssetsAPI['importImageAsset']>[0]) =>
      writeFor(input.projectId, () => importProjectImageAsset(input))
  );
  handleRendererRequest(
    channels.MUSIC_READ_IMAGE_ASSET,
    async (_win, input: Parameters<MusicAssetsAPI['readImageAsset']>[0]) => {
      await ready;
      requireProject(input.projectId);
      return readProjectImageAsset(input);
    }
  );
  handleRendererRequest(
    channels.MUSIC_LIST_IMAGE_ASSETS,
    async (_win, input: Parameters<MusicAssetsAPI['listImageAssets']>[0]) => {
      await ready;
      requireProject(input);
      return listProjectImageAssets(input);
    }
  );
  handleRendererRequest(channels.MUSIC_SEARCH_COVER, (_win, input: Parameters<MusicAssetsAPI['searchCover']>[0]) =>
    searchMusicCover(input)
  );
  handleRendererRequest(
    channels.MUSIC_RESOLVE_COVER,
    async (_win, input: Parameters<MusicAssetsAPI['resolveCover']>[0]) => {
      await ready;
      requireProject(input.projectId);
      const localPath = input.audioId
        ? (await locateAudio({ projectId: input.projectId, audioId: input.audioId })).path
        : undefined;
      return resolveMusicCover({ ...input, localPath });
    }
  );
};
