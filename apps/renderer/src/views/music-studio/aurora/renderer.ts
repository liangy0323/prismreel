import type { StudioAuroraHandle } from '@/types';
import auroraSource from './glsl/aurora.frag.glsl' with { type: 'text' };
import dotsSource from './glsl/dots.frag.glsl' with { type: 'text' };
import vertexSource from './glsl/fullscreen.vert.glsl' with { type: 'text' };

const frameInterval = 1000 / 30;

const createProgram = (gl: WebGLRenderingContext, fragmentSource: string) => {
  const program = gl.createProgram();
  if (!program) throw new Error('无法创建 WebGL 程序');

  try {
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertexSource],
      [gl.FRAGMENT_SHADER, fragmentSource],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('无法创建 WebGL 着色器');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const message = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(message || 'WebGL 着色器编译失败');
      }
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.bindAttribLocation(program, 0, 'p');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'WebGL 程序链接失败');
    }
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  }
};

const createRenderer = (canvas: HTMLCanvasElement, gl: WebGLRenderingContext) => {
  const aurora = createProgram(gl, auroraSource);
  const dots = createProgram(gl, dotsSource);
  const triangle = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // 沿用 ly-collect 的双通道极光，低分辨率生成光晕，高分辨率叠加点阵。
  gl.useProgram(aurora);
  const lightUniform = (name: string) => gl.getUniformLocation(aurora, name);
  const auroraResolution = lightUniform('uRes');
  const auroraTime = lightUniform('uTime');
  const auroraBase = lightUniform('uBase');
  const auroraTint = lightUniform('uTint');
  gl.uniform1f(lightUniform('uPeak'), 0.38);
  gl.uniform2f(lightUniform('uShape'), 0.34, 1);
  gl.uniform1f(lightUniform('uCore'), 0.36);
  gl.uniform1f(lightUniform('uGamma'), 1);
  gl.uniform1f(lightUniform('uScale'), 1);
  gl.uniform1f(lightUniform('uPulse'), 0);

  gl.useProgram(dots);
  const dotUniform = (name: string) => gl.getUniformLocation(dots, name);
  const dotResolution = dotUniform('uRes');
  const dotTime = dotUniform('uDotTime');
  const dotPixelRatio = dotUniform('uPxRatio');
  gl.uniform4f(dotUniform('uDot'), 9, 1.6, 0.45, 0.38);
  const dotBase = dotUniform('uDotColor');
  gl.uniform1i(dotUniform('uAurora'), 0);

  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const textureLimit: number = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let width = 0;
  let height = 0;
  let textureWidth = 0;
  let textureHeight = 0;

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const nextWidth = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const nextHeight = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (width === nextWidth && height === nextHeight) return;

    canvas.width = width = nextWidth;
    canvas.height = height = nextHeight;
    textureWidth = Math.min(textureLimit, Math.max(1, Math.round(width * 0.25)));
    textureHeight = Math.min(textureLimit, Math.max(1, Math.round(height * 0.25)));
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, textureWidth, textureHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`WebGL 帧缓冲不可用 (${status})`);

    gl.useProgram(aurora);
    gl.uniform2f(auroraResolution, textureWidth, textureHeight);
    gl.useProgram(dots);
    gl.uniform2f(dotResolution, width, height);
    gl.uniform1f(dotPixelRatio, ratio);
  };

  return {
    setColors(color: string, base: string) {
      // 两个颜色均来自共享主题的六位十六进制色值。
      const rgb = (hex: string) => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
      const background = rgb(base);
      gl.useProgram(aurora);
      gl.uniform3fv(auroraBase, background);
      gl.uniform3fv(auroraTint, rgb(color));
      gl.useProgram(dots);
      gl.uniform3fv(dotBase, background);
    },

    render(milliseconds: number) {
      resize();
      const seconds = milliseconds * 0.001;
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.viewport(0, 0, textureWidth, textureHeight);
      gl.useProgram(aurora);
      gl.uniform1f(auroraTime, 2 * seconds);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.useProgram(dots);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1f(dotTime, 0.8 * seconds);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.useProgram(null);
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
      gl.deleteBuffer(triangle);
      gl.deleteProgram(dots);
      gl.deleteProgram(aurora);
    },
  };
};

/**
 * 在音乐工坊右上角连续绘制极光，页面隐藏或开启减少动态效果时暂停循环。
 */
export const mountAurora = (canvas: HTMLCanvasElement, color: string, base: string): StudioAuroraHandle | undefined => {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false });
  if (!gl) return;

  const renderer = createRenderer(canvas, gl);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let elapsed = 0;
  let lastTime = 0;
  let nextFrame = 0;
  let frameId = 0;
  let onScreen = true;
  let disposed = false;

  const draw = () => {
    if (!disposed) renderer.render(reducedMotion.matches ? 12_000 : elapsed);
  };

  try {
    renderer.setColors(color, base);
    draw();
  } catch (error) {
    renderer.dispose();
    throw error;
  }

  const tick = (now: number) => {
    elapsed += now - lastTime;
    lastTime = now;
    if (elapsed >= nextFrame) {
      nextFrame += frameInterval;
      if (nextFrame < elapsed) nextFrame = elapsed + frameInterval;
      draw();
    }
    frameId = requestAnimationFrame(tick);
  };

  const sync = () => {
    cancelAnimationFrame(frameId);
    frameId = 0;
    if (!disposed && !document.hidden && onScreen && !reducedMotion.matches) {
      lastTime = performance.now();
      frameId = requestAnimationFrame(tick);
    }
  };

  const updateMotion = () => {
    draw();
    sync();
  };

  const resizeObserver = new ResizeObserver(() => {
    if (!frameId) draw();
  });
  const screenObserver = new IntersectionObserver((entries) => {
    onScreen = entries.some((entry) => entry.isIntersecting);
    sync();
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frameId);
    resizeObserver.disconnect();
    screenObserver.disconnect();
    document.removeEventListener('visibilitychange', sync);
    reducedMotion.removeEventListener('change', updateMotion);
    canvas.removeEventListener('webglcontextlost', dispose);
    renderer.dispose();
    if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
  };

  resizeObserver.observe(canvas);
  screenObserver.observe(canvas);
  document.addEventListener('visibilitychange', sync);
  reducedMotion.addEventListener('change', updateMotion);
  canvas.addEventListener('webglcontextlost', dispose);
  sync();
  return {
    setColors: (color: string, base: string) => {
      if (disposed) return;
      renderer.setColors(color, base);
      draw();
    },
    dispose,
  };
};
