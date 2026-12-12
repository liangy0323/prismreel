import { ACESFilmicToneMapping, LinearSRGBColorSpace, NoToneMapping, SRGBColorSpace, type WebGLRenderer } from 'three';

import { usesLinearFlagshipOutput } from './flagship-color';
import type { FlagshipRenderParams } from './types';

/** 后期使用原型 RGBA8 线性纹理的色值，纯净直通保留场景原有的 ACES/sRGB 显示变换。 */
export const configureFlagshipColorOutput = (renderer: WebGLRenderer, state: FlagshipRenderParams): void => {
  const linear = usesLinearFlagshipOutput(state.postFx.enabled, state.vignette);
  const colorSpace = linear ? LinearSRGBColorSpace : SRGBColorSpace;
  if (renderer.outputColorSpace !== colorSpace) renderer.outputColorSpace = colorSpace;
  renderer.toneMapping = linear ? NoToneMapping : ACESFilmicToneMapping;
};
