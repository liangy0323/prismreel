/**
 * 音乐视效受控媒体与封面请求通道。
 */
export const MUSIC_ASSET_CHANNELS = {
  MUSIC_IMPORT_AUDIO_ASSET: 'music:importAudioAsset',
  MUSIC_READ_AUDIO_FILE: 'music:readAudioFile',
  MUSIC_RESOLVE_LYRICS: 'music:resolveLyrics',
  MUSIC_IMPORT_IMAGE_ASSET: 'music:importImageAsset',
  MUSIC_READ_IMAGE_ASSET: 'music:readImageAsset',
  MUSIC_LIST_IMAGE_ASSETS: 'music:listImageAssets',
  MUSIC_SEARCH_COVER: 'music:searchCover',
  MUSIC_RESOLVE_COVER: 'music:resolveCover',
} as const;
