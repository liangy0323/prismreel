import type { Yuv420PackDimensions } from '@/types';

/**
 * 计算单帧视频尺寸对应的 WebGL2 RGBA8 紧致 YUV420p 打包目标尺寸
 *
 * 要求宽度为 8 的倍数、高度为 4 的倍数（全系 720p/1080p 横屏/竖屏/方屏均天然满足），
 * 保证 U/V 平面每 4 字节读取永不跨行，避免片元分支额外开销。
 *
 * @param width 输出视频宽度
 * @param height 输出视频高度
 */
export const computeYuv420PackDimensions = (width: number, height: number): Yuv420PackDimensions | null => {
  if (width <= 0 || height <= 0 || width % 8 !== 0 || height % 4 !== 0) {
    return null;
  }

  return {
    packWidth: width / 4,
    packHeight: (height * 3) / 2,
    byteLength: (width * height * 3) / 2,
  };
};

/**
 * GLSL 300 es 单 Pass 前背景 Alpha 合成 + ITU-R BT.709 TV Range 紧致 YUV420p (I420) 打包着色器
 *
 * 坐标约定：
 * - `uBgTex` 来自 WebGL2 渲染目标（Y 轴向上，`v = 1.0` 为画面顶边）
 * - `uFgTex` 来自 Canvas 2D 预乘 Alpha 上传（Y 轴向下，`v = 0.0` 为画面顶边，预乘混合彻底消除文字半透明黑边）
 * - `gl.readPixels` 按 `fy = 0..packHeight-1` 由下而上读取，直接输出标准顶行优先的 I420 平面流
 */
export const YUV420_PACK_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uBgTex;
uniform sampler2D uFgTex;
uniform ivec2 uVideoSize;
uniform int uHasFg;

out vec4 outColor;

vec3 sampleComposite(vec2 pxCoord, vec2 invSize) {
  vec2 fgUv = pxCoord * invSize;
  vec2 bgUv = vec2(fgUv.x, 1.0 - fgUv.y);
  vec3 bg = texture(uBgTex, bgUv).rgb;
  if (uHasFg == 0) {
    return clamp(bg, 0.0, 1.0);
  }
  vec4 fg = texture(uFgTex, fgUv);
  return clamp(bg * (1.0 - fg.a) + fg.rgb, 0.0, 1.0);
}

float rgbToY(vec3 c) {
  return (16.0 / 255.0) + dot(c, vec3(46.5594, 156.6288, 15.8118) / 255.0);
}

float rgbToU(vec3 c) {
  return (128.0 / 255.0) + dot(c, vec3(-25.6642, -86.3358, 112.0) / 255.0);
}

float rgbToV(vec3 c) {
  return (128.0 / 255.0) + dot(c, vec3(112.0, -101.7303, -10.2697) / 255.0);
}

void main() {
  int fx = int(floor(gl_FragCoord.x));
  int fy = int(floor(gl_FragCoord.y));
  int W = uVideoSize.x;
  int H = uVideoSize.y;
  vec2 invSize = 1.0 / vec2(float(W), float(H));

  // Y 平面：fy in [0, H) -> 视频行 py = fy，每 texel 打包相邻 4 像素亮度
  if (fy < H) {
    float py = float(fy) + 0.5;
    float baseX = float(fx * 4) + 0.5;
    float y0 = rgbToY(sampleComposite(vec2(baseX + 0.0, py), invSize));
    float y1 = rgbToY(sampleComposite(vec2(baseX + 1.0, py), invSize));
    float y2 = rgbToY(sampleComposite(vec2(baseX + 2.0, py), invSize));
    float y3 = rgbToY(sampleComposite(vec2(baseX + 3.0, py), invSize));
    outColor = vec4(y0, y1, y2, y3);
    return;
  }

  int halfW = W / 2;
  int uEnd = H + (H / 4);

  // U 平面：fy in [H, H + H/4) -> 借硬件双线性过滤直接 1 次采样完成 2×2 盒式降采样
  if (fy < uEnd) {
    int linearIdx = (fy - H) * W + fx * 4;
    int uRow = linearIdx / halfW;
    int uCol0 = linearIdx - uRow * halfW;
    float py = float(uRow * 2) + 1.0;
    float u0 = rgbToU(sampleComposite(vec2(float((uCol0 + 0) * 2) + 1.0, py), invSize));
    float u1 = rgbToU(sampleComposite(vec2(float((uCol0 + 1) * 2) + 1.0, py), invSize));
    float u2 = rgbToU(sampleComposite(vec2(float((uCol0 + 2) * 2) + 1.0, py), invSize));
    float u3 = rgbToU(sampleComposite(vec2(float((uCol0 + 3) * 2) + 1.0, py), invSize));
    outColor = vec4(u0, u1, u2, u3);
    return;
  }

  // V 平面：fy in [H + H/4, H + H/2)
  int linearIdx = (fy - uEnd) * W + fx * 4;
  int vRow = linearIdx / halfW;
  int vCol0 = linearIdx - vRow * halfW;
  float py = float(vRow * 2) + 1.0;
  float v0 = rgbToV(sampleComposite(vec2(float((vCol0 + 0) * 2) + 1.0, py), invSize));
  float v1 = rgbToV(sampleComposite(vec2(float((vCol0 + 1) * 2) + 1.0, py), invSize));
  float v2 = rgbToV(sampleComposite(vec2(float((vCol0 + 2) * 2) + 1.0, py), invSize));
  float v3 = rgbToV(sampleComposite(vec2(float((vCol0 + 3) * 2) + 1.0, py), invSize));
  outColor = vec4(v0, v1, v2, v3);
}
`;

/**
 * GLSL 300 es 单 Pass 前背景预乘 Alpha 合成至默认 WebGL2 画布（供 WebCodecs GPU VideoFrame 零读回直编使用）。
 *
 * 坐标约定：输出到默认 WebGL 帧缓冲（Y 轴向上），`bgUv = gl_FragCoord.xy / uVideoSize` 与 WebGL2 离屏纹理一致，
 * `fgUv.y = 1.0 - bgUv.y` 将 Canvas 2D 顶行优先纹理翻转对齐，确保 `new VideoFrame(canvas)` 画面正向无翻转。
 */
export const COMPOSITE_RGBA_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uBgTex;
uniform sampler2D uFgTex;
uniform ivec2 uVideoSize;
uniform int uHasFg;

out vec4 outColor;

void main() {
  vec2 bgUv = gl_FragCoord.xy / vec2(uVideoSize);
  vec3 bg = texture(uBgTex, bgUv).rgb;
  if (uHasFg == 0) {
    outColor = vec4(clamp(bg, 0.0, 1.0), 1.0);
    return;
  }
  vec2 fgUv = vec2(bgUv.x, 1.0 - bgUv.y);
  vec4 fg = texture(uFgTex, fgUv);
  outColor = vec4(clamp(bg * (1.0 - fg.a) + fg.rgb, 0.0, 1.0), 1.0);
}
`;
