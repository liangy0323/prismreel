import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, validateMusicFragment } from '@prismreel/shared';
import type { MusicVisualScene } from '@prismreel/shared';

import type {
  CompiledPostFxProgram,
  CompiledShaderProgram,
  ForegroundOverlayContext,
  OffscreenRenderTarget,
  ShaderAudioSample,
  ShaderCompileResult,
  ShaderTransitionSpec,
} from '@/types';

import { createSilentAudioFrame } from '../audio/silent-frame';
import { FlagshipSceneHost } from '../flagship/flagship-host';
import { isFlagshipSceneId } from '../flagship/flagship-loader';
import {
  getLoadedThreeModule,
  getLoadedThreeProgramRenderer,
  getLoadedThreeRenderer,
  loadThreeModule,
} from '../three/three-loader';
import type { ThreeProgramRenderer } from '../three/three-program-renderer';
import type { ThreeSceneRenderer } from '../three/three-scene-renderer';
import { hexToRgb01 } from './color';
import { releaseRenderTarget, resizeRenderTarget } from './framebuffer';
import { IMAGE_BACKDROP_FRAGMENT_SHADER } from './image-backdrop-shader';
import { computeTransitionBlend, isPostFxActive, POST_FX_FRAGMENT_SHADER, resolvePostFxConfig } from './post-fx';
import { linkFragmentProgram } from './program';
import { BUILTIN_FRAGMENT_SHADERS, FULLSCREEN_VERTEX_SHADER } from './shaders';

/**
 * 采样独立 3D 画布，将已完成色彩映射的帧送入统一转场和电影后期。
 */
const THREE_CANVAS_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uBright;
uniform sampler2D uBgImageTex;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  outColor = vec4(texture(uBgImageTex, vec2(uv.x, 1.0 - uv.y)).rgb * uBright, 1.0);
}`;

/**
 * 编译试绘与封面默认使用静音。强拍探针只在显式校验时传入。
 */
export const DEFAULT_PREVIEW_AUDIO_SAMPLE: ShaderAudioSample = createSilentAudioFrame(0);

/**
 * 纯 TS WebGL2 2-Pass FBO 电影级背景渲染器
 *
 * 严格遵循框架无关红线（零 Vue / Pinia / Electron 依赖），同时服务于：
 * 制作页实时舞台背景渲染、自定义 GLSL 编译自检与双着色器平滑转场。
 * 当 `postFx.preset === 'clean'` 且无转场时自动走单 Pass 零 FBO 直出，有后期或转场时走 2-Pass FBO 电影后期管线。
 */
export class WebGLShaderRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext | null;
  private vertexShader: WebGLShader | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vertexBuffer: WebGLBuffer | null = null;
  private readonly programCache = new Map<string, CompiledShaderProgram>();
  private readonly postFxPrograms = new Map<string, CompiledPostFxProgram | null>();
  private exportTarget: OffscreenRenderTarget | null = null;
  private targetA: OffscreenRenderTarget | null = null;
  private targetB: OffscreenRenderTarget | null = null;
  private readonly flagshipMain = new FlagshipSceneHost();
  private readonly flagshipFrom = new FlagshipSceneHost();
  private threeMain: ThreeSceneRenderer | null = null;
  private threeFrom: ThreeSceneRenderer | null = null;
  private threeProgMain: ThreeProgramRenderer | null = null;
  private threeProgFrom: ThreeProgramRenderer | null = null;
  private bgImageTexture: WebGLTexture | null = null;
  private bgImageSource: TexImageSource | null = null;
  private bgImageWidth = 0;
  private bgImageHeight = 0;
  private fromBgImageTexture: WebGLTexture | null = null;
  private fromBgImageSource: TexImageSource | null = null;
  private fromBgImageWidth = 0;
  private fromBgImageHeight = 0;
  private isDisposed = false;

  /**
   * 绑定目标画布并初始化 WebGL2 全屏三角形几何管线
   *
   * @param canvas 目标渲染画布（支持可见舞台画布或离屏画布）
   * @param preserveDrawingBuffer 需要立即 `toDataURL` 或 `drawImage` 截帧的离屏画布可设为 true
   */
  public constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = false) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer,
      powerPreference: 'default',
    });

    if (this.gl) {
      this.initGeometry(this.gl);
    }
  }

  /**
   * 返回当前环境是否成功获得 WebGL2 上下文
   */
  public get isSupported(): boolean {
    return this.gl !== null && !this.isDisposed;
  }

  /**
   * 暴露底层 WebGL2 上下文（供离屏导出管线在同上下文内零拷贝合成与 YUV420p 打包复用）
   */
  public getContext(): WebGL2RenderingContext | null {
    return this.isDisposed ? null : this.gl;
  }

  /**
   * 编译并缓存指定键名对应的片段着色器，支持自定义 GLSL 报错诊断
   *
   * @param key 缓存键名
   * @param fragmentSource GLSL 300 es 片段着色器源码
   * @param screen 是否编译宿主控制增益的图片滤色光效
   */
  public compileProgram(key: string, fragmentSource: string, screen = false): ShaderCompileResult {
    const gl = this.gl;
    if (!gl || !this.vertexShader || this.isDisposed) {
      return { ok: false, error: '当前渲染环境不支持 WebGL2。' };
    }

    const cached = this.programCache.get(key);
    if (cached && cached.fragmentSource === fragmentSource && (cached.uScreenGain !== undefined) === screen) {
      return { ok: true };
    }

    let source = fragmentSource;
    let gainName = 'uPrismReelScreenGain';
    if (screen) {
      const invalid = validateMusicFragment(source);
      if (invalid) return { ok: false, error: invalid };
      // 缓存未命中时才包装入口。增益在原 main 返回后统一应用，覆盖提前 return 的分支。
      const tokens = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (text) => ' '.repeat(text.length));
      const entry = /\bvoid\s+(main)\s*\(\s*(?:void\s*)?\)\s*\{/.exec(tokens);
      if (!entry) return { ok: false, error: '光效缺少可用的 main 入口。' };
      const start = entry.index + entry[0].indexOf('main');
      const names = new Set(tokens.match(/\b\w+\b/g));
      const unique = (name: string) => {
        let id = name;
        for (let i = 1; names.has(id); i++) id = name + i;
        return id;
      };
      const mainName = unique('prismReelOverlayMain');
      gainName = unique(gainName);
      source = `${source.slice(0, start)}${mainName}${source.slice(start + 4)}
uniform highp float ${gainName};
void main() {
  ${mainName}();
  outColor.rgb = clamp(outColor.rgb, 0.0, 1.0) * ${gainName};
}`;
    }
    const { program, error } = linkFragmentProgram(gl, this.vertexShader, source);
    if (!program) return { ok: false, error };

    if (cached) {
      gl.deleteProgram(cached.program);
    }

    this.programCache.set(key, {
      program,
      fragmentSource,
      ...(screen ? { uScreenGain: gl.getUniformLocation(program, gainName) } : {}),
      uRes: gl.getUniformLocation(program, 'uRes'),
      uTime: gl.getUniformLocation(program, 'uTime'),
      uBass: gl.getUniformLocation(program, 'uBass'),
      uMid: gl.getUniformLocation(program, 'uMid'),
      uHigh: gl.getUniformLocation(program, 'uHigh'),
      uBeat: gl.getUniformLocation(program, 'uBeat'),
      uPan: gl.getUniformLocation(program, 'uPan'),
      uBright: gl.getUniformLocation(program, 'uBright'),
      uC0: gl.getUniformLocation(program, 'uC0'),
      uC1: gl.getUniformLocation(program, 'uC1'),
      uC2: gl.getUniformLocation(program, 'uC2'),
      uCoverTex: gl.getUniformLocation(program, 'uCoverTex'),
      uBgImageTex: gl.getUniformLocation(program, 'uBgImageTex'),
      uBgImageSize: gl.getUniformLocation(program, 'uBgImageSize'),
      uBgImageLayout: gl.getUniformLocation(program, 'uBgImageLayout'),
      uBgImageMotion: gl.getUniformLocation(program, 'uBgImageMotion'),
      uBgImageParallax: gl.getUniformLocation(program, 'uBgImageParallax'),
    });

    return { ok: true };
  }

  /**
   * 按需加载 3D 模块并试渲染（同时支持旧版声明式 JSON 与新版 QuickJS-NG 程序化 3D 舞台）。调用方只有在检查成功后才保存新舞台。
   */
  public async compileCustom3DScene(
    scene: MusicVisualScene,
    meta?: Pick<ForegroundOverlayContext, 'trackTitle' | 'artist'>,
    slotImages?: Record<string, TexImageSource | null>,
    clipDurationSec?: number
  ): Promise<ShaderCompileResult> {
    try {
      const three = await loadThreeModule();
      if (this.isDisposed) return { ok: false, error: '舞台已关闭。' };
      if (scene.custom3dProgram) {
        const ProgramRenderer = getLoadedThreeProgramRenderer();
        if (!ProgramRenderer) return { ok: false, error: '程序化 3D 宿主未就绪。' };
        this.threeProgMain ??= new ProgramRenderer(three, 'trial');
        const probe = await this.threeProgMain.runTrialProbe(scene, slotImages, clipDurationSec);
        if (!probe.ok) {
          return { ok: false, error: probe.error ?? '程序化 3D 试绘未通过。', trialDiagnostics: probe.diagnostics };
        }
        const compiled = this.compileProgram('custom-3d', THREE_CANVAS_FRAGMENT_SHADER);
        return { ...compiled, trialDiagnostics: probe.diagnostics };
      }
      const Renderer = getLoadedThreeRenderer();
      if (!Renderer) return { ok: false, error: '3D 渲染模块未就绪。' };
      this.threeMain ??= new Renderer(three);
      const stage = this.threeMain.compileScene(scene, meta);
      return stage.ok ? this.compileProgram('custom-3d', THREE_CANVAS_FRAGMENT_SHADER) : stage;
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '无法初始化 3D 舞台。' };
    }
  }

  /**
   * 确定性绘制单帧 WebGL2 背景画面（支持内置图片背景、2-Pass FBO 电影后期与双着色器交叉溶解转场）
   *
   * @param scene 当前目标场景配置
   * @param timeSec 确定性时间（秒）
   * @param audio 当前帧音频能量与声场采样
   * @param width 目标像素宽度
   * @param height 目标像素高度
   * @param transition 可选双着色器转场参数
   * @param backgroundImage 可选已解码的本地背景图片位图源
   */
  public renderFrame(
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number,
    transition?: ShaderTransitionSpec | null,
    backgroundImage?: TexImageSource | null,
    trackMeta?: Pick<ForegroundOverlayContext, 'trackTitle' | 'artist'>
  ): boolean {
    const gl = this.gl;
    if (!gl || this.isDisposed || width <= 0 || height <= 0) {
      return false;
    }

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    return this.renderSceneToFramebuffer(
      gl,
      null,
      scene,
      timeSec,
      audio,
      width,
      height,
      transition,
      1,
      backgroundImage,
      trackMeta
    );
  }

  /**
   * 清空舞台时释放场景实例，保留画布以便下次创作。
   */
  public clearScene(): void {
    void this.flagshipMain.prepare();
    void this.flagshipFrom.prepare();
    this.threeMain?.dispose();
    this.threeMain = null;
    this.threeFrom?.dispose();
    this.threeFrom = null;
    this.threeProgMain?.dispose();
    this.threeProgMain = null;
    this.threeProgFrom?.dispose();
    this.threeProgFrom = null;
    if (this.gl) {
      this.syncBackgroundImageSlot(this.gl, 'main', null);
      this.syncBackgroundImageSlot(this.gl, 'from', null);
    }
  }

  /**
   * 为实时预览或离屏编码准备当前场景依赖（含程序化 3D 隔离沙箱构建与受控纹理绑定）。
   */
  public async prepareScene(
    scene: MusicVisualScene,
    transition?: ShaderTransitionSpec | null,
    slotImages?: Record<string, TexImageSource | null>,
    fromSlotImages?: Record<string, TexImageSource | null>
  ): Promise<void> {
    if (!this.isSupported) throw new Error('WebGL2 舞台不可用。');
    const overlay = this.compileImageOverlay(scene, 'custom');
    const from = transition && this.compileImageOverlay(transition.fromScene, 'custom-from');
    if (overlay?.ok === false || from?.ok === false) {
      throw new Error('图片叠加光效编译失败。' + (overlay?.error ?? from?.error ?? ''));
    }
    if (!transition && this.fromBgImageTexture && this.gl) {
      this.syncBackgroundImageSlot(this.gl, 'from', null);
    }
    if (this.threeMain && (scene.shaderId !== 'custom-3d' || scene.custom3dProgram)) {
      this.threeMain.dispose();
      this.threeMain = null;
    }
    if (this.threeFrom && (transition?.fromScene.shaderId !== 'custom-3d' || transition?.fromScene.custom3dProgram)) {
      this.threeFrom.dispose();
      this.threeFrom = null;
    }
    if (this.threeProgMain && (scene.shaderId !== 'custom-3d' || !scene.custom3dProgram)) {
      this.threeProgMain.dispose();
      this.threeProgMain = null;
    }
    if (
      this.threeProgFrom &&
      (transition?.fromScene.shaderId !== 'custom-3d' || !transition?.fromScene.custom3dProgram)
    ) {
      this.threeProgFrom.dispose();
      this.threeProgFrom = null;
    }
    const customThree = scene.shaderId === 'custom-3d' || transition?.fromScene.shaderId === 'custom-3d';
    await Promise.all([
      this.flagshipMain.prepare(scene.shaderId),
      this.flagshipFrom.prepare(transition?.fromScene.shaderId),
      customThree ? loadThreeModule() : undefined,
    ]);

    if (customThree && !this.isDisposed) {
      const three = getLoadedThreeModule();
      const ProgramRenderer = getLoadedThreeProgramRenderer();
      if (scene.shaderId === 'custom-3d' && scene.custom3dProgram) {
        if (!three || !ProgramRenderer) throw new Error('程序化 3D 渲染模块未就绪。');
        this.threeProgMain ??= new ProgramRenderer(three, 'main');
        await this.threeProgMain.prepareProgram(scene.custom3dProgram, scene.palette, slotImages);
        const compiled = this.compileProgram('custom-3d', THREE_CANVAS_FRAGMENT_SHADER);
        if (!compiled.ok) throw new Error(compiled.error ?? '3D 合成着色器编译失败。');
      }
      if (transition?.fromScene.shaderId === 'custom-3d' && transition.fromScene.custom3dProgram) {
        if (!three || !ProgramRenderer) throw new Error('程序化 3D 转场模块未就绪。');
        this.threeProgFrom ??= new ProgramRenderer(three, 'from');
        await this.threeProgFrom.prepareProgram(
          transition.fromScene.custom3dProgram,
          transition.fromScene.palette,
          fromSlotImages
        );
      }
    }
  }

  /**
   * 异步推进程序化 3D 沙箱当帧姿态与 Uniform；非程序化 3D 场景直接零开销返回。
   */
  public async prepareFrame(
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number,
    transition?: ShaderTransitionSpec | null
  ): Promise<void> {
    if (this.isDisposed) return;
    const tasks: Array<Promise<void>> = [];
    if (scene.shaderId === 'custom-3d' && scene.custom3dProgram && this.threeProgMain) {
      tasks.push(this.threeProgMain.prepareFrame(scene, timeSec, audio, width, height));
    }
    if (transition?.fromScene.shaderId === 'custom-3d' && transition.fromScene.custom3dProgram && this.threeProgFrom) {
      tasks.push(this.threeProgFrom.prepareFrame(transition.fromScene, timeSec, audio, width, height));
    }
    if (tasks.length) {
      await Promise.all(tasks);
    }
  }

  /**
   * 读取公共三角形与顶点着色器，供同上下文的 YUV 打包 Pass 使用。
   */
  public getExportGeometry() {
    return { vao: this.vao, vertex: this.vertexShader };
  }

  /**
   * 将完整后期输出直接写入供编码器采样的 RGBA 纹理。
   */
  public renderFrameToTexture(
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number,
    transition?: ShaderTransitionSpec | null,
    bgScale = 1,
    backgroundImage?: TexImageSource | null,
    trackMeta?: Pick<ForegroundOverlayContext, 'trackTitle' | 'artist'>
  ): WebGLTexture | null {
    const gl = this.getContext();
    if (!gl) return null;
    this.exportTarget = resizeRenderTarget(gl, this.exportTarget, width, height);
    if (!this.exportTarget) return null;
    const drawn = this.renderSceneToFramebuffer(
      gl,
      this.exportTarget.framebuffer,
      scene,
      timeSec,
      audio,
      width,
      height,
      transition,
      bgScale,
      backgroundImage,
      trackMeta
    );
    return drawn ? this.exportTarget.texture : null;
  }

  /**
   * 将当前场景（含可选内置图片背景、双着色器转场与 2-Pass 电影后期）绘制到目标帧缓冲（默认画布或离屏纹理 FBO）
   */
  private renderSceneToFramebuffer(
    gl: WebGL2RenderingContext,
    outputFramebuffer: WebGLFramebuffer | null,
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number,
    transition?: ShaderTransitionSpec | null,
    bgScale = 1,
    backgroundImage?: TexImageSource | null,
    trackMeta?: Pick<ForegroundOverlayContext, 'trackTitle' | 'artist'>
  ): boolean {
    const postFx = resolvePostFxConfig(scene.postFx);
    const isThree = scene.shaderId === 'custom-3d';
    const flagship = isFlagshipSceneId(scene.shaderId);
    const targetBgSource = flagship
      ? this.flagshipMain.renderAt(scene, timeSec, audio, width, height, postFx)
      : isThree
        ? this.renderThreeFrame('main', scene, timeSec, audio, width, height, trackMeta)
        : scene.shaderId === 'image-backdrop'
          ? (backgroundImage ?? null)
          : null;
    const targetBgSlot = this.syncBackgroundImageSlot(gl, 'main', targetBgSource, isThree || flagship);
    const compiledTo = this.resolveProgram(scene, 'custom', targetBgSlot !== null);
    if (!compiledTo) {
      return false;
    }

    const hasTransition = Boolean(transition) && transition!.progress < 0.999 && Boolean(transition!.fromScene);
    const vignetteExtra = scene.vignette === undefined ? 0 : (scene.vignette - 36) / 64;
    const needsPostPass = hasTransition || isPostFxActive(postFx) || Math.abs(vignetteExtra) > 0.01;

    // 快速直通路径：纯净原画且无转场时跳过中间 FBO，保持最低 GPU 负载
    if (!needsPostPass) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
      this.drawSceneProgram(gl, compiledTo, scene, timeSec, audio, width, height, targetBgSlot);
      return true;
    }

    const safeScale = scene.shaderId === 'image-backdrop' ? 1 : Math.min(1, Math.max(0.5, bgScale));
    const pass1W = Math.max(320, Math.round((width * safeScale) / 2) * 2);
    const pass1H = Math.max(180, Math.round((height * safeScale) / 2) * 2);

    const postProg = this.ensurePostFxProgram(gl, this.flagshipMain.postFragmentShader ?? POST_FX_FRAGMENT_SHADER);
    const fboA = postProg ? this.ensureRenderTarget(gl, 'a', pass1W, pass1H) : null;
    if (!postProg || !fboA) {
      // 极端驱动不支持 FBO 时安全降级为单 Pass 直出，确保绝不黑屏
      gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
      this.drawSceneProgram(gl, compiledTo, scene, timeSec, audio, width, height, targetBgSlot);
      return true;
    }

    let mixWeight = 0;
    let transFlash = 0;
    let transZoom = 0;
    let activeTexB: WebGLTexture = fboA.texture;

    if (hasTransition && transition) {
      const fromThree = transition.fromScene.shaderId === 'custom-3d';
      const fromFlagship = isFlagshipSceneId(transition.fromScene.shaderId);
      const fromBgSource = fromFlagship
        ? this.flagshipFrom.renderAt(transition.fromScene, timeSec, audio, width, height)
        : fromThree
          ? this.renderThreeFrame('from', transition.fromScene, timeSec, audio, width, height, trackMeta)
          : transition.fromScene.shaderId === 'image-backdrop'
            ? (transition.fromBackgroundImage ??
              (transition.fromScene.backgroundImage?.assetId &&
              transition.fromScene.backgroundImage.assetId === scene.backgroundImage?.assetId
                ? targetBgSource
                : null))
            : null;
      const fromBgSlot = this.syncBackgroundImageSlot(gl, 'from', fromBgSource, fromThree || fromFlagship);
      const compiledFrom = this.resolveProgram(transition.fromScene, 'custom-from', fromBgSlot !== null);
      const fboB = compiledFrom ? this.ensureRenderTarget(gl, 'b', pass1W, pass1H) : null;
      if (compiledFrom && fboB) {
        // Pass 1A：将转场前场景渲染至 FBO_A
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboA.framebuffer);
        this.drawSceneProgram(gl, compiledFrom, transition.fromScene, timeSec, audio, pass1W, pass1H, fromBgSlot);

        // Pass 1B：将目标场景渲染至 FBO_B
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboB.framebuffer);
        this.drawSceneProgram(gl, compiledTo, scene, timeSec, audio, pass1W, pass1H, targetBgSlot);

        const blend = computeTransitionBlend(transition.progress, transition.style);
        mixWeight = blend.mixWeight;
        transFlash = blend.flashIntensity;
        transZoom = blend.zoomBoost;
        activeTexB = fboB.texture;
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboA.framebuffer);
        this.drawSceneProgram(gl, compiledTo, scene, timeSec, audio, pass1W, pass1H, targetBgSlot);
      }
    } else {
      // 单场景 Pass 1：渲染至离屏 FBO_A
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA.framebuffer);
      this.drawSceneProgram(gl, compiledTo, scene, timeSec, audio, pass1W, pass1H, targetBgSlot);
    }

    // Pass 2：绑定目标帧缓冲，合成转场、泛光、暗角与胶片颗粒，不在后期叠加节拍
    gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);
    gl.useProgram(postProg.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fboA.texture);
    gl.uniform1i(postProg.uTexA, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, activeTexB);
    gl.uniform1i(postProg.uTexB, 1);

    gl.uniform2f(postProg.uRes, width, height);
    gl.uniform1f(postProg.uTime, timeSec);
    gl.uniform1f(postProg.uMix, mixWeight);
    gl.uniform1f(postProg.uTransFlash, transFlash);
    const fixedFrame = scene.shaderId === 'image-backdrop' && scene.backgroundImage?.fitMode === 'contain';
    gl.uniform1f(postProg.uTransZoom, fixedFrame ? 0 : transZoom);
    gl.uniform1f(postProg.uBloom, postFx.bloom);
    gl.uniform1f(postProg.uGrain, postFx.grain);
    gl.uniform1f(postProg.uVignetteExtra, vignetteExtra);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  /**
   * 释放全部 WebGL2 着色器程序、离屏 FBO/纹理、缓冲区与顶点数组，防止切换页面产生显存泄漏
   */
  public dispose(): void {
    this.flagshipMain.dispose();
    this.flagshipFrom.dispose();
    this.threeMain?.dispose();
    this.threeFrom?.dispose();
    this.threeMain = null;
    this.threeFrom = null;
    this.threeProgMain?.dispose();
    this.threeProgFrom?.dispose();
    this.threeProgMain = null;
    this.threeProgFrom = null;
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;

    const gl = this.gl;
    if (!gl) {
      return;
    }

    for (const item of this.programCache.values()) {
      gl.deleteProgram(item.program);
    }
    this.programCache.clear();

    for (const program of this.postFxPrograms.values()) {
      if (program) gl.deleteProgram(program.program);
    }
    this.postFxPrograms.clear();
    releaseRenderTarget(gl, this.exportTarget);
    this.exportTarget = null;
    releaseRenderTarget(gl, this.targetA);
    this.targetA = null;
    releaseRenderTarget(gl, this.targetB);
    this.targetB = null;

    if (this.bgImageTexture) {
      gl.deleteTexture(this.bgImageTexture);
      this.bgImageTexture = null;
    }
    this.bgImageSource = null;
    this.bgImageWidth = 0;
    this.bgImageHeight = 0;

    if (this.fromBgImageTexture) {
      gl.deleteTexture(this.fromBgImageTexture);
      this.fromBgImageTexture = null;
    }
    this.fromBgImageSource = null;
    this.fromBgImageWidth = 0;
    this.fromBgImageHeight = 0;

    if (this.vertexShader) {
      gl.deleteShader(this.vertexShader);
      this.vertexShader = null;
    }
    if (this.vertexBuffer) {
      gl.deleteBuffer(this.vertexBuffer);
      this.vertexBuffer = null;
    }
    if (this.vao) {
      gl.deleteVertexArray(this.vao);
      this.vao = null;
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  /**
   * 执行单场景着色器绘制（供单 Pass 直出或离屏 FBO Pass 1 复用）
   */
  private drawSceneProgram(
    gl: WebGL2RenderingContext,
    compiled: CompiledShaderProgram,
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number,
    bgSlot: { texture: WebGLTexture; width: number; height: number } | null
  ): void {
    const c0 = hexToRgb01(scene.palette.bg, [0.03, 0.1, 0.14]);
    const c1 = hexToRgb01(scene.palette.c1, [0.09, 0.34, 0.38]);
    const c2 = hexToRgb01(scene.palette.c2, [0.32, 0.84, 0.64]);
    const scaledIntensity = Math.max(0.2, scene.intensity);
    const baseBrightness = 0.96 + scaledIntensity * 0.1;
    const brightness =
      scene.shaderId === 'prism-aurora'
        ? baseBrightness * 2 ** ((scene.exposure ?? 0) * 0.025)
        : Math.max(0, baseBrightness + (scene.exposure ?? 0) / 100);

    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);
    gl.useProgram(compiled.program);
    gl.uniform2f(compiled.uRes, width, height);
    gl.uniform1f(compiled.uTime, timeSec * Math.max(0.1, scene.speed));
    gl.uniform1f(compiled.uBass, audio.bass * scaledIntensity);
    gl.uniform1f(compiled.uMid, audio.mid * scaledIntensity);
    gl.uniform1f(compiled.uHigh, audio.high * scaledIntensity);
    gl.uniform1f(compiled.uBeat, audio.beat * scaledIntensity);
    gl.uniform1f(compiled.uPan, audio.pan);
    gl.uniform1f(compiled.uBright, isFlagshipSceneId(scene.shaderId) ? 1 : brightness);
    if (compiled.uScreenGain) {
      gl.uniform1f(compiled.uScreenGain, Math.max(0, Math.min(0.45, scene.backgroundImage?.overlayOpacity ?? 0)));
    }
    gl.uniform3fv(compiled.uC0, c0);
    gl.uniform3fv(compiled.uC1, c1);
    gl.uniform3fv(compiled.uC2, c2);

    if (compiled.uBgImageTex && bgSlot) {
      const bgCfg = scene.backgroundImage;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, bgSlot.texture);
      gl.uniform1i(compiled.uBgImageTex, 2);
      gl.uniform2f(
        compiled.uBgImageSize,
        Math.max(1, bgSlot.width || bgCfg?.width || width),
        Math.max(1, bgSlot.height || bgCfg?.height || height)
      );
      gl.uniform4f(
        compiled.uBgImageLayout,
        bgCfg?.fitMode === 'contain' ? 1 : 0,
        bgCfg?.focalX ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.focalX,
        bgCfg?.focalY ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.focalY,
        bgCfg?.zoom ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.zoom
      );
      gl.uniform4f(
        compiled.uBgImageMotion,
        bgCfg?.dim ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.dim,
        bgCfg?.blur ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.blur,
        bgCfg?.drift ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.drift,
        bgCfg?.beatZoom ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.beatZoom
      );
      gl.uniform1f(compiled.uBgImageParallax, bgCfg?.panParallax ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.panParallax);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 在同一张场景纹理内合成，过渡两端分别缓存，后期只执行一次。
    const opacity = scene.backgroundImage?.overlayOpacity;
    if (!bgSlot || scene.shaderId !== 'image-backdrop' || !scene.customFragmentShader || !opacity) return;
    const key = bgSlot.texture === this.fromBgImageTexture ? 'custom-from' : 'custom';
    const overlay = this.programCache.get(key);
    if (!overlay) return;
    gl.enable(gl.BLEND);
    if (scene.backgroundImage?.overlayBlendMode === 'screen') {
      // 滤色 = 底图 + (1 - 底图) × 光效 × 增益，源 RGB 已由包装程序缩放。
      gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ZERO, gl.ONE);
    } else {
      gl.blendColor(0, 0, 0, Math.min(0.45, opacity));
      gl.blendFuncSeparate(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA, gl.ZERO, gl.ONE);
    }
    try {
      this.drawSceneProgram(gl, overlay, scene, timeSec, audio, width, height, null);
    } finally {
      gl.disable(gl.BLEND);
    }
  }

  /**
   * 解析位图源的真实像素尺寸（兼容 HTMLImageElement / HTMLCanvasElement / ImageBitmap）
   */
  private resolveImageSourceSize(source: TexImageSource): { width: number; height: number } {
    if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
      return { width: source.naturalWidth || source.width, height: source.naturalHeight || source.height };
    }
    if ('width' in source && 'height' in source) {
      const w = Number(source.width);
      const h = Number(source.height);
      if (Number.isFinite(w) && Number.isFinite(h)) {
        return { width: w, height: h };
      }
    }
    return { width: 0, height: 0 };
  }

  /**
   * 在 3D 舞台预热后同步取帧。转场两端分别持有画布，避免第二次绘制覆盖第一路。
   */
  private renderThreeFrame(
    slot: 'main' | 'from',
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number,
    trackMeta?: Pick<ForegroundOverlayContext, 'trackTitle' | 'artist'>
  ): HTMLCanvasElement | null {
    if (scene.custom3dProgram) {
      const prog = slot === 'main' ? this.threeProgMain : this.threeProgFrom;
      if (!prog || prog.currentDigest !== scene.custom3dProgram.digest) return null;
      try {
        return prog.renderPreparedSync(width, height);
      } catch {
        return null;
      }
    }
    const three = getLoadedThreeModule();
    const Renderer = getLoadedThreeRenderer();
    if (!three || !Renderer || !scene.custom3dScene) return null;
    try {
      const renderer =
        slot === 'main' ? (this.threeMain ??= new Renderer(three)) : (this.threeFrom ??= new Renderer(three));
      return renderer.renderFrameSync(scene, timeSec, audio, width, height, trackMeta);
    } catch {
      return null;
    }
  }

  /**
   * 按位图引用增量上传或释放指定槽位（主场景 / 转场起始场景）的本地图片背景纹理（60fps 播放期间引用未变则零重复上传）
   */
  private syncBackgroundImageSlot(
    gl: WebGL2RenderingContext,
    slot: 'main' | 'from',
    source: TexImageSource | null,
    dynamic = false
  ): { texture: WebGLTexture; width: number; height: number } | null {
    const isMain = slot === 'main';
    let texture = isMain ? this.bgImageTexture : this.fromBgImageTexture;
    const prevSource = isMain ? this.bgImageSource : this.fromBgImageSource;
    const prevWidth = isMain ? this.bgImageWidth : this.fromBgImageWidth;
    const prevHeight = isMain ? this.bgImageHeight : this.fromBgImageHeight;

    const saveSlot = (
      nextTex: WebGLTexture | null,
      nextSource: TexImageSource | null,
      nextW: number,
      nextH: number
    ): void => {
      if (isMain) {
        this.bgImageTexture = nextTex;
        this.bgImageSource = nextSource;
        this.bgImageWidth = nextW;
        this.bgImageHeight = nextH;
      } else {
        this.fromBgImageTexture = nextTex;
        this.fromBgImageSource = nextSource;
        this.fromBgImageWidth = nextW;
        this.fromBgImageHeight = nextH;
      }
    };

    if (!source) {
      if (texture) {
        gl.deleteTexture(texture);
      }
      saveSlot(null, null, 0, 0);
      return null;
    }

    if (!dynamic && texture && prevSource === source && prevWidth > 0 && prevHeight > 0) {
      return { texture, width: prevWidth, height: prevHeight };
    }

    const { width, height } = this.resolveImageSourceSize(source);
    if (width <= 0 || height <= 0) {
      return null;
    }

    if (!texture) {
      texture = gl.createTexture();
      if (!texture) {
        return null;
      }
    }

    gl.activeTexture(isMain ? gl.TEXTURE2 : gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, dynamic ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
    try {
      if (dynamic && prevSource === source && prevWidth === width && prevHeight === height) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      }
      if (!dynamic) gl.generateMipmap(gl.TEXTURE_2D);
    } catch {
      gl.bindTexture(gl.TEXTURE_2D, null);
      return null;
    }
    gl.bindTexture(gl.TEXTURE_2D, null);

    saveSlot(texture, source, width, height);
    return { texture, width, height };
  }

  /**
   * 懒编译并缓存 Pass 2 统一电影后期与转场着色器程序
   */
  private ensurePostFxProgram(gl: WebGL2RenderingContext, source: string): CompiledPostFxProgram | null {
    const cached = this.postFxPrograms.get(source);
    if (cached !== undefined) return cached;
    if (!this.vertexShader) return null;
    const { program } = linkFragmentProgram(gl, this.vertexShader, source);
    if (!program) {
      this.postFxPrograms.set(source, null);
      return null;
    }
    const compiled = {
      program,
      uTexA: gl.getUniformLocation(program, 'uTexA'),
      uTexB: gl.getUniformLocation(program, 'uTexB'),
      uRes: gl.getUniformLocation(program, 'uRes'),
      uTime: gl.getUniformLocation(program, 'uTime'),
      uMix: gl.getUniformLocation(program, 'uMix'),
      uTransFlash: gl.getUniformLocation(program, 'uTransFlash'),
      uTransZoom: gl.getUniformLocation(program, 'uTransZoom'),
      uBloom: gl.getUniformLocation(program, 'uBloom'),
      uGrain: gl.getUniformLocation(program, 'uGrain'),
      uVignetteExtra: gl.getUniformLocation(program, 'uVignetteExtra'),
    };
    this.postFxPrograms.set(source, compiled);
    return compiled;
  }

  private ensureRenderTarget(
    gl: WebGL2RenderingContext,
    slot: 'a' | 'b',
    width: number,
    height: number
  ): OffscreenRenderTarget | null {
    const key = slot === 'a' ? 'targetA' : 'targetB';
    return (this[key] = resizeRenderTarget(gl, this[key], width, height));
  }

  /**
   * 初始化全屏大三角形 VAO 与公共顶点着色器
   */
  private initGeometry(gl: WebGL2RenderingContext): void {
    const vs = gl.createShader(gl.VERTEX_SHADER);
    if (!vs) {
      return;
    }
    gl.shaderSource(vs, FULLSCREEN_VERTEX_SHADER);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      gl.deleteShader(vs);
      return;
    }

    this.vertexShader = vs;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    this.vertexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  /**
   * 预热与直接绘制共用光效编译检查，动态改写失败时禁止输出缺少光效的合成帧。
   */
  private compileImageOverlay(scene: MusicVisualScene, key: string): ShaderCompileResult | undefined {
    if (scene.shaderId !== 'image-backdrop' || !scene.customFragmentShader || !scene.backgroundImage?.overlayOpacity)
      return;
    return this.compileProgram(key, scene.customFragmentShader, scene.backgroundImage.overlayBlendMode === 'screen');
  }

  /**
   * 解析场景程序。图片素材不可用时返回失败，防止无关画面进入成片。
   */
  private resolveProgram(
    scene: MusicVisualScene,
    customCacheKey: string,
    hasBgTexture: boolean
  ): CompiledShaderProgram | null {
    if (isFlagshipSceneId(scene.shaderId)) {
      if (!hasBgTexture) return null;
      const result = this.compileProgram('flagship-canvas', THREE_CANVAS_FRAGMENT_SHADER);
      return result.ok ? (this.programCache.get('flagship-canvas') ?? null) : null;
    }
    if (scene.shaderId === 'custom-3d' && hasBgTexture) {
      const result = this.compileProgram('custom-3d', THREE_CANVAS_FRAGMENT_SHADER);
      if (result.ok) return this.programCache.get('custom-3d') ?? null;
    }
    if (scene.shaderId === 'image-backdrop') {
      if (!hasBgTexture || this.compileImageOverlay(scene, customCacheKey)?.ok === false) return null;
      const result = this.compileProgram('image-backdrop', IMAGE_BACKDROP_FRAGMENT_SHADER);
      return result.ok ? (this.programCache.get('image-backdrop') ?? null) : null;
    }

    if (scene.shaderId === 'custom' && scene.customFragmentShader) {
      const result = this.compileProgram(customCacheKey, scene.customFragmentShader);
      if (result.ok) {
        return this.programCache.get(customCacheKey) ?? null;
      }
    }

    const builtinKey = scene.shaderId === 'custom' || scene.shaderId === 'custom-3d' ? 'prism-aurora' : scene.shaderId;
    const source = BUILTIN_FRAGMENT_SHADERS[builtinKey] ?? BUILTIN_FRAGMENT_SHADERS['prism-aurora'];
    const result = this.compileProgram(builtinKey, source);
    if (!result.ok) {
      return null;
    }

    return this.programCache.get(builtinKey) ?? null;
  }
}
