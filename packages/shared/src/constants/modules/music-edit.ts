/**
 * 由音乐工坊在创作前解释用户指令的任务编号。
 */
export const MUSIC_EDIT_TASK = 'plan-music-edit';

/**
 * 每轮只能指定一种主画面操作，画幅、分镜与参数编辑可独立组合。
 */
export const MUSIC_VISUAL_OPERATIONS = [
  'keep',
  'image',
  'overlay',
  'shader',
  'scene-3d',
  'original',
  'preset',
  'answer',
  'clarify',
] as const;

/**
 * 可单独授权给生成阶段的辅助工具。切换主画面与指定资产只由宿主授权。
 */
export const MUSIC_EDIT_TOOLS = [
  'set_foreground_visibility',
  'set_palette',
  'set_stage_params',
  'set_post_fx',
  'set_audio_fx',
  'set_lyrics_style',
  'set_cover_overlay',
  'set_storyboard',
  'patch_3d_camera',
] as const;
