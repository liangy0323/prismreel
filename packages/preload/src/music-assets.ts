import { ipcRenderer } from 'electron';
import { MUSIC_ASSET_CHANNELS } from '@prismreel/shared';
import type { MusicAssetsAPI } from '@prismreel/shared';

/**
 * 通过固定 IPC 通道转发音频、图片、歌词和封面请求，由主进程校验素材访问权限。
 */
export const musicAssetsBridge: MusicAssetsAPI = {
  importAudioAsset: (input) => ipcRenderer.invoke(MUSIC_ASSET_CHANNELS.MUSIC_IMPORT_AUDIO_ASSET, input),
  readAudioFile: (input) => ipcRenderer.invoke(MUSIC_ASSET_CHANNELS.MUSIC_READ_AUDIO_FILE, input),
  resolveLyrics: (input) => ipcRenderer.invoke(MUSIC_ASSET_CHANNELS.MUSIC_RESOLVE_LYRICS, input),
  importImageAsset: (input) => ipcRenderer.invoke(MUSIC_ASSET_CHANNELS.MUSIC_IMPORT_IMAGE_ASSET, input),
  readImageAsset: (input) => ipcRenderer.invoke(MUSIC_ASSET_CHANNELS.MUSIC_READ_IMAGE_ASSET, input),
  listImageAssets: (input) => ipcRenderer.invoke(MUSIC_ASSET_CHANNELS.MUSIC_LIST_IMAGE_ASSETS, input),
  searchCover: (input) => ipcRenderer.invoke(MUSIC_ASSET_CHANNELS.MUSIC_SEARCH_COVER, input),
  resolveCover: (input) => ipcRenderer.invoke(MUSIC_ASSET_CHANNELS.MUSIC_RESOLVE_COVER, input),
};
