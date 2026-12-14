import { DEFAULT_MUSIC_POST_FX, MUSIC_VISUAL_FLAGSHIPS, MUSIC_VISUAL_FLAGSHIP_SHADER_IDS } from '@prismreel/shared';
import type { InspirationDemoItem, MusicStageParams, WorkspaceSession } from '@/types';

/**
 * 画布以焦点为可见区域中心，CSS 则按裁掉的宽高分配偏移。两边都在原图边缘停止移动。
 */
export const getArtworkPosition = (item: InspirationDemoItem, frameRatio: number): string | undefined => {
  if (!item.artworkFocus) return undefined;
  const { sourceRatio, focalX, focalY } = item.artworkFocus;
  const position = (focus: number, span: number) =>
    span >= 1 ? 50 : 100 * Math.min(1, Math.max(0, (focus - span / 2) / (1 - span)));
  return `${position(focalX, frameRatio / sourceRatio)}% ${position(focalY, sourceRatio / frameRatio)}%`;
};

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
    postFx: { ...DEFAULT_MUSIC_POST_FX },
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
