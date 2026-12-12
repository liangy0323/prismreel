/**
 * velvet-bokeh 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const VELVET_BOKEH_FRAGMENT_SHADER = `#version 300 es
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
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.03 + vec2(2.4, 5.1);
    a *= 0.5;
  }
  return v;
}

vec3 intimateBokeh(vec2 uv, vec2 pos, float rad, vec3 tint, float power) {
  vec2 dVec = (uv - pos) * vec2(1.14, 0.92);
  float d = length(dVec);
  float softDisc = smoothstep(rad * 1.10, rad * 0.12, d) * 0.42;
  float core = exp(-(d * d) / max(rad * rad * 0.42, 0.0005)) * 0.34;
  float halo = exp(-(d * d) / max(rad * rad * 2.4, 0.002)) * 0.30;
  return tint * (core + softDisc + halo) * power;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.22;

  vec2 p = uv * 1.15 + vec2(uPan * 0.20, 0.0);
  float mist1 = fbm(p + vec2(t * 0.14, -t * 0.10));
  float mist2 = fbm(p * 1.45 - vec2(t * 0.12, t * 0.08) + mist1 * 0.55);
  float velvetField = smoothstep(0.24, 0.90, mix(mist1, mist2, 0.5));

  vec3 col = mix(uC0 * 0.38, uC1 * 0.72, velvetField * 0.75);

  float winePoolL = exp(-length((uv - vec2(-0.52 + uPan * 0.18, 0.16)) * vec2(0.95, 1.25)) * 1.85);
  float winePoolR = exp(-length((uv - vec2(0.50 + uPan * 0.16, -0.18)) * vec2(0.95, 1.25)) * 1.95);
  col += uC1 * winePoolL * (0.48 + uBass * 0.28);
  col += mix(uC1, vec3(0.58, 0.24, 0.18), 0.45) * winePoolR * (0.42 + uMid * 0.24);

  vec3 candleAmber = vec3(0.92, 0.54, 0.28);
  vec3 deepBurgundy = vec3(0.58, 0.14, 0.30);
  vec3 smokedRose = mix(uC2, vec3(0.84, 0.34, 0.46), 0.45);

  vec3 bokehSum = vec3(0.0);
  for (int i = 0; i < 15; i++) {
    float fi = float(i);
    vec2 rnd = hash22(vec2(fi * 2.31 + 0.7, 6.13));
    float bx = (rnd.x * 1.88 - 0.94) + sin(t * (0.50 + rnd.y * 0.42) + fi * 1.9) * 0.10 + uPan * 0.15;
    float by = (hash12(vec2(fi, 3.9)) * 0.88 - 0.44) + cos(t * (0.38 + rnd.x * 0.32) + fi) * 0.06;

    float centerGuard = smoothstep(0.16, 0.54, length(vec2(bx * 0.90, by * 1.38)));
    float rad = mix(0.036, 0.125, pow(rnd.y, 1.45)) * (1.0 + uBass * 0.14 + uBeat * 0.07);

    vec3 tint = smokedRose;
    float pick = mod(fi, 3.0);
    if (pick > 1.5) tint = candleAmber;
    else if (pick > 0.5) tint = deepBurgundy;

    float breathe = 0.62 + 0.38 * sin(t * (1.4 + rnd.x * 1.6) + fi * 2.4) + uBass * 0.26 + uMid * 0.16;
    float power = mix(0.08, 0.34, centerGuard) * breathe;
    bokehSum += intimateBokeh(uv, vec2(bx, by), rad, tint, power);
  }
  col += bokehSum / (1.0 + bokehSum * 0.72);

  float lowStreakY = exp(-pow((uv.y + 0.26 - sin(t * 0.55) * 0.025) * 14.0, 2.0));
  float lowStreakX = exp(-abs(uv.x - uPan * 0.24) * 1.45);
  col += mix(candleAmber, smokedRose, 0.42) * lowStreakY * lowStreakX * (0.18 + uMid * 0.22 + uBeat * 0.14);

  vec2 gUv = uv * 20.0 + vec2(t * 0.22, -t * 0.16);
  vec2 gId = floor(gUv);
  vec2 gGv = fract(gUv) - 0.5;
  float gRnd = hash12(gId + 13.1);
  if (gRnd > 0.89) {
    vec2 mPos = (vec2(hash12(gId + 3.1), hash12(gId + 7.7)) - 0.5) * 0.44;
    float d = length(gGv - mPos);
    float dotSpark = smoothstep(0.052, 0.008, d) * smoothstep(0.45, 0.2, length(gGv));
    float tw = 0.45 + 0.55 * sin(uTime * 2.0 + gRnd * 32.0);
    col += candleAmber * dotSpark * tw * (0.38 + uHigh * 0.35);
  }

  float vig = smoothstep(1.34, 0.18, length(uv * vec2(0.84, 1.02)));
  col *= (0.40 + 0.60 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 43.0) - 0.5) * 0.016;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
