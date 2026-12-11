/**
 * 编译和链接片段着色器，失败时释放本次资源并返回驱动日志。
 */
export const linkFragmentProgram = (
  gl: WebGL2RenderingContext,
  vertexShader: WebGLShader,
  fragmentSource: string
): { program: WebGLProgram; error?: never } | { program?: never; error: string } => {
  const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
  if (!fragmentShader) {
    return { error: '无法创建 WebGL2 片段着色器对象。' };
  }

  gl.shaderSource(fragmentShader, fragmentSource);
  gl.compileShader(fragmentShader);
  if (!gl.getShaderParameter(fragmentShader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(fragmentShader) ?? '片段着色器编译失败。';
    gl.deleteShader(fragmentShader);
    return { error: log.trim() };
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(fragmentShader);
    return { error: '无法创建 WebGL2 着色器程序。' };
  }

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.bindAttribLocation(program, 0, 'aPos');
  gl.linkProgram(program);
  gl.deleteShader(fragmentShader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? '着色器程序链接失败。';
    gl.deleteProgram(program);
    return { error: log.trim() };
  }

  return { program };
};
