/**
 * 离线导出双层画布目标物理尺寸与前景逻辑倍率配置
 */
export interface ExportCanvasDimensions {
  /**
   * 最终输出视频物理像素宽度（偶数，兼容 yuv420p）
   */
  width: number;

  /**
   * 最终输出视频物理像素高度（偶数，兼容 yuv420p）
   */
  height: number;

  /**
   * 与实时舞台严格一致的前景逻辑宽度，确保导出字号、边距与预览 1:1 对齐
   */
  logicalWidth: number;

  /**
   * 与实时舞台严格一致的前景逻辑高度
   */
  logicalHeight: number;

  /**
   * 前景 Canvas 2D 渲染倍率（等于 width / logicalWidth）
   */
  pixelRatio: number;
}

/**
 * 离屏合成器缓存的 I420 打包程序及其输入位置。
 */
export interface CompiledYuvPackProgram {
  /**
   * 将背景和前景像素合成并打包为 YUV 的程序对象。
   */
  program: WebGLProgram;
  /**
   * 背景画布纹理采样器的 uniform 位置。
   */
  uBgTex: WebGLUniformLocation | null;
  /**
   * 前景画布纹理采样器的 uniform 位置。
   */
  uFgTex: WebGLUniformLocation | null;
  /**
   * 视频输出尺寸的 uniform 位置，用于计算各平面的采样坐标。
   */
  uVideoSize: WebGLUniformLocation | null;
  /**
   * 指示本帧是否存在可见前景纹理（0 时跳过前景采样，彻底避免残留）。
   */
  uHasFg: WebGLUniformLocation | null;
}

/**
 * 离屏合成器缓存的单 Pass RGBA 合成程序（供 WebCodecs 零读回 GPU 截帧）。
 */
export interface CompiledCompositeProgram {
  /**
   * 将背景与可选前景直接合成至默认 WebGL2 画布的程序对象。
   */
  program: WebGLProgram;
  /**
   * 背景画布纹理采样器的 uniform 位置。
   */
  uBgTex: WebGLUniformLocation | null;
  /**
   * 前景画布纹理采样器的 uniform 位置。
   */
  uFgTex: WebGLUniformLocation | null;
  /**
   * 视频输出尺寸的 uniform 位置。
   */
  uVideoSize: WebGLUniformLocation | null;
  /**
   * 指示本帧是否存在可见前景纹理（0/1）。
   */
  uHasFg: WebGLUniformLocation | null;
}

/**
 * WebGL2 打包 YUV420p (I420) 离屏目标尺寸描述符
 */
export interface Yuv420PackDimensions {
  /**
   * 打包后 RGBA8 FBO 宽度（`width / 4`，每 texel 携带 4 个连续单通道字节）
   */
  packWidth: number;

  /**
   * 打包后 RGBA8 FBO 高度（`height * 3 / 2`：前 `height` 行为 Y，接着 `height/4` 行为 U，最后 `height/4` 行为 V）
   */
  packHeight: number;

  /**
   * 最终单帧原始 YUV420p 字节数（`width * height * 1.5`，较 RGBA 节省 62.5% 带宽）
   */
  byteLength: number;
}
