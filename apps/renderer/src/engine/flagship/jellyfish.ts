import { createJellyfishPreview } from '../three/jellyfish/renderer';
import type { FlagshipRenderer, FlagshipRenderParams, RenderAudioFrame } from '@/types';

/**
 * 原画预览和制作台共用单只水母模型，时间完全由宿主播放头驱动。
 */
export class JellyfishRenderer implements FlagshipRenderer {
  public readonly sceneId = 'jellyfish-3d';
  private readonly stage: ReturnType<typeof createJellyfishPreview>;

  public constructor(
    private readonly canvas: HTMLCanvasElement,
    preserveDrawingBuffer = false
  ) {
    this.stage = createJellyfishPreview(canvas, preserveDrawingBuffer);
  }

  public get isSupported(): boolean {
    return this.stage.isSupported();
  }

  public renderAt(time: number, _audio: RenderAudioFrame, state: FlagshipRenderParams, width: number, height: number) {
    this.stage.resize(width, height, 1);
    this.stage.renderAt(time * state.speed, state);
  }

  public captureFrame(
    time: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number,
    mimeType: 'image/jpeg' | 'image/png' = 'image/png',
    quality = 0.95
  ) {
    this.renderAt(time, audio, state, width, height);
    return this.canvas.toDataURL(mimeType, quality);
  }

  public dispose() {
    this.stage.dispose();
  }
}
