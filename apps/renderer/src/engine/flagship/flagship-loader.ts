import type { FlagshipConstructor, FlagshipSceneId } from '@/types';

/**
 * 判断场景是否由独立舞台渲染器处理，兼容旧工程的场景标识。
 */
export const isFlagshipSceneId = (id?: string): id is FlagshipSceneId =>
  id === 'vinyl-turntable-3d' ||
  id === 'starry-piano-3d' ||
  id === 'summer-train' ||
  id === 'prism-wave-3d' ||
  id === 'jiangnan-rain' ||
  id === 'cassette-deck-3d' ||
  id === 'dj-stage-3d';

/**
 * 在首次使用对应场景时加载其独立渲染内核。
 */
export const loadFlagshipRenderer = async (id: FlagshipSceneId): Promise<FlagshipConstructor> => {
  switch (id) {
    case 'vinyl-turntable-3d':
      return (await import(/* webpackChunkName: "vinyl-turntable" */ './vinyl-turntable')).VinylTurntableSceneRenderer;
    case 'starry-piano-3d':
      return (await import(/* webpackChunkName: "starry-piano" */ './starry-piano')).StarryPianoRenderer;
    case 'summer-train':
      return (await import(/* webpackChunkName: "summer-train" */ './summer-train')).loadSummerTrainRenderer();
    case 'prism-wave-3d':
      return (await import(/* webpackChunkName: "prism-wave" */ './prism-wave')).PrismWaveSceneRenderer;
    case 'jiangnan-rain':
      return (await import(/* webpackChunkName: "jiangnan-rain" */ './jiangnan-stage')).loadJiangnanRenderer();
    case 'dj-stage-3d':
      return (await import(/* webpackChunkName: "dj-stage" */ './dj-stage')).DjStageRenderer;
    case 'cassette-deck-3d':
      return (await import(/* webpackChunkName: "cassette-deck" */ './cassette-deck')).CassetteDeckSceneRenderer;
  }
};
