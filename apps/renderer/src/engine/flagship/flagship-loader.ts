import type { FlagshipRenderer, FlagshipSceneId } from './types';

export type FlagshipConstructor = new (canvas: HTMLCanvasElement, preserveDrawingBuffer?: boolean) => FlagshipRenderer;

export const isFlagshipSceneId = (id?: string): id is FlagshipSceneId =>
  id === 'vinyl-turntable-3d' || id === 'prism-wave-3d' || id === 'jiangnan-rain' || id === 'cassette-deck-3d';

/** 在首次使用对应场景时加载其独立渲染内核。 */
export const loadFlagshipRenderer = async (id: FlagshipSceneId): Promise<FlagshipConstructor> => {
  switch (id) {
    case 'vinyl-turntable-3d':
      return (await import(/* webpackChunkName: "vinyl-turntable" */ './vinyl-turntable')).VinylTurntableSceneRenderer;
    case 'prism-wave-3d':
      return (await import(/* webpackChunkName: "prism-wave" */ './prism-wave')).PrismWaveSceneRenderer;
    case 'jiangnan-rain':
      return (await import(/* webpackChunkName: "jiangnan-rain" */ './jiangnan-stage')).JiangnanRainSceneRenderer;
    case 'cassette-deck-3d':
      return (await import(/* webpackChunkName: "cassette-deck" */ './cassette-deck')).CassetteDeckSceneRenderer;
  }
};
