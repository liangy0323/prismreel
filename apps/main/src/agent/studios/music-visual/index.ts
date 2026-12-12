import {
  MUSIC_GLSL_FENCE,
  MUSIC_SCENE_3D_FENCE,
  MUSIC_VISUAL_STUDIO_ID,
  sanitizeCustom3DScene,
  validateMusicFragment,
} from '@prismreel/shared';

import type { StudioDirectorDefinition } from '@/types';

import { formatMusicContext } from './context-formatter';
import { glslSpec, musicInstructions, originalInstructions, threeSceneSpec } from './instructions';
import { musicTools } from './tools';

const originalTools = Object.fromEntries(
  Object.entries(musicTools).filter(([name]) => name !== 'set_shader' && name !== 'set_visual_preset')
);

/**
 * 音乐视效工坊在既有编排器中的独立声明。
 */
export const musicVisualDirector: StudioDirectorDefinition = {
  studioId: MUSIC_VISUAL_STUDIO_ID,
  displayName: '音乐视效',
  role: '你是音乐舞台和动态场景导演。通过受控场景数据或 GLSL 创作有主题的画面。',
  instructions: musicInstructions,
  tools: musicTools,
  configureTurn: ({ visualIntent }) => {
    if (visualIntent === 'edit-inspiration') return { tools: musicTools, instructions: musicInstructions };
    return {
      tools: originalTools,
      instructions: originalInstructions(visualIntent === 'create'),
    };
  },
  artifactFences: [
    { name: MUSIC_GLSL_FENCE, description: glslSpec },
    { name: MUSIC_SCENE_3D_FENCE, description: threeSceneSpec },
  ],
  buildContext: formatMusicContext,
  validateArtifact: (block) => {
    if (block.fence === MUSIC_GLSL_FENCE) return validateMusicFragment(block.content);
    if (block.content.length > 100_000) return '3D 场景描述超长。';
    try {
      const checked = sanitizeCustom3DScene(JSON.parse(block.content) as unknown);
      return checked.diagnostics.join('；') || (checked.scene ? undefined : '场景缺少可渲染的网格。');
    } catch {
      return '3D 产物必须是完整合法的 JSON。';
    }
  },
};
