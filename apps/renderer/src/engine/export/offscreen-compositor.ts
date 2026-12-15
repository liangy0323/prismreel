import type { ExportPixelFormat, MusicVisualScene } from '@prismreel/shared';

import type {
  CompiledCompositeProgram,
  CompiledYuvPackProgram,
  EngineAudioFrame,
  ExportCanvasDimensions,
  ForegroundOverlayContext,
  OffscreenRenderTarget,
  ShaderTransitionSpec,
} from '@/types';

import { ForegroundCanvasRenderer } from '../canvas2d/foreground-renderer';
import { resizeRenderTarget, releaseRenderTarget } from '../webgl/framebuffer';
import { linkFragmentProgram } from '../webgl/program';
import { WebGLShaderRenderer } from '../webgl/shader-renderer';
import { COMPOSITE_RGBA_FRAGMENT_SHADER, computeYuv420PackDimensions, YUV420_PACK_FRAGMENT_SHADER } from './yuv-packer';

/**
 * 纯 TS 离屏双层高清视频帧合成器（仅供离线确定性 MP4 导出使用）
 *
 * 支持三条确定性管线：
 * 1. **WebCodecs GPU 零读回路径 (`renderCompositeFrame`)**：单 Pass 在 GPU 内合成背景 + 可选前景至 WebGL2 画布，直接供 `new VideoFrame(canvas)` 编码；
 * 2. **GPU YUV420p 打包路径 (`renderYuvFrame`)**：单 Pass 合成并打包 BT.709 YUV420p，复用读回缓冲零每帧分配；
 * 3. **RGBA 兼容兜底路径 (`renderRgbaFrame`)**：按需懒创建 2D 合成画布，非对齐尺寸或极端驱动无感降级。
 *
 * 全路径均经由 `ForegroundCanvasRenderer.hasVisibleContent` 统一判空：全隐藏前景帧跳过 2D 绘制与 8.3 MB/帧纹理上传，且绝不残留上一帧前景。
 */
export class OffscreenMusicCompositor {
  private readonly bgCanvas: HTMLCanvasElement;
  private readonly fgCanvas: HTMLCanvasElement;
  private readonly bgRenderer: WebGLShaderRenderer;
  private readonly fgRenderer: ForegroundCanvasRenderer;

  private compositeCanvas: HTMLCanvasElement | null = null;
  private compositeCtx: CanvasRenderingContext2D | null = null;
  private yuvProgram: CompiledYuvPackProgram | null = null;
  private compositeProgram: CompiledCompositeProgram | null = null;
  private yuvTarget: OffscreenRenderTarget | null = null;
  private fgTexture: WebGLTexture | null = null;
  private fgTexW = 0;
  private fgTexH = 0;
  private yuvReadbackBuffer: Uint8Array | null = null;
  private yuvPipelineReady = false;
  private compositePipelineReady = false;
  private isDisposed = false;

  /**
   * 创建独立的离屏双层合成管线，初始化 GPU YUV420p 打包与单 Pass RGBA 合成着色器
   */
  public constructor() {
    this.bgCanvas = document.createElement('canvas');
    this.fgCanvas = document.createElement('canvas');
    this.bgRenderer = new WebGLShaderRenderer(this.bgCanvas, true);
    this.fgRenderer = new ForegroundCanvasRenderer(this.fgCanvas);
    this.initGpuCompositePipelines();
  }

  /**
   * 返回离屏合成管线是否就绪（不依赖按需懒创建的 RGBA 降级画布）
   */
  public get isReady(): boolean {
    return !this.isDisposed && this.bgRenderer.isSupported && this.fgRenderer.isSupported;
  }

  /**
   * 返回当前实例是否支持 GPU 单 Pass RGBA 合成直出（供 WebCodecs 零读回路径使用）
   */
  public get supportsGpuCompositeCanvas(): boolean {
    return !this.isDisposed && this.compositePipelineReady && this.bgRenderer.isSupported;
  }

  /**
   * 按需载入舞台资源，保证第零帧使用指定场景（含程序化 3D 沙箱与受控纹理槽绑定）。
   */
  public prepareScene(
    scene: MusicVisualScene,
    transition?: ShaderTransitionSpec | null,
    slotImages?: Record<string, TexImageSource | null>,
    fromSlotImages?: Record<string, TexImageSource | null>
  ): Promise<void> {
    return this.bgRenderer.prepareScene(scene, transition, slotImages, fromSlotImages);
  }

  /**
   * 离线逐帧导出前等待当前帧的程序化 3D 沙箱求值完成，严禁拿上一帧补位。
   */
  public prepareFrame(
    timeSec: number,
    audioFrame: EngineAudioFrame,
    scene: MusicVisualScene,
    dims: ExportCanvasDimensions,
    transition?: ShaderTransitionSpec | null
  ): Promise<void> {
    if (this.isDisposed) return Promise.resolve();
    return this.bgRenderer.prepareFrame(scene, timeSec, audioFrame, dims.width, dims.height, transition);
  }

  /**
   * 查询指定输出分辨率下当前实例将采用的原始帧像素格式（满足 8×4 对齐且 GPU 打包就绪时返回 `yuv420p`，否则回退 `rgba`）
   */
  public resolvePixelFormat(dims: ExportCanvasDimensions): ExportPixelFormat {
    const pack = computeYuv420PackDimensions(dims.width, dims.height);
    const gl = this.bgRenderer.getContext();
    if (this.yuvPipelineReady && gl && pack && this.ensureYuvRenderTarget(gl, pack.packWidth, pack.packHeight)) {
      return 'yuv420p';
    }
    return 'rgba';
  }

  /**
   * WebCodecs 零读回 GPU 路径：在 GPU 内合成背景与可选前景直接输出至默认 WebGL2 画布，返回供 `new VideoFrame(canvas)` 采样的画布引用
   */
  public renderCompositeFrame(
    timeSec: number,
    audioFrame: EngineAudioFrame,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    dims: ExportCanvasDimensions,
    transition?: ShaderTransitionSpec | null,
    bgScale = 1
  ): HTMLCanvasElement {
    const gl = this.bgRenderer.getContext();
    const vao = this.bgRenderer.getExportGeometry().vao;
    if (!gl || !vao || !this.compositeProgram || this.isDisposed) {
      throw new Error('GPU 单 Pass 合成画布管线不可用。');
    }

    const bgTex = this.bgRenderer.renderFrameToTexture(
      scene,
      timeSec,
      audioFrame,
      dims.width,
      dims.height,
      transition,
      bgScale,
      overlay.backgroundImage ?? null,
      overlay
    );
    if (!bgTex) {
      throw new Error('WebGL2 背景离屏纹理渲染失败。');
    }

    const hasFg = this.fgRenderer.hasVisibleContent(scene, overlay);
    if (hasFg) {
      this.fgRenderer.renderFrame(
        timeSec,
        audioFrame,
        scene,
        overlay,
        dims.logicalWidth,
        dims.logicalHeight,
        dims.pixelRatio,
        transition
      );
      this.syncForegroundTexture(gl, dims.width, dims.height);
    }

    if (this.bgCanvas.width !== dims.width || this.bgCanvas.height !== dims.height) {
      this.bgCanvas.width = dims.width;
      this.bgCanvas.height = dims.height;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, dims.width, dims.height);
    gl.bindVertexArray(vao);
    gl.useProgram(this.compositeProgram.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, bgTex);
    gl.uniform1i(this.compositeProgram.uBgTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fgTexture);
    gl.uniform1i(this.compositeProgram.uFgTex, 1);

    gl.uniform2i(this.compositeProgram.uVideoSize, dims.width, dims.height);
    gl.uniform1i(this.compositeProgram.uHasFg, hasFg ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.bgCanvas;
  }

  /**
   * 高速 GPU 原始帧路径：单 Pass 在 GPU 内完成背景 + 可选前景预乘 Alpha 合成并直接读出紧致 BT.709 YUV420p 字节流
   */
  public renderYuvFrame(
    timeSec: number,
    audioFrame: EngineAudioFrame,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    dims: ExportCanvasDimensions,
    transition?: ShaderTransitionSpec | null,
    bgScale = 1
  ): ArrayBuffer {
    const gl = this.bgRenderer.getContext();
    const vao = this.bgRenderer.getExportGeometry().vao;
    const packDims = computeYuv420PackDimensions(dims.width, dims.height);
    if (!gl || !vao || !this.yuvProgram || !packDims || this.isDisposed) {
      throw new Error('GPU YUV420p 离屏合成管线不可用。');
    }

    // 1. 在 GPU 离屏纹理渲染背景（零默认画布拷贝，完整支持内置图片背景纹理与双着色器转场）
    const bgTex = this.bgRenderer.renderFrameToTexture(
      scene,
      timeSec,
      audioFrame,
      dims.width,
      dims.height,
      transition,
      bgScale,
      overlay.backgroundImage ?? null,
      overlay
    );
    if (!bgTex) {
      throw new Error('WebGL2 背景离屏纹理渲染失败。');
    }

    // 2. 前景非空时绘制 HiDPI Canvas 2D 并上传至预乘 Alpha 纹理槽；全隐藏帧直接跳过 8.3 MB 上传
    const hasFg = this.fgRenderer.hasVisibleContent(scene, overlay);
    if (hasFg) {
      this.fgRenderer.renderFrame(
        timeSec,
        audioFrame,
        scene,
        overlay,
        dims.logicalWidth,
        dims.logicalHeight,
        dims.pixelRatio,
        transition
      );
      this.syncForegroundTexture(gl, dims.width, dims.height);
    }

    // 3. 确保 YUV420p 打包 FBO 尺寸与当前分辨率匹配
    if (!this.ensureYuvRenderTarget(gl, packDims.packWidth, packDims.packHeight)) {
      throw new Error('无法分配 GPU YUV420p 打包帧缓冲。');
    }

    // 4. 单 Pass 在 GPU 内完成背景 + 可选前景预乘 Alpha 合成 + BT.709 YUV420p 打包
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.yuvTarget!.framebuffer);
    gl.viewport(0, 0, packDims.packWidth, packDims.packHeight);
    gl.bindVertexArray(vao);
    gl.useProgram(this.yuvProgram.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, bgTex);
    gl.uniform1i(this.yuvProgram.uBgTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fgTexture);
    gl.uniform1i(this.yuvProgram.uFgTex, 1);

    gl.uniform2i(this.yuvProgram.uVideoSize, dims.width, dims.height);
    gl.uniform1i(this.yuvProgram.uHasFg, hasFg ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 5. 复用读回缓冲避免每帧分配 3.11 MB 引发 GC 抖动（MessagePort 结构化克隆会同步拷贝载荷）
    if (!this.yuvReadbackBuffer || this.yuvReadbackBuffer.byteLength !== packDims.byteLength) {
      this.yuvReadbackBuffer = new Uint8Array(packDims.byteLength);
    }
    const out = this.yuvReadbackBuffer;
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    gl.readPixels(0, 0, packDims.packWidth, packDims.packHeight, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out.buffer as ArrayBuffer;
  }

  /**
   * 兼容兜底路径：确定性渲染并合成指定时刻的整帧高清 RGBA 像素缓冲区（按需懒创建 2D 合成画布）
   */
  public renderRgbaFrame(
    timeSec: number,
    audioFrame: EngineAudioFrame,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    dims: ExportCanvasDimensions,
    transition?: ShaderTransitionSpec | null
  ): ArrayBuffer {
    if (this.isDisposed) {
      throw new Error('离屏视频帧合成器已释放或不可用。');
    }
    const ctx = this.ensureCompositeContext();
    if (!ctx || !this.compositeCanvas) {
      throw new Error('无法初始化 RGBA 兜底合成画布。');
    }

    if (this.compositeCanvas.width !== dims.width || this.compositeCanvas.height !== dims.height) {
      this.compositeCanvas.width = dims.width;
      this.compositeCanvas.height = dims.height;
    }

    const bgRendered = this.bgRenderer.renderFrame(
      scene,
      timeSec,
      audioFrame,
      dims.width,
      dims.height,
      transition,
      overlay.backgroundImage ?? null,
      overlay
    );
    if (!bgRendered) throw new Error('WebGL2 背景画面渲染失败。');

    const hasFg = this.fgRenderer.hasVisibleContent(scene, overlay);
    if (hasFg) {
      this.fgRenderer.renderFrame(
        timeSec,
        audioFrame,
        scene,
        overlay,
        dims.logicalWidth,
        dims.logicalHeight,
        dims.pixelRatio,
        transition
      );
    }

    ctx.fillStyle = scene.palette.bg || '#05080f';
    ctx.fillRect(0, 0, dims.width, dims.height);
    ctx.drawImage(this.bgCanvas, 0, 0, dims.width, dims.height);
    if (hasFg) {
      ctx.drawImage(this.fgCanvas, 0, 0, dims.width, dims.height);
    }

    const imageData = ctx.getImageData(0, 0, dims.width, dims.height);
    return imageData.data.buffer;
  }

  /**
   * 释放离屏 WebGL2 上下文、纹理与全部临时画布显存
   */
  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;

    const gl = this.bgRenderer.getContext();
    if (gl) {
      if (this.yuvProgram) {
        gl.deleteProgram(this.yuvProgram.program);
        this.yuvProgram = null;
      }
      if (this.compositeProgram) {
        gl.deleteProgram(this.compositeProgram.program);
        this.compositeProgram = null;
      }
      releaseRenderTarget(gl, this.yuvTarget);
      this.yuvTarget = null;
      if (this.fgTexture) {
        gl.deleteTexture(this.fgTexture);
        this.fgTexture = null;
      }
    }

    this.yuvReadbackBuffer = null;
    this.bgRenderer.dispose();
    this.fgRenderer.dispose();
    this.bgCanvas.width = 0;
    this.bgCanvas.height = 0;
    this.fgCanvas.width = 0;
    this.fgCanvas.height = 0;
    if (this.compositeCanvas) {
      this.compositeCanvas.width = 0;
      this.compositeCanvas.height = 0;
      this.compositeCanvas = null;
      this.compositeCtx = null;
    }
  }

  /**
   * 懒创建 RGBA 兜底合成画布（常规 GPU YUV / WebCodecs 导出不分配此缓冲）
   */
  private ensureCompositeContext(): CanvasRenderingContext2D | null {
    if (this.compositeCtx) {
      return this.compositeCtx;
    }
    this.compositeCanvas = document.createElement('canvas');
    this.compositeCtx = this.compositeCanvas.getContext('2d', {
      alpha: false,
      willReadFrequently: true,
    });
    return this.compositeCtx;
  }

  /**
   * 初始化共享前景纹理槽、GPU YUV420p 打包程序与单 Pass RGBA 合成程序
   */
  private initGpuCompositePipelines(): void {
    const gl = this.bgRenderer.getContext();
    const vertexShader = this.bgRenderer.getExportGeometry().vertex;
    if (!gl || !vertexShader) {
      return;
    }

    const fgTex = gl.createTexture();
    if (!fgTex) {
      return;
    }
    gl.bindTexture(gl.TEXTURE_2D, fgTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // 初始化 1×1 透明占位纹理，防止采样器绑定未初始化纹理产生 WebGL 警告。
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.fgTexture = fgTex;

    const yuvLinked = linkFragmentProgram(gl, vertexShader, YUV420_PACK_FRAGMENT_SHADER);
    if (yuvLinked.program) {
      this.yuvProgram = {
        program: yuvLinked.program,
        uBgTex: gl.getUniformLocation(yuvLinked.program, 'uBgTex'),
        uFgTex: gl.getUniformLocation(yuvLinked.program, 'uFgTex'),
        uVideoSize: gl.getUniformLocation(yuvLinked.program, 'uVideoSize'),
        uHasFg: gl.getUniformLocation(yuvLinked.program, 'uHasFg'),
      };
      this.yuvPipelineReady = true;
    }

    const compLinked = linkFragmentProgram(gl, vertexShader, COMPOSITE_RGBA_FRAGMENT_SHADER);
    if (compLinked.program) {
      this.compositeProgram = {
        program: compLinked.program,
        uBgTex: gl.getUniformLocation(compLinked.program, 'uBgTex'),
        uFgTex: gl.getUniformLocation(compLinked.program, 'uFgTex'),
        uVideoSize: gl.getUniformLocation(compLinked.program, 'uVideoSize'),
        uHasFg: gl.getUniformLocation(compLinked.program, 'uHasFg'),
      };
      this.compositePipelineReady = true;
    }
  }

  /**
   * 同步上传当前帧前景 Canvas 2D 至 WebGL2 预乘 Alpha 纹理（尺寸未变时走 texSubImage2D 零重分配）
   */
  private syncForegroundTexture(gl: WebGL2RenderingContext, width: number, height: number): void {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fgTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);

    if (this.fgTexW !== width || this.fgTexH !== height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.fgCanvas);
      this.fgTexW = width;
      this.fgTexH = height;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.fgCanvas);
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  }

  /**
   * 懒创建或按需调整 YUV420p 打包 FBO 目标尺寸
   */
  private ensureYuvRenderTarget(gl: WebGL2RenderingContext, packW: number, packH: number): boolean {
    this.yuvTarget = resizeRenderTarget(gl, this.yuvTarget, packW, packH);
    return this.yuvTarget !== null;
  }
}
