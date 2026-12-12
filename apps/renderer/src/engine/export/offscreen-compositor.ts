import type { ExportPixelFormat, MusicVisualScene } from '@prismreel/shared';

import type {
  CompiledYuvPackProgram,
  EngineAudioFrame,
  ExportCanvasDimensions,
  ForegroundOverlayContext,
  ShaderTransitionSpec,
} from '@/types';

import { ForegroundCanvasRenderer } from '../canvas2d/foreground-renderer';
import { WebGLShaderRenderer } from '../webgl/shader-renderer';
import { linkFragmentProgram } from '../webgl/program';
import { resizeRenderTarget, releaseRenderTarget } from '../webgl/framebuffer';
import type { OffscreenRenderTarget } from '@/types';
import { computeYuv420PackDimensions, YUV420_PACK_FRAGMENT_SHADER } from './yuv-packer';

/**
 * 纯 TS 离屏双层高清视频帧合成器（仅供离线确定性 MP4 导出使用）
 *
 * 优先走全 GPU 高速路径：
 * 1. WebGL2 离屏纹理渲染背景（支持按画质档位自适应 Pass 1 体积渲染倍率，Pass 2 胶片颗粒与前景文字始终 100% 原生分辨率）；
 * 2. 预乘 Alpha 上传前景 HiDPI Canvas 2D 纹理（消除文字半透明暗边）；
 * 3. 单 Pass GPU 合成并打包 BT.601 YUV420p，直接 `gl.readPixels` 读出；
 * 4. 极端驱动不支持 FBO 时自动无感降级为原有 RGBA 软件合成路径，保证 100% 稳定。
 */
export class OffscreenMusicCompositor {
  private readonly bgCanvas: HTMLCanvasElement;
  private readonly fgCanvas: HTMLCanvasElement;
  private readonly compositeCanvas: HTMLCanvasElement;
  private readonly compositeCtx: CanvasRenderingContext2D | null;
  private readonly bgRenderer: WebGLShaderRenderer;
  private readonly fgRenderer: ForegroundCanvasRenderer;

  private yuvProgram: CompiledYuvPackProgram | null = null;
  private yuvTarget: OffscreenRenderTarget | null = null;
  private fgTexture: WebGLTexture | null = null;
  private fgTexW = 0;
  private fgTexH = 0;
  private yuvPipelineReady = false;
  private isDisposed = false;

  /**
   * 创建独立的离屏双层合成管线，并初始化 GPU 一步合成 YUV420p 加速着色器
   */
  public constructor() {
    this.bgCanvas = document.createElement('canvas');
    this.fgCanvas = document.createElement('canvas');
    this.compositeCanvas = document.createElement('canvas');
    this.compositeCtx = this.compositeCanvas.getContext('2d', {
      alpha: false,
      willReadFrequently: true,
    });
    this.bgRenderer = new WebGLShaderRenderer(this.bgCanvas, true);
    this.fgRenderer = new ForegroundCanvasRenderer(this.fgCanvas);
    this.yuvPipelineReady = this.initYuvPackPipeline();
  }

  /**
   * 返回离屏合成管线是否就绪（含 WebGL2 背景与前景 2D 上下文）
   */
  public get isReady(): boolean {
    return !this.isDisposed && this.compositeCtx !== null && this.bgRenderer.isSupported && this.fgRenderer.isSupported;
  }

  /** 按需载入舞台资源，保证第零帧使用指定场景。 */
  public prepareScene(scene: MusicVisualScene, transition?: ShaderTransitionSpec | null): Promise<void> {
    return this.bgRenderer.prepareScene(scene, transition);
  }

  /**
   * 查询指定输出分辨率下当前实例将采用的像素格式（满足 8×4 对齐且 GPU 打包就绪时返回 `yuv420p`，否则回退 `rgba`）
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
   * 高速 GPU 路径：单 Pass 在 GPU 内完成背景 + 前景预乘 Alpha 合成并直接读出紧致 BT.601 YUV420p 字节流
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

    // 2. 绘制前景 HiDPI Canvas 2D（同步传入转场信息以在强拍闪切时保护文字对比度），并以预乘 Alpha 上传至 GPU 纹理槽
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

    // 3. 确保 YUV420p 打包 FBO 尺寸与当前分辨率匹配
    if (!this.ensureYuvRenderTarget(gl, packDims.packWidth, packDims.packHeight)) {
      throw new Error('无法分配 GPU YUV420p 打包帧缓冲。');
    }

    // 4. 单 Pass 在 GPU 内完成背景 + 前景预乘 Alpha 合成 + BT.601 YUV420p 打包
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
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 5. 直接读回紧致 YUV420p 字节
    const out = new Uint8Array(packDims.byteLength);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    gl.readPixels(0, 0, packDims.packWidth, packDims.packHeight, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out.buffer;
  }

  /**
   * 兼容兜底路径：确定性渲染并合成指定时刻的整帧高清 RGBA 像素缓冲区
   */
  public renderRgbaFrame(
    timeSec: number,
    audioFrame: EngineAudioFrame,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    dims: ExportCanvasDimensions,
    transition?: ShaderTransitionSpec | null
  ): ArrayBuffer {
    const ctx = this.compositeCtx;
    if (!ctx || this.isDisposed) {
      throw new Error('离屏视频帧合成器已释放或不可用。');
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

    if (!bgRendered) throw new Error('WebGL2 背景画面渲染失败。');

    ctx.fillStyle = scene.palette.bg || '#05080f';
    ctx.fillRect(0, 0, dims.width, dims.height);
    ctx.drawImage(this.bgCanvas, 0, 0, dims.width, dims.height);
    ctx.drawImage(this.fgCanvas, 0, 0, dims.width, dims.height);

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
      releaseRenderTarget(gl, this.yuvTarget);
      this.yuvTarget = null;
      if (this.fgTexture) {
        gl.deleteTexture(this.fgTexture);
        this.fgTexture = null;
      }
    }

    this.bgRenderer.dispose();
    this.fgRenderer.dispose();
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.bgCanvas.width = 0;
    this.bgCanvas.height = 0;
    this.fgCanvas.width = 0;
    this.fgCanvas.height = 0;
    this.compositeCanvas.width = 0;
    this.compositeCanvas.height = 0;
  }

  /**
   * 初始化单 Pass GPU 合成与 YUV420p 打包程序及前景纹理槽
   */
  private initYuvPackPipeline(): boolean {
    const gl = this.bgRenderer.getContext();
    const vertexShader = this.bgRenderer.getExportGeometry().vertex;
    if (!gl || !vertexShader) {
      return false;
    }

    const { program } = linkFragmentProgram(gl, vertexShader, YUV420_PACK_FRAGMENT_SHADER);
    if (!program) return false;

    const fgTex = gl.createTexture();
    if (!fgTex) {
      gl.deleteProgram(program);
      return false;
    }
    gl.bindTexture(gl.TEXTURE_2D, fgTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);

    this.fgTexture = fgTex;
    this.yuvProgram = {
      program,
      uBgTex: gl.getUniformLocation(program, 'uBgTex'),
      uFgTex: gl.getUniformLocation(program, 'uFgTex'),
      uVideoSize: gl.getUniformLocation(program, 'uVideoSize'),
    };
    return true;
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
