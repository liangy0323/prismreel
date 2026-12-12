import {
  MUSIC_DIRECTOR_SHADER_IDS,
  MUSIC_FOREGROUND_LABELS,
  MUSIC_FOREGROUND_LAYERS,
  MUSIC_GLSL_FENCE,
  MUSIC_SCENE_3D_FENCE,
} from '@prismreel/shared';
import type { DirectorToolDescriptor } from '@prismreel/shared';

const tool = (description: string, artifactFence?: string): DirectorToolDescriptor => ({ description, artifactFence });

const builtinShaderList = MUSIC_DIRECTOR_SHADER_IDS.join('、');
const foregroundFields = MUSIC_FOREGROUND_LAYERS.map((key) => key + '（' + MUSIC_FOREGROUND_LABELS[key] + '）').join(
  '、'
);

/**
 * 制作台可落地的导演操作。领域执行器核对每项参数。
 */
export const musicTools = {
  set_shader: tool('args.shaderId 选择旗舰或内置着色器：' + builtinShaderList),
  set_visual_preset: tool('args.preset 使用同一内置着色器编号：' + builtinShaderList),
  set_custom_shader: tool('args.artifactKey 关联 glsl key=shader。创作新 2D 画面或编辑现有着色器。', MUSIC_GLSL_FENCE),
  set_custom_3d_scene: tool('args.artifactKey 关联 scene-3d key=scene，提交完整节点树。', MUSIC_SCENE_3D_FENCE),
  set_background_image: tool(
    'args.assetId 必须是工程图片 ID。fitMode 为 contain 完整显示或 cover 铺满裁切。zoom 0.25 到 3，完整显示用 contain 和 1，缩小可低于 1。overlayOpacity 0 到 0.45 控制光效强度。focalX、focalY、dim、blur、drift、beatZoom、panParallax 均在 0 到 1 之间，未修改字段省略。'
  ),
  set_foreground_visibility: tool(
    '独立显示或隐藏成片前景。仅传要调整的布尔字段，true 显示，false 隐藏。可选 ' +
      foregroundFields +
      '。只控制画面显示，声音由 set_audio_fx 独立处理。'
  ),
  patch_3d_camera: tool('只调整自定义三维舞台的镜头与光照。可包含 position、lookAt、fov、lightIntensity、motion。'),
  set_palette: tool('调整舞台色板。可包含 bg、c1、c2、c3、accent，使用 HEX 色值。'),
  set_aspect_ratio: tool('设置画幅。aspectRatio 为 16:9、9:16 或 1:1。'),
  set_stage_params: tool('调整舞台参数。可包含 intensity、speed、exposure（-30 至 30）、vignette、safeAreaPreset。'),
  set_post_fx: tool('调整画面后期。可包含 preset (clean、cinema、live-punch)、bloom、grain。'),
  set_audio_fx: tool(
    '切换实际听到的声场及播放速率，仅在用户要求更改声音时使用。可包含 preset (off、8d-orbit、concert-hall、lofi-vinyl、slowed-reverb、muffled-room、bass-boost)、intensity、playbackRate（仅慢放 0.78 至 0.94）。'
  ),
  set_lyrics_style: tool(
    '调整歌词排版、时间和保护。可包含 style (focus-depth、cinema-line、editorial-kinetic、hidden)、scale、offsetSec、enableLyricGuard。'
  ),
  set_cover_overlay: tool('调整已导入封面的样式和位置。可包含 enabled、style、placementMode、anchor、scale。'),
  set_storyboard: tool(
    'args 可包含 enabled、transition (crossfade、beat-flash、zoom-cut) 或完整 sections 数组（id、kind、label、startSec、endSec、transition、patch）。patch 可省略或用空对象，非空仅允许 intensity（0.2 至 1.6）和 speed（0.3 至 2.0）。'
  ),
} as const;
