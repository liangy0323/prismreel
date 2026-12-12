import { MUSIC_VISUAL_FLAGSHIPS, MUSIC_VISUAL_FLAGSHIP_SHADER_IDS } from '@prismreel/shared';
import type { MusicStageParams, WorkspaceSession } from '@/types';

/**
 * 为内置场景生成初始舞台参数，原创请求在生成完成前使用等待画面。
 */
export const createDefaultStageParams = (
  session: Pick<WorkspaceSession, 'title' | 'aspectRatio'> & Partial<Pick<WorkspaceSession, 'prompt'>>
): MusicStageParams => {
  const pending = Boolean(session.prompt?.trim());
  const defaultPalette = pending
    ? { bg: '#101012', c1: '#44444a', c2: '#96969c', accent: '#e2e2e6' }
    : { ...MUSIC_VISUAL_FLAGSHIPS['prism-aurora'].palette };
  return {
    aspectRatio: session.aspectRatio,
    shaderId: pending ? null : 'prism-aurora',
    enableSoundRail: false,
    intensity: 1,
    speed: 1,
    exposure: 0,
    vignette: 36,
    enableLyricGuard: true,
    lyricStyle: 'focus-depth',
    lyricScale: 1,
    lyricOffsetSec: 0,
    safeAreaPreset: 'none',
    palette: defaultPalette,
    trackTitle: session.title,
    artist: '',
    channelWatermark: '',
    audioFxPreset: 'off',
    audioFxIntensity: 0.72,
    playbackRate: 0.86,
    postFx: {
      preset: 'cinema',
      bloom: 0.44,
      grain: 0.28,
      chromaticOnBeat: 0.24,
      cameraPunch: 0.4,
    },
    cover: {
      enabled: false,
      source: 'custom',
      dataUrl: '',
      title: session.title,
      attribution: '',
      style: 'floating-card',
      placementMode: 'auto-ai',
      anchor: 'top-left',
      scale: 1,
      reason: '上传本地图像后可预览封面落位。',
      extractedPalette: defaultPalette,
    },
  };
};

/**
 * 从灵感条目生成可独立编辑和持久化的初始场景。
 */
export const createInspirationStage = (id: string, title: string): MusicStageParams => {
  const stage = createDefaultStageParams({ title, aspectRatio: '16:9' });
  const shaderId = MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.find((key) => MUSIC_VISUAL_FLAGSHIPS[key].demoId === id);
  if (!shaderId) throw new Error('找不到所选的内置灵感。');
  const palette = { ...MUSIC_VISUAL_FLAGSHIPS[shaderId].palette };
  return { ...stage, shaderId, palette, cover: { ...stage.cover, extractedPalette: { ...palette } } };
};
