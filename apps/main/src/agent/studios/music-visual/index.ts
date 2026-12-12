import {
  MUSIC_EDIT_TASK,
  musicPlanTools,
  parseMusicEditPlan,
  MUSIC_GLSL_FENCE,
  MUSIC_SCENE_3D_FENCE,
  MUSIC_VISUAL_STUDIO_ID,
  sanitizeCustom3DScene,
  validateMusicFragment,
} from '@prismreel/shared';

import type { StudioDirectorDefinition } from '@/types';

import { formatMusicContext } from './context-formatter';
import { glslSpec, musicInstructions, originalInstructions, presetInstructions, threeSceneSpec } from './instructions';
import { planMusicEdit } from './edit-planner';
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
  tasks: { [MUSIC_EDIT_TASK]: planMusicEdit },
  configureTurn: ({ visualIntent, editPlan }) => {
    const inspiration = visualIntent === 'edit-inspiration';
    const catalog = inspiration ? musicTools : originalTools;
    const instructions = inspiration ? musicInstructions : originalInstructions(visualIntent === 'create');
    if (editPlan === undefined) return { tools: catalog, instructions };
    const plan = parseMusicEditPlan(editPlan);
    const allowed = plan ? musicPlanTools(plan) : [];
    const tools = Object.fromEntries(Object.entries(musicTools).filter(([key]) => allowed.includes(key)));
    const scoped: string[] =
      plan?.visual === 'answer' ? [] : [...(plan?.visual === 'preset' ? presetInstructions : instructions)];
    if (plan?.visual === 'scene-3d') scoped.push('本轮只交付三维场景树。静音和强拍时都要保持主体入镜。');
    if (plan?.visual === 'overlay') scoped.push('底图由宿主绑定和构图。仅生成一个稀疏的音乐光效层，留出主体空间。');
    if (plan?.visual === 'answer') scoped.push('本轮只回答问题，结合当前实际参数解释，不会修改画面。');
    return {
      tools,
      instructions: scoped,
      artifactFences: [
        ...(allowed.includes('set_custom_shader') ? [{ name: MUSIC_GLSL_FENCE, description: glslSpec }] : []),
        ...(allowed.includes('set_custom_3d_scene')
          ? [{ name: MUSIC_SCENE_3D_FENCE, description: threeSceneSpec }]
          : []),
      ],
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
