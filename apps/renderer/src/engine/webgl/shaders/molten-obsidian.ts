/**
 * molten-obsidian 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const MOLTEN_OBSIDIAN_FRAGMENT_SHADER = `#version 300 es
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

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.04 + vec2(4.1, 1.9);
    a *= 0.5;
  }
  return v;
}

float ridgedFbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.54;
  float weight = 1.0;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
    n = n * n * weight;
    weight = clamp(n * 1.85, 0.14, 1.0);
    sum += n * amp;
    p = rot * p * 2.06 + vec2(1.9, 6.7);
    amp *= 0.5;
  }
  return sum;
}

float evalObsidianField(vec2 p, float t) {
  vec2 q = vec2(fbm(p * 0.85 + vec2(0.0, -t * 0.12)), fbm(p * 0.85 + vec2(5.2, 2.7 - t * 0.10)));
  return ridgedFbm(p + q * (1.35 + uBass * 0.22));
}

float emberLayer(vec2 uv, float t, float scale, float speed) {
  vec2 st = uv * scale;
  st.y -= t * speed;
  st.x += sin(uv.y * 4.2 + t * 1.05) * 0.22;
  vec2 id = floor(st);
  vec2 gv = fract(st) - 0.5;
  vec2 rnd = hash22(id + scale);
  if (rnd.x < 0.80) return 0.0;

  vec2 pos = (rnd - 0.5) * 0.44;
  pos.x += sin(t * (1.6 + rnd.y * 2.2) + rnd.x * 20.0) * 0.09;
  float d = length(gv - pos);
  float cellFade = smoothstep(0.46, 0.22, max(abs(gv.x), abs(gv.y)));
  float flick = 0.52 + 0.48 * sin(t * (5.2 + rnd.x * 6.0) + rnd.y * 40.0);
  float core = smoothstep(0.055, 0.008, d);
  float glow = smoothstep(0.19, 0.0, d) * 0.35;
  return (core + glow) * cellFade * flick;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.42;

  vec2 corePos = vec2(uPan * 0.22, -0.18);
  float distToCore = length(uv - corePos);
  float shockWave = exp(-abs(distToCore - fract(uTime * 0.48) * 1.35) * 14.0) * (1.0 - fract(uTime * 0.48));
  vec2 dirFromCore = normalize(uv - corePos + vec2(0.0001));
  vec2 heatUv = uv + dirFromCore * shockWave * (0.010 + uBeat * 0.018);

  vec2 p = heatUv * 2.15 + vec2(uPan * 0.35, -t * 0.14);
  float r = evalObsidianField(p, t);

  float eps = 0.024;
  float rx = evalObsidianField(p + vec2(eps, 0.0), t) - r;
  float ry = evalObsidianField(p + vec2(0.0, eps), t) - r;
  vec3 N = normalize(vec3(-rx * 16.0, -ry * 16.0, 1.0));
  vec3 L = normalize(vec3(uPan * 0.8 + 0.25, -0.35, 0.78));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);

  float diff = clamp(dot(N, L) * 0.5 + 0.5, 0.0, 1.0);
  float spec = pow(max(dot(N, H), 0.0), 26.0);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.2);

  vec3 obsidian = mix(uC0 * 0.24, uC0 * 0.85 + vec3(0.04, 0.024, 0.02), diff);
  obsidian += (uC1 * 0.48 + uC2 * 0.28) * (spec * 0.54 + rim * 0.26) * (0.78 + uBass * 0.42);

  float outerHeat = smoothstep(0.56, 0.88, r);
  float fissure = smoothstep(0.68, 0.96, r);
  float hotCore = smoothstep(0.84, 1.04, r);
  float pulseBoost = 0.78 + uBass * 0.58 + uBeat * 0.68 + shockWave * (0.42 + uBeat * 0.58);

  float thermalZone = smoothstep(0.66, -0.45, uv.y) * 0.78 + 0.22;
  vec3 magma = uC1 * outerHeat * 0.85;
  magma += mix(uC1 * 1.45, uC2 * 1.65, smoothstep(0.0, 0.72, fissure)) * pow(fissure, 1.45);
  magma += vec3(1.0, 0.94, 0.76) * 1.75 * hotCore * (0.55 + uBeat * 0.45);

  vec3 col = obsidian + magma * pulseBoost * thermalZone * 1.05;

  float furnaceGlow = exp(-distToCore * 1.95);
  col += mix(uC1, uC2, 0.35) * furnaceGlow * (0.24 + uBass * 0.32 + uBeat * 0.20);

  float smoke = fbm(uv * vec2(2.2, 1.6) + vec2(t * 0.16, -t * 0.32));
  float topSmokeMask = smoothstep(-0.18, 0.56, uv.y) * smoothstep(0.26, 0.84, smoke);
  col = mix(col, uC0 * 0.30, topSmokeMask * 0.62);

  float e1 = emberLayer(uv, uTime, 13.0, 0.40 + uBass * 0.22);
  float e2 = emberLayer(uv + vec2(3.7, 1.2), uTime, 22.0, 0.58 + uBass * 0.28) * 0.68;
  vec3 emberCol = mix(uC2, vec3(1.0, 0.94, 0.76), 0.42);
  col += emberCol * (e1 + e2) * (0.72 + uBeat * 0.62 + uHigh * 0.32);

  float vig = smoothstep(1.38, 0.22, length(uv * vec2(0.84, 1.02)));
  col *= (0.44 + 0.56 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 57.0) - 0.5) * 0.018;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
