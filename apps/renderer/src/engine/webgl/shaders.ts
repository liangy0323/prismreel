import type { BuiltinMusicShaderId } from '@/types';
import { OCEAN_GLOW_FRAGMENT_SHADER } from './shaders/ocean-glow';
import { PRISM_AURORA_FRAGMENT_SHADER } from './shaders/prism-aurora';
import { RAIN_GLASS_FRAGMENT_SHADER } from './shaders/rain-glass';
import { VINYL_ORBIT_FRAGMENT_SHADER } from './shaders/vinyl-orbit';
import { SONIC_TERRAIN_FRAGMENT_SHADER } from './shaders/sonic-terrain';
import { SPECTRUM_MATRIX_FRAGMENT_SHADER } from './shaders/spectrum-matrix';
import { NEON_STAGE_FRAGMENT_SHADER } from './shaders/neon-stage';
import { VELVET_BOKEH_FRAGMENT_SHADER } from './shaders/velvet-bokeh';
import { MOLTEN_OBSIDIAN_FRAGMENT_SHADER } from './shaders/molten-obsidian';
import { GOLDEN_DUSK_FRAGMENT_SHADER } from './shaders/golden-dusk';
import { COSMIC_NEBULA_FRAGMENT_SHADER } from './shaders/cosmic-nebula';
import { INK_LANDSCAPE_FRAGMENT_SHADER } from './shaders/ink-landscape';
import { NEON_RAIN_STREET_FRAGMENT_SHADER } from './shaders/neon-rain-street';
import { MOON_TIDE_FRAGMENT_SHADER } from './shaders/moon-tide';

/**
 * 全屏三角形顶点着色器（单三角形覆盖整幅画布，避免两三角形接缝与多余顶点开销）
 */
export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/**
 * 内置电影级 WebGL2 GLSL 300 es 片段着色器注册表
 *
 * 包含 8 套主力音乐流派着色器（`prism-aurora`、`neon-stage`、`velvet-bokeh`、`molten-obsidian`、`golden-dusk`、`cosmic-nebula`、`ink-landscape`、`neon-rain-street`）
 * 以及 5 套历史项目兼容着色器（`ocean-glow`、`rain-glass`、`vinyl-orbit`、`sonic-terrain`、`spectrum-matrix`）。
 * 所有内置与 AI 生成着色器共用同一套音频驱动 Uniform 接口：
 * - `uRes`：画布像素宽高
 * - `uTime`：确定性渲染时间戳（秒）
 * - `uBass / uMid / uHigh / uBeat`：低/中/高频能量与鼓点冲击（0~1）
 * - `uPan`：8D 声场左右方位（-1~1）
 * - `uBright`：全局亮度与响应系数
 * - `uC0 / uC1 / uC2`：场景暗底 / 中调 / 辉光三阶色板
 */
export const BUILTIN_FRAGMENT_SHADERS: Record<BuiltinMusicShaderId, string> = {
  'moon-tide': MOON_TIDE_FRAGMENT_SHADER,
  'ocean-glow': OCEAN_GLOW_FRAGMENT_SHADER,
  'prism-aurora': PRISM_AURORA_FRAGMENT_SHADER,
  'rain-glass': RAIN_GLASS_FRAGMENT_SHADER,
  'vinyl-orbit': VINYL_ORBIT_FRAGMENT_SHADER,
  'sonic-terrain': SONIC_TERRAIN_FRAGMENT_SHADER,
  'spectrum-matrix': SPECTRUM_MATRIX_FRAGMENT_SHADER,
  'neon-stage': NEON_STAGE_FRAGMENT_SHADER,
  'velvet-bokeh': VELVET_BOKEH_FRAGMENT_SHADER,
  'molten-obsidian': MOLTEN_OBSIDIAN_FRAGMENT_SHADER,
  'golden-dusk': GOLDEN_DUSK_FRAGMENT_SHADER,
  'cosmic-nebula': COSMIC_NEBULA_FRAGMENT_SHADER,
  'ink-landscape': INK_LANDSCAPE_FRAGMENT_SHADER,
  'neon-rain-street': NEON_RAIN_STREET_FRAGMENT_SHADER,
};
