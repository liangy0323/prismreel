import { MUSIC_EDIT_TOOLS, MUSIC_VISUAL_OPERATIONS } from '../../constants/modules/music-edit';
import type { MusicEditPlan, MusicImageEdit } from '../../types/modules/music-edit';

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const frameLimits = {
  zoom: [0.25, 3],
  scaleBy: [0.01, 12],
  overlayOpacity: [0, 0.45],
  focalX: [0, 1],
  focalY: [0, 1],
  dim: [0, 0.85],
  blur: [0, 1],
  drift: [0, 1],
  beatZoom: [0, 1],
  panParallax: [0, 1],
} as const;

/**
 * 工具与旧规划器共享的图片构图参数边界。
 */
export const isMusicImageEdit = (frame: unknown): frame is MusicImageEdit => {
  if (!record(frame) || ('zoom' in frame && 'scaleBy' in frame)) return false;
  return Object.entries(frame).every(([key, value]) => {
    if (key === 'fitMode') return value === 'cover' || value === 'contain';
    if (!Object.hasOwn(frameLimits, key) || typeof value !== 'number' || !Number.isFinite(value)) return false;
    const [min, max] = frameLimits[key as keyof typeof frameLimits];
    return value >= min && value <= max;
  });
};

/**
 * 主进程和渲染进程共用的边界检查。只接受声明过的操作和数值，不从自然语言中猜测缺失字段。
 */
export const parseMusicEditPlan = (value: unknown): MusicEditPlan | undefined => {
  if (
    !record(value) ||
    Object.keys(value).some((key) => !['visual', 'photos', 'frame', 'replace', 'aspectRatio', 'tools'].includes(key))
  )
    return;
  const { visual, photos = [], frame, replace, aspectRatio, tools = [] } = value;
  if (
    !MUSIC_VISUAL_OPERATIONS.some((op) => op === visual) ||
    !Array.isArray(photos) ||
    !photos.every((role) => role === 'background' || role === 'reference') ||
    !Array.isArray(tools) ||
    !tools.every((tool) => MUSIC_EDIT_TOOLS.some((name) => name === tool)) ||
    (replace !== undefined && typeof replace !== 'boolean') ||
    (aspectRatio !== undefined && aspectRatio !== '16:9' && aspectRatio !== '9:16' && aspectRatio !== '1:1') ||
    (frame !== undefined && !isMusicImageEdit(frame))
  )
    return;
  if (visual === 'answer' || visual === 'clarify') {
    if (frame || replace || tools.length || aspectRatio || photos.includes('background')) return;
  }
  if (frame && visual !== 'image' && visual !== 'overlay') return;
  if (photos.filter((role) => role === 'background').length > 1) return;
  return { visual: visual as MusicEditPlan['visual'], photos, tools: [...new Set(tools)], frame, replace, aspectRatio };
};

/**
 * 从一个已验证的目标派生工具清单，供提示构建与动作执行独立核对。
 */
export const musicPlanTools = (plan: MusicEditPlan): string[] => {
  const tools: string[] = [...plan.tools];
  switch (plan.visual) {
    case 'original':
      return ['set_custom_shader', 'set_custom_3d_scene', ...tools];
    case 'scene-3d':
      return ['set_custom_3d_scene', ...tools];
    case 'shader':
    case 'overlay':
      return ['set_custom_shader', ...tools];
    case 'preset':
      return ['set_shader', 'set_visual_preset', ...tools];
    case 'clarify':
    case 'answer':
      return [];
    default:
      return tools;
  }
};
