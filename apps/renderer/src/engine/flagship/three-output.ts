import { ACESFilmicToneMapping, SRGBColorSpace } from 'three';
import type { WebGLRenderer } from 'three';

/**
 * 在写入 8 位宿主纹理前完成显示变换，避免切换后期时改变颜色域。
 */
export const configureFlagshipColorOutput = (renderer: WebGLRenderer): void => {
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
};
