import { MUSIC_GLSL_FENCE, MUSIC_SCENE_3D_FENCE } from '@prismreel/shared';
import type { DirectorToolDescriptor } from '@prismreel/shared';

const tool = (description: string, artifactFence?: string): DirectorToolDescriptor => ({ description, artifactFence });

/**
 * 制作台可落地的导演操作。领域执行器核对每项参数。
 */
export const musicTools = {
  set_visual_preset: tool(
    'args.preset 为 prism-aurora、neon-stage、velvet-bokeh、molten-obsidian、golden-dusk、cosmic-nebula、ink-landscape、neon-rain-street 之一。'
  ),
  set_custom_shader: tool('args.artifactKey 关联 glsl key=shader。创作新 2D 画面或编辑现有着色器。', MUSIC_GLSL_FENCE),
  set_custom_3d_scene: tool('args.artifactKey 关联 scene-3d key=scene，提交完整节点树。', MUSIC_SCENE_3D_FENCE),
  patch_3d_camera: tool('args 可以包含 position、lookAt、fov、lightIntensity、motion。'),
  set_palette: tool('args 可包含 bg、c1、c2、c3、accent，使用 HEX 色值。'),
  set_aspect_ratio: tool('args.aspectRatio 为 16:9、9:16 或 1:1。'),
  set_stage_params: tool('args 可包含 intensity、speed、exposure、vignette、enableSoundRail、safeAreaPreset。'),
  set_post_fx: tool('args 可包含 preset (clean、cinema、live-punch)、bloom、grain、chromaticOnBeat、cameraPunch。'),
  set_audio_fx: tool(
    'args 可包含 preset (off、8d-orbit、concert-hall、lofi-vinyl、slowed-reverb、muffled-room、bass-boost)、intensity、playbackRate。'
  ),
  set_lyrics_style: tool(
    'args 可包含 style (focus-depth、cinema-line、editorial-kinetic、hidden)、scale、offsetSec、enableLyricGuard。'
  ),
  set_cover_overlay: tool('args 可包含 enabled、style、placementMode、anchor、scale。仅可使用已导入的封面。'),
  set_storyboard: tool(
    'args 可包含 enabled、transition (crossfade、beat-flash、zoom-cut) 或完整 sections 数组（id、kind、label、startSec、endSec、transition、patch）。'
  ),
} as const;
