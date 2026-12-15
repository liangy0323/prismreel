export { sanitizeCustom3DScene, sanitizeCustom3DCameraPatch } from './modules/custom-3d-sanitizer';
export {
  applyCustom3DProgramPatch,
  computeCustom3DProgramDigest,
  validateCustom3DProgram,
} from './modules/custom-3d-program';
export {
  applyAudioDspPatch,
  normalizeAudioDsp,
  outputTimeToSourceTime,
  resolveAudioTiming,
  resolveEffectiveAudioDsp,
  sourceTimeToOutputTime,
  summarizeActiveAudioModules,
  validateAudioDsp,
} from './modules/audio-dsp';
export {
  estimateRenderedWavBytes,
  isIdentityAudioDsp,
  resolveAudioExportPlan,
  resolveExportAudioBitrate,
} from './modules/audio-export';
export { validateCustom3DGlsl, validateMusicFragment } from './modules/music-fragment';
export { decodeLrcBytes } from './modules/lrc';
export { stripLocalPathsFromText } from './modules/strip-local-paths';
