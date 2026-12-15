import { DEFAULT_MUSIC_VISUAL_SCENE } from '@prismreel/shared';
import type { MusicStageParams, MusicVisualScene, StageCompositionMetrics } from '@prismreel/shared';

import type { EngineAudioFrame, ForegroundOverlayContext, ShaderCompileResult, ShaderTransitionSpec } from '@/types';

import { ForegroundCanvasRenderer } from './canvas2d/foreground-renderer';
import { sampleStageCompositionMetrics } from './cover/cover-composer';
import { resolveStageResolution } from './render-dimensions';
import { createPostFxForPreset } from './webgl/post-fx';
import { DEFAULT_PREVIEW_AUDIO_SAMPLE, WebGLShaderRenderer } from './webgl/shader-renderer';

/**
 * 音乐视效统一确定性双层渲染内核
 *
 * 严格遵循 `.rules/render-engine.md` 的核心契约：
 * - 唯一真入口为 `renderAt(timeSec, audioFrame, scene, overlay)`；
 * - 背景由 WebGL2 GLSL 300 es 着色器驱动，前景由 HiDPI Canvas 2D 托管；
 * - 100% 纯 TypeScript，零 Vue / Pinia / Electron 依赖，可直接服务实时 60fps 舞台与未来离线导出。
 */
export class MusicVisualEngine {
  private readonly bgCanvas: HTMLCanvasElement;
  private readonly fgCanvas: HTMLCanvasElement;
  private readonly bgRenderer: WebGLShaderRenderer;
  private readonly fgRenderer: ForegroundCanvasRenderer;
  private isDisposed = false;

  /**
   * 绑定舞台背景 WebGL2 画布与透明前景 Canvas 2D 画布
   *
   * @param bgCanvas WebGL2 背景画布
   * @param fgCanvas HiDPI 前景排版与歌词画布
   * @param preserveDrawingBuffer 若需同步对背景画布执行像素读取/截帧，可传 true
   */
  public constructor(bgCanvas: HTMLCanvasElement, fgCanvas: HTMLCanvasElement, preserveDrawingBuffer = false) {
    this.bgCanvas = bgCanvas;
    this.fgCanvas = fgCanvas;
    this.bgRenderer = new WebGLShaderRenderer(bgCanvas, preserveDrawingBuffer);
    this.fgRenderer = new ForegroundCanvasRenderer(fgCanvas);
  }

  /**
   * 在绘制第一帧前装入当前舞台与转场所需的离屏渲染器。
   */
  public clearScene(): void {
    this.bgRenderer.clearScene();
  }

  public prepareScene(
    scene: MusicVisualScene,
    transition?: ShaderTransitionSpec | null,
    slotImages?: Record<string, TexImageSource | null>,
    fromSlotImages?: Record<string, TexImageSource | null>
  ): Promise<void> {
    return this.bgRenderer.prepareScene(scene, transition, slotImages, fromSlotImages);
  }

  /**
   * 异步准备当前帧的程序化 3D 沙箱状态；普通 2D、旗舰与旧版 3D 场景直接零开销返回。
   */
  public prepareFrame(
    timeSec: number,
    audioFrame: EngineAudioFrame,
    scene: MusicVisualScene,
    devicePixelRatio = 2,
    transition?: ShaderTransitionSpec | null
  ): Promise<void> {
    if (this.isDisposed) return Promise.resolve();
    const size = resolveStageResolution(scene.aspectRatio, devicePixelRatio);
    return this.bgRenderer.prepareFrame(scene, timeSec, audioFrame, size.bgWidth, size.bgHeight, transition);
  }

  /**
   * 返回 WebGL2 背景管线是否初始化成功。
   */
  public get isWebGLSupported(): boolean {
    return this.bgRenderer.isSupported;
  }

  /**
   * 编译校验自定义 GLSL 300 es 片段着色器（供 AI 视觉导演自检修复闭环使用）
   *
   * @param fragmentSource GLSL 300 es 片段着色器源码
   * @param previous 重写前的源码，仅替换已有着色器时比较采样帧
   * @param stage 取目标舞台的合成方式、画幅和色板，避免依赖用户素材
   */
  public compileCustomShader(fragmentSource: string, previous?: string, stage?: MusicStageParams): ShaderCompileResult {
    // 新光效还要通过实际叠加入口的链接检查，避免原始程序通过但合成时缺层。
    if (stage?.shaderId === 'image-backdrop' && fragmentSource !== previous) {
      const overlay = this.bgRenderer.compileProgram('overlay-probe', fragmentSource, true);
      if (!overlay.ok) return overlay;
    }
    const result = this.bgRenderer.compileProgram('custom', fragmentSource);
    const gl = this.bgRenderer.getContext();
    if (!result.ok || !gl) return result;
    try {
      const drawn = this.bgRenderer.renderFrame(
        { ...DEFAULT_MUSIC_VISUAL_SCENE, shaderId: 'custom', customFragmentShader: fragmentSource },
        0,
        DEFAULT_PREVIEW_AUDIO_SAMPLE,
        160,
        90
      );
      if (!drawn || gl.isContextLost() || gl.getError() !== gl.NO_ERROR) {
        return { ok: false, error: '自定义 GLSL 未能通过 WebGL2 试绘。' };
      }
      if (previous === fragmentSource || (!previous && stage?.shaderId !== 'image-backdrop')) return result;
      const current = this.sampleShaderFrames(gl, fragmentSource, stage);
      // 滤色只看 RGB。全黑即使输出不透明，叠在图片上也没有效果。
      const mask = stage?.shaderId === 'image-backdrop' ? 0x00ffffff : 0xffffffff;
      if (stage?.shaderId === 'image-backdrop' && !current.some((frame) => frame.some((pixel) => (pixel & mask) !== 0)))
        return { ok: false, error: '光效在静音和强拍试绘中均为全黑，未能在底图上产生可见变化。' };
      if (!previous) return result;
      // 旧源码无法编译时没有可比的基准，允许新程序修复损坏的舞台。
      if (!this.bgRenderer.compileProgram('custom', previous).ok) return result;
      const baseline = this.sampleShaderFrames(gl, previous, stage);
      const changed = current.some((frame, i) => frame.some((pixel, j) => ((pixel ^ baseline[i][j]) & mask) !== 0));
      return changed ? result : { ok: false, error: '静音和强拍采样帧均未检测到像素变化，请检查实际绘制逻辑。' };
    } catch {
      return { ok: false, error: '自定义 GLSL 未能通过 WebGL2 试绘。' };
    }
  }

  /**
   * 在独立试绘画布上对比同一组输入，关闭后期，只读着色器自身的输出。
   * 小帧采样可能漏掉仅在其他时刻、音频条件或更高分辨率下才出现的变化。
   */
  private sampleShaderFrames(gl: WebGL2RenderingContext, source: string, stage?: MusicStageParams): Uint32Array[] {
    const scene: MusicVisualScene = {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      shaderId: 'custom',
      customFragmentShader: source,
      aspectRatio: stage?.aspectRatio ?? DEFAULT_MUSIC_VISUAL_SCENE.aspectRatio,
      palette: stage
        ? { ...stage.palette, c3: stage.palette.c3 ?? stage.palette.c2 }
        : DEFAULT_MUSIC_VISUAL_SCENE.palette,
      postFx: createPostFxForPreset('clean'),
    };
    const { bgWidth, bgHeight } = resolveStageResolution(scene.aspectRatio);
    const width = bgWidth / 6;
    const height = bgHeight / 6;
    const samples = [
      { time: 0, audio: { bass: 0, mid: 0, high: 0, beat: 0, pan: 0 } },
      { time: 1.5, audio: { bass: 1, mid: 0.65, high: 0.8, beat: 1, pan: 0.4 } },
    ];
    return samples.map(({ time, audio }) => {
      gl.clear(gl.COLOR_BUFFER_BIT);
      const drawn = this.bgRenderer.renderFrame(scene, time, audio, width, height);
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (!drawn || gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error('试绘帧读取失败。');
      return new Uint32Array(pixels.buffer);
    });
  }

  /**
   * 在当前舞台的实际背景管线上校验独立 3D 场景（同时支持旧版声明式 JSON 与新版程序化 3D 沙箱试绘）。
   */
  public compileCustom3DScene(
    scene: MusicVisualScene,
    meta?: Pick<ForegroundOverlayContext, 'trackTitle' | 'artist'>,
    slotImages?: Record<string, TexImageSource | null>,
    clipDurationSec?: number
  ): Promise<ShaderCompileResult> {
    return this.bgRenderer.compileCustom3DScene(scene, meta, slotImages, clipDurationSec);
  }

  /**
   * 确定性渲染指定时间点的完整双层音乐视效画面
   *
   * @param timeSec 当前渲染时刻（秒）
   * @param audioFrame 当前帧音频能量、32 段频谱与 8D 方位特征
   * @param scene 当前场景视觉参数快照
   * @param overlay 前景曲目文案、频道印记、8D 开关与单语歌词快照
   * @param devicePixelRatio 宿主设备像素比，用于提升前景文字锐利度
   */
  public renderAt(
    timeSec: number,
    audioFrame: EngineAudioFrame,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    devicePixelRatio = 2,
    transition?: ShaderTransitionSpec | null
  ): boolean {
    if (this.isDisposed) {
      return false;
    }

    const size = resolveStageResolution(scene.aspectRatio, devicePixelRatio);
    const bgRendered = this.bgRenderer.renderFrame(
      scene,
      timeSec,
      audioFrame,
      size.bgWidth,
      size.bgHeight,
      transition,
      overlay.backgroundImage ?? null,
      overlay
    );
    const fgRendered = this.fgRenderer.renderFrame(
      timeSec,
      audioFrame,
      scene,
      overlay,
      size.fgWidth,
      size.fgHeight,
      size.pixelRatio,
      transition
    );

    return bgRendered && fgRendered;
  }

  /**
   * 同步绘制一帧不带封面的纯背景+前景画面并即刻采样 3×3 九宫格亮度分布，供 AI 智能择位精准感知画布真实暗区
   *
   * @param timeSec 当前采样时刻（秒）
   * @param audioFrame 当前音频帧特征
   * @param scene 当前场景配置
   * @param overlay 前景文案与歌词上下文
   * @param devicePixelRatio 像素倍率
   */
  public sampleCompositionMetrics(
    timeSec: number,
    audioFrame: EngineAudioFrame,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    devicePixelRatio = 1
  ): StageCompositionMetrics | null {
    if (this.isDisposed) {
      return null;
    }

    // 采样前临时剥离旧封面，确保测量的是真实背景着色器与排版构图
    const probeScene: MusicVisualScene = scene.cover ? { ...scene, cover: { ...scene.cover, enabled: false } } : scene;
    const probeOverlay: ForegroundOverlayContext = { ...overlay, coverImage: null };
    if (!this.renderAt(timeSec, audioFrame, probeScene, probeOverlay, Math.min(1, devicePixelRatio))) return null;
    return sampleStageCompositionMetrics(this.bgCanvas, this.fgCanvas);
  }

  /**
   * 释放双层渲染器持有的全部 WebGL2 与 Canvas 资源
   */
  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    this.bgRenderer.dispose();
    this.fgRenderer.dispose();
  }
}
