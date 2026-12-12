import type { DedicatedMusicShaderId, ThemePalette } from '@prismreel/shared';
import type { ShaderAudioSample } from '@/types';

/**
 * 已实装真机渲染内核的内置场景唯一标识
 */
export type FlagshipSceneId = DedicatedMusicShaderId;

/**
 * 确定性单帧音频能量采样快照（全部归一化至标准范围）
 */
export type RenderAudioFrame = ShaderAudioSample;

/**
 * 场景四通道氛围色板（纯数据对象，与框架完全解耦）
 */
export type EnginePalette = Pick<ThemePalette, 'bg' | 'c1' | 'c2' | 'accent'>;

/**
 * 电影后期渲染参数
 */
export interface EnginePostFx {
  enabled: boolean;
  bloom: number;
  grain: number;
  chromaticOnBeat: number;
  cameraPunch: number;
}

/**
 * 传入确定性 renderAt(timeSec, audio, state) 的完整纯数据渲染参数
 */
export interface FlagshipRenderParams {
  intensity: number;
  speed: number;
  exposure: number;
  vignette: number;
  palette: EnginePalette;
  postFx: EnginePostFx;
}

/**
 * 统一内置场景渲染器契约（兼容 2D WebGL2 GLSL 与 3D Three.js 场景）
 */
export interface FlagshipRenderer {
  readonly sceneId: FlagshipSceneId;
  readonly postFragmentShader?: string;
  readonly isSupported: boolean;
  renderAt: (
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ) => void;
  captureFrame: (
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number,
    mimeType?: 'image/jpeg' | 'image/png',
    quality?: number
  ) => string | null;
  dispose: () => void;
}
