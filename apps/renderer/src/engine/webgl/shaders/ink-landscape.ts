/**
 * ink-landscape 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const INK_LANDSCAPE_FRAGMENT_SHADER = `#version 300 es
precision highp float;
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

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise1(float x) {
  float i = floor(x);
  float f = fract(x);
  float u = f * f * (3.0 - 2.0 * f);
  return mix(hash11(i), hash11(i + 1.0), u);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.02 + vec2(2.7, 5.3);
    a *= 0.5;
  }
  return v;
}

float mountainProfile(float x, float seed, float amp, float freq) {
  float px = x * freq + seed;
  float p1 = exp(-pow(sin(px * 0.58 + seed) * 1.45, 2.0));
  float p2 = exp(-pow(cos(px * 0.96 - seed * 1.3) * 1.55, 2.0)) * 0.65;
  float macro = 0.24 + p1 * 0.54 + p2 * 0.32;

  float detail = 0.0;
  float a = 0.46;
  float f = px * 1.45;
  for (int i = 0; i < 4; i++) {
    float n = noise1(f);
    float softRidge = 1.0 - abs(n * 2.0 - 1.0);
    detail += mix(n, softRidge, i < 2 ? 0.36 : 0.15) * a;
    f = f * 2.08 + seed * 1.31;
    a *= 0.46;
  }
  return (macro * 0.58 + detail * 0.42) * amp;
}

float inkMist(vec2 uv, float t, float layerOffset) {
  vec2 p = uv * vec2(1.65, 3.8) + vec2(t * (0.04 + layerOffset * 0.014), layerOffset * 3.1);
  vec2 q = vec2(fbm2(p), fbm2(p + vec2(4.2, 1.9)));
  return fbm2(p + q * 1.2);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.62;
  float px = 1.0 / max(uRes.y, 1.0);

  vec2 moonPos = vec2(0.46 + uPan * 0.11, 0.26);
  float moonDist = length(uv - moonPos);

  float skyGrad = clamp((uv.y + 0.36) * 1.15, 0.0, 1.0);
  vec3 col = mix(uC1 * 0.32 + uC2 * 0.07, uC0 * 0.68, pow(skyGrad, 0.72));

  float paperInk = fbm2(uv * vec2(2.4, 1.9) + vec2(t * 0.014, 0.0));
  col += mix(uC1, uC2, 0.42) * (paperInk - 0.46) * 0.10;

  vec3 moonTint = mix(uC2, vec3(0.95, 0.91, 0.78), 0.35);
  float moonHalo = exp(-moonDist * 2.8) * (0.36 + uMid * 0.15 + uBass * 0.08);
  float moonInnerGlow = exp(-moonDist * 9.5) * 0.32;
  float moonDisc = smoothstep(0.078, 0.056, moonDist);
  float moonVeil = fbm2(uv * 3.8 + vec2(t * 0.045, 1.4));
  col += moonTint * (moonHalo + moonInnerGlow);
  col = mix(col, moonTint * 1.05, moonDisc * (0.58 + 0.28 * (1.0 - moonVeil)));

  const float RIVER_Y = -0.32;

  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float depth = fi / 4.0;
    float parallaxX = uv.x + uPan * (0.04 + depth * 0.10) + t * (0.007 + depth * 0.010);

    float valleyDip = 1.0 - 0.46 * exp(-pow((uv.x - (0.38 - depth * 0.42)) * 1.9, 2.0));
    float baseLine = mix(0.02, -0.35, depth);
    float amp = mix(0.30, 0.24, depth) * valleyDip;
    float freq = mix(1.15, 1.72, depth);
    float ridgeY = baseLine + mountainProfile(parallaxX, 2.3 + fi * 5.7, amp, freq);

    float edgeSoft = mix(px * 4.5, px * 2.2, depth);
    float mMask = smoothstep(ridgeY + edgeSoft, ridgeY - edgeSoft, uv.y);

    float belowRidge = max(ridgeY - uv.y, 0.0);
    float ridgeRim = exp(-belowRidge * mix(15.0, 26.0, depth));
    float strokeTex = fbm2(vec2(parallaxX * 5.5, uv.y * 10.0 + fi * 2.3));

    float baseFade = exp(-max(uv.y - (baseLine - 0.02), 0.0) * mix(6.5, 10.5, depth));
    float mistRibbon = inkMist(uv, t, fi) * baseFade;

    vec3 mountainDark = mix(uC1 * 0.34 + uC0 * 0.60, uC0 * 0.24, pow(depth, 0.85));
    vec3 mineralJade = mix(uC1 * 1.08, uC2 * 0.78, 0.26 + (1.0 - depth) * 0.42);
    vec3 mountainCol = mix(mountainDark, mineralJade, ridgeRim * (0.48 + 0.45 * strokeTex));

    float moonLightOnPeak = exp(-abs(uv.x - moonPos.x) * 1.45) * ridgeRim;
    mountainCol += moonTint * moonLightOnPeak * (0.24 + uMid * 0.20 + uBeat * 0.08);

    col = mix(col, mountainCol, mMask * mix(0.84, 0.98, depth));

    vec3 mistCol = mix(uC1 * 0.56, moonTint * 0.78, 0.45 + (1.0 - depth) * 0.22);
    float mistAlpha = smoothstep(0.34, 0.88, mistRibbon) * mix(0.38, 0.22, depth) * (0.85 + uBass * 0.28 + uMid * 0.16);
    col = mix(col, mistCol, clamp(mistAlpha, 0.0, 0.54));
  }

  if (uv.y < RIVER_Y) {
    float rDepth = clamp((RIVER_Y - uv.y) * 4.5, 0.0, 1.0);
    vec3 riverBase = mix(uC0 * 0.46 + uC1 * 0.12, uC0 * 0.18, rDepth);
    float ripple = sin(uv.y * 125.0 + t * 1.5 + fbm2(uv * vec2(8.0, 26.0)) * 5.0) * 0.5 + 0.5;
    float moonTrailX = exp(-pow((uv.x - moonPos.x + (ripple - 0.5) * 0.055) * (6.8 - rDepth * 2.5), 2.0));
    float shimmer = moonTrailX * pow(ripple, 2.4) * (0.42 + uMid * 0.32 + uHigh * 0.16);
    vec3 riverCol = riverBase + moonTint * shimmer * (1.0 - rDepth * 0.35);
    float shoreBlend = smoothstep(RIVER_Y, RIVER_Y - 0.035, uv.y);
    col = mix(col, riverCol, shoreBlend);
  }

  vec2 spUv = uv * 18.0 + vec2(-t * 0.14, -t * 0.07);
  vec2 sId = floor(spUv);
  vec2 sGv = fract(spUv) - 0.5;
  float sRnd = hash12(sId + 11.7);
  if (sRnd > 0.90) {
    vec2 spPos = (vec2(hash12(sId + 2.3), hash12(sId + 7.9)) - 0.5) * 0.46;
    float dotGlow = smoothstep(0.055, 0.008, length(sGv - spPos)) * smoothstep(0.45, 0.2, length(sGv));
    float tw = 0.45 + 0.55 * sin(t * 2.2 + sRnd * 35.0);
    col += moonTint * dotGlow * tw * (0.36 + uHigh * 0.38);
  }

  float vig = smoothstep(1.44, 0.24, length(uv * vec2(0.84, 1.02)));
  col *= (0.48 + 0.52 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 37.0) - 0.5) * 0.016;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
