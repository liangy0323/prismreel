/**
 * Apple Music 级液态流体封面 WebGL2 片段着色器（GLSL 300 es）
 *
 * 基于 WebGL2 硬件 Mipmap（`textureLod`）与多层流体域变形，将任意带文字/线条的专辑封面
 * 彻底融化为丝绸油画般的暗场流动色域，零文字重影，并自然汇入 Pass 2 电影级后期管线。
 */
export const COVER_LIQUID_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uCoverTex;
uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uPan;
uniform float uBright;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;

out vec4 outColor;

vec2 rotate2d(vec2 p, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return mat2(c, -s, s, c) * p;
}

vec3 sampleSilkCover(vec2 uv, float lod) {
  vec2 base = clamp(vec2(uv.x, 1.0 - uv.y), vec2(0.06), vec2(0.94));
  vec3 c0 = textureLod(uCoverTex, base, lod).rgb * 0.34;
  c0 += textureLod(uCoverTex, clamp(base + vec2( 0.08,  0.06), vec2(0.04), vec2(0.96)), lod + 0.5).rgb * 0.165;
  c0 += textureLod(uCoverTex, clamp(base + vec2(-0.08,  0.06), vec2(0.04), vec2(0.96)), lod + 0.5).rgb * 0.165;
  c0 += textureLod(uCoverTex, clamp(base + vec2( 0.08, -0.06), vec2(0.04), vec2(0.96)), lod + 0.5).rgb * 0.165;
  c0 += textureLod(uCoverTex, clamp(base + vec2(-0.08, -0.06), vec2(0.04), vec2(0.96)), lod + 0.5).rgb * 0.165;
  return c0;
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = uv - 0.5;
  if (aspect > 1.0) {
    p.x *= aspect * 0.68;
  } else {
    p.y /= max(aspect, 0.45) * 1.28;
  }

  float t = uTime * 0.22;
  float energy = clamp(uBass * 0.65 + uMid * 0.35, 0.0, 1.4);

  // 三重慢速流体旋涡域变形，彻底打散硬边缘并形成苹果音乐级丝绸色团
  vec2 q1 = rotate2d(p, t * 0.24 + uPan * 0.14);
  vec2 warp1 = vec2(
    sin(q1.y * 2.6 + t * 1.15 + uPan * 0.7) * 0.16,
    cos(q1.x * 2.4 - t * 0.98) * 0.16
  );

  vec2 q2 = rotate2d(p - warp1 * 0.55, -t * 0.19 + energy * 0.07);
  vec2 warp2 = vec2(
    cos(q2.y * 3.8 - t * 1.4 + uBeat * 0.28) * 0.11,
    sin(q2.x * 3.5 + t * 1.22) * 0.11
  );

  vec2 uvA = clamp((q1 + warp1 + warp2 * 0.6) * 0.58 + 0.5, vec2(0.05), vec2(0.95));
  vec2 uvB = clamp((q2 + warp2) * 0.52 + 0.5 + vec2(sin(t * 0.6) * 0.08, cos(t * 0.5) * 0.08), vec2(0.05), vec2(0.95));
  vec2 uvC = clamp(rotate2d(p, -t * 0.31) * 0.46 + 0.5 - warp1 * 0.45, vec2(0.05), vec2(0.95));

  // 利用硬件 Mipmap Level 4.6 ~ 5.6 完全融化封面文字，仅保留纯净饱满的油画色域与光团
  vec3 blobA = sampleSilkCover(uvA, 4.7);
  vec3 blobB = sampleSilkCover(uvB, 5.2);
  vec3 blobC = sampleSilkCover(uvC, 5.6);

  float w1 = 0.5 + 0.5 * sin(p.x * 2.1 - p.y * 1.7 + t * 1.1 + uPan * 0.75);
  float w2 = 0.5 + 0.5 * cos(p.x * 1.6 + p.y * 2.4 - t * 0.85);
  vec3 col = mix(mix(blobA, blobB, w1 * 0.68), blobC, w2 * 0.38);

  // 电影感饱和度微提 + 暗场基底融合，确保高级深邃而不发灰
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, 1.42 + uBass * 0.24);
  col = mix(col, uC0 * 0.42 + uC1 * 0.18, 0.16);

  // 柔和丝绸流光脉动，随 8D 声像左右轻缓掠过
  float sheen = exp(-pow((uv.x - (0.5 + uPan * 0.34)) * 1.9, 2.0)) * (0.09 + uBeat * 0.16 + uHigh * 0.09);
  col += (col * 0.72 + uC2 * 0.28) * sheen;

  // 柔和暗角与中下部歌词护航压暗，保证白字主标题与景深歌词通透清晰
  float r = length((uv - 0.5) * vec2(1.12, 1.08));
  float vignette = smoothstep(1.18, 0.16, r);
  float lyricScrim = 1.0 - smoothstep(0.16, 0.72, 1.0 - uv.y) * 0.15;
  col *= (0.44 + 0.52 * vignette) * lyricScrim * (0.86 + uBright * 0.12);

  // ACES Filmic 色调映射
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
