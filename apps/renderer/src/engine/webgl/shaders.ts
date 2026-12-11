import type { BuiltinMusicShaderId } from '@/types';
import fragment0 from './shaders/ocean-glow';
import fragment1 from './shaders/prism-aurora';
import fragment2 from './shaders/rain-glass';
import fragment3 from './shaders/vinyl-orbit';
import fragment4 from './shaders/sonic-terrain';
import fragment5 from './shaders/spectrum-matrix';
import fragment6 from './shaders/neon-stage';
import fragment7 from './shaders/velvet-bokeh';
import fragment8 from './shaders/molten-obsidian';
import fragment9 from './shaders/golden-dusk';
import fragment10 from './shaders/cosmic-nebula';
import fragment11 from './shaders/ink-landscape';
import fragment12 from './shaders/neon-rain-street';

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
  'ocean-glow': fragment0,
  'prism-aurora': fragment1,
  'rain-glass': fragment2,
  'vinyl-orbit': fragment3,
  'sonic-terrain': fragment4,
  'spectrum-matrix': fragment5,
  'neon-stage': fragment6,
  'velvet-bokeh': fragment7,
  'molten-obsidian': fragment8,
  'golden-dusk': fragment9,
  'cosmic-nebula': fragment10,
  'ink-landscape': fragment11,
  'neon-rain-street': fragment12,
};
