import type { MusicPostFxConfig, MusicVisualScene } from '@prismreel/shared';

import { isPostFxActive, resolvePostFxConfig } from '../webgl/post-fx';
import { isFlagshipSceneId, loadFlagshipRenderer } from './flagship-loader';
import type { FlagshipRenderer, FlagshipSceneId, RenderAudioFrame } from '@/types';

const cleanOutput = { enabled: false, bloom: 0, grain: 0, chromaticOnBeat: 0, cameraPunch: 0 };

/**
 * 一个纹理槽位最多持有一套独立渲染器，上下文随场景退出释放。
 */
export class FlagshipSceneHost {
  private id: FlagshipSceneId | null = null;
  private renderer: FlagshipRenderer | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private generation = 0;
  private disposed = false;
  private pending = Promise.resolve();

  public constructor(
    private readonly load = loadFlagshipRenderer,
    private readonly createCanvas = () => document.createElement('canvas')
  ) {}

  public get postFragmentShader(): string | undefined {
    return this.renderer?.postFragmentShader;
  }

  public prepare(shaderId?: string): Promise<void> {
    const id = isFlagshipSceneId(shaderId) ? shaderId : null;
    if (this.disposed || id === this.id) return this.pending;
    this.release();
    this.id = id;
    const generation = ++this.generation;
    this.pending = id
      ? this.load(id)
          .then((Renderer) => {
            if (this.generation !== generation) return;
            const canvas = this.createCanvas();
            const renderer = new Renderer(canvas, true);
            if (!renderer.isSupported) {
              renderer.dispose();
              throw new Error('无法初始化旗舰舞台 ' + id);
            }
            this.canvas = canvas;
            this.renderer = renderer;
          })
          .catch((cause: unknown) => {
            if (this.generation !== generation) return;
            this.id = null;
            this.pending = Promise.resolve();
            throw cause;
          })
      : Promise.resolve();
    return this.pending;
  }

  public renderAt(
    scene: MusicVisualScene,
    time: number,
    audio: RenderAudioFrame,
    width: number,
    height: number,
    fx: MusicPostFxConfig = resolvePostFxConfig(scene.postFx)
  ): HTMLCanvasElement | null {
    if (!this.renderer || scene.shaderId !== this.id) return null;
    this.renderer.renderAt(
      time,
      audio,
      {
        intensity: scene.intensity,
        speed: scene.speed,
        exposure: scene.exposure ?? 0,
        vignette: scene.vignette ?? 36,
        palette: scene.palette,
        postFx: isPostFxActive(fx) ? { ...cleanOutput, enabled: true, cameraPunch: fx.cameraPunch } : cleanOutput,
      },
      width,
      height
    );
    return this.canvas;
  }

  private release(): void {
    this.renderer?.dispose();
    this.renderer = null;
    this.canvas = null;
  }

  public dispose(): void {
    this.disposed = true;
    this.generation++;
    this.release();
    this.id = null;
    this.pending = Promise.resolve();
  }
}
