// GLSL 300 es 流派片段着色器。
export default `#version 300 es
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

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.22;
  vec2 p = uv * 2.1 + vec2(uPan * 0.55, 0.0);

  vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3 - t * 0.8)));
  vec2 r = vec2(
    fbm(p + 3.4 * q + vec2(1.7 + uBass * 0.55, 9.2 + t * 0.6)),
    fbm(p + 3.4 * q + vec2(8.3 - t * 0.5, 2.8 + uMid * 0.4 + uHigh * 0.15))
  );
  float f = fbm(p + 3.2 * r);

  float fx = fbm(p + 3.2 * r + vec2(0.03, 0.0)) - f;
  float fy = fbm(p + 3.2 * r + vec2(0.0, 0.03)) - f;
  vec3 N = normalize(vec3(-fx * 18.0, -fy * 18.0, 1.0));
  vec3 L = normalize(vec3(uPan * 0.9, 0.45, 0.8));
  float spec = pow(max(dot(N, L), 0.0), 14.0);

  vec3 col = mix(uC0 * 0.45, uC1 * 1.1, smoothstep(0.18, 0.82, f));
  col = mix(col, uC2 * 1.25, smoothstep(0.35, 0.92, length(q) * 0.72) * (0.55 + uBass * 0.45 + uBeat * 0.15));
  col += (uC2 * 0.65 + vec3(0.28, 0.32, 0.4)) * spec * (0.45 + uBass * 0.5);

  float orb = exp(-length(uv - vec2(uPan * 0.42, 0.08)) * 2.3);
  col += uC2 * orb * (0.34 + uBass * 0.42 + uBeat * 0.16);

  float vig = smoothstep(1.35, 0.2, length(uv * vec2(0.85, 1.0)));
  col *= (0.42 + 0.58 * vig) * uBright;
  col += (hash(gl_FragCoord.xy + fract(uTime) * 53.0) - 0.5) * 0.025;
  col = col / (col + vec3(0.88));
  outColor = vec4(col, 1.0);
}`;
