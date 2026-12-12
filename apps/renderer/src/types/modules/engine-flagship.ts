import type * as THREE from 'three';
import type { DedicatedMusicShaderId, ThemePalette } from '@prismreel/shared';
import type { ShaderAudioSample } from './engine-webgl';

/**
 * 磁带机按时钟驱动的传动件。
 */
export interface RotatingPart {
  /**
   * 旋转的三维节点
   */
  object: THREE.Object3D;
  /**
   * 旋转轴方向
   */
  axis: 'x' | 'z';
  /**
   * 相对主轴的转速比
   */
  ratio: number;
  /**
   * 初始相位偏移
   */
  phaseOffset: number;
}

/**
 * 表面底色、粗糙度与凹凸纹理，随所属场景一并释放。
 */
export interface PbrTextureBundle {
  /**
   * 基础颜色纹理
   */
  map: THREE.CanvasTexture;
  /**
   * 表面粗糙度纹理
   */
  roughnessMap: THREE.CanvasTexture;
  /**
   * 微表面高度纹理
   */
  bumpMap: THREE.CanvasTexture;
}

/**
 * 独立场景延迟加载后提供的渲染器构造入口。
 */
export type FlagshipConstructor = new (canvas: HTMLCanvasElement, preserveDrawingBuffer?: boolean) => FlagshipRenderer;

/**
 * 棱镜声浪环的变形参数及可复用顶点缓存。
 */
export interface WaveRingSpec {
  /**
   * 声浪环轴向位置
   */
  x: number;
  /**
   * 静止时的圆环半径
   */
  baseRadius: number;
  /**
   * 径向厚度
   */
  radialThickness: number;
  /**
   * 轴向厚度
   */
  axialThickness: number;
  /**
   * 主波峰个数
   */
  waveLobes: number;
  /**
   * 主波振幅
   */
  waveAmp: number;
  /**
   * 次级波振幅
   */
  secondaryAmp: number;
  /**
   * 初始相位偏移
   */
  phaseOffset: number;
  /**
   * 待更新的环形几何体
   */
  geometry: THREE.BufferGeometry;
  /**
   * 顶点坐标缓存
   */
  positions: Float32Array;
  /**
   * 顶点法线缓存
   */
  normals: Float32Array;
}

/**
 * 统一内置场景渲染器契约（兼容 2D WebGL2 GLSL 与 3D Three.js 场景）
 */
export interface FlagshipRenderer {
  /**
   * 独立场景标识
   */
  readonly sceneId: FlagshipSceneId;
  /**
   * 可选的后处理片段程序
   */
  readonly postFragmentShader?: string;
  /**
   * 当前设备是否可绘制该场景
   */
  readonly isSupported: boolean;
  /**
   * 在指定时间点绘制一帧
   */
  renderAt: (
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ) => void;
  /**
   * 读取静态封面图像
   */
  captureFrame: (
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number,
    mimeType?: 'image/jpeg' | 'image/png',
    quality?: number
  ) => string | null;
  /**
   * 释放画布和图形资源
   */
  dispose: () => void;
}

/**
 * 传入确定性 renderAt(timeSec, audio, state) 的完整纯数据渲染参数
 */
export interface FlagshipRenderParams {
  /**
   * 音频响应强度
   */
  intensity: number;
  /**
   * 场景时间倍率
   */
  speed: number;
  /**
   * 曝光补偿
   */
  exposure: number;
  /**
   * 四角暗化强度
   */
  vignette: number;
  /**
   * 舞台配色
   */
  palette: EnginePalette;
  /**
   * 宿主是否会合成泛光或颗粒，供场景预留高光余量。
   */
  postFxEnabled: boolean;
}

/**
 * 场景四通道氛围色板（纯数据对象，与框架完全解耦）
 */
export type EnginePalette = Pick<ThemePalette, 'bg' | 'c1' | 'c2' | 'accent'>;

/**
 * 确定性单帧音频能量采样快照（全部归一化至标准范围）
 */
export type RenderAudioFrame = ShaderAudioSample;

/**
 * 已实装真机渲染内核的内置场景唯一标识
 */
export type FlagshipSceneId = DedicatedMusicShaderId;

/**
 * 唱片沟槽的材质贴图，额外保存各向异性方向。
 */
export interface VinylGrooveTextureSet extends PbrTextureBundle {
  /**
   * 沟槽切线和反射强度
   */
  anisotropyMap: THREE.CanvasTexture;
}

/**
 * 唱机光束中的微尘初值，用于从任意播放时间还原轨迹。
 */
export interface DustSeed {
  /**
   * 粒子初始横坐标
   */
  baseX: number;
  /**
   * 粒子初始高度
   */
  baseY: number;
  /**
   * 粒子初始纵深
   */
  baseZ: number;
  /**
   * 上浮速度
   */
  speedY: number;
  /**
   * 漂移初始相位
   */
  driftPhase: number;
  /**
   * 横向漂移幅度
   */
  driftAmp: number;
  /**
   * 初始粒径
   */
  radius: number;
}
