import type { MusicVisualScene } from '@prismreel/shared';
import { isPostFxActive, resolvePostFxConfig } from '../webgl/post-fx';

/** 原型启用电影后期或手动暗角时，以线性 RGBA8 色值作为后期输入。 */
export const usesLinearFlagshipOutput = (hasEffects: boolean, vignette = 36): boolean =>
  hasEffects || Math.abs((vignette - 36) / 64) > 0.01;

/** 三维场景走线性输入时在宿主纹理采样处单次应用曝光，其余路径已经应用曝光。 */
export const flagshipTextureExposure = (scene: MusicVisualScene): number => {
  if (!scene.exposure || scene.shaderId === 'jiangnan-rain') return 1;
  return usesLinearFlagshipOutput(isPostFxActive(resolvePostFxConfig(scene.postFx)), scene.vignette)
    ? 2 ** (scene.exposure * 0.025)
    : 1;
};
