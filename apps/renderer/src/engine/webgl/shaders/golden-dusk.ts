/**
 * golden-dusk 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const GOLDEN_DUSK_FRAGMENT_SHADER = `#version 300 es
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
    p = rot * p * 2.02 + vec2(2.3, 4.7);
    a *= 0.5;
  }
  return v;
}

float cloudDensity(vec2 uv, float t) {
  vec2 p = uv * vec2(1.65, 2.85) + vec2(t * 0.055, -0.10);
  vec2 warp = vec2(fbm(p * 0.85 + vec2(0.0, t * 0.035)), fbm(p * 0.85 + vec2(3.7, -t * 0.03)));
  float base = fbm(p + warp * 0.65);
  float ridgeBand = smoothstep(-0.52, -0.04, uv.y) * smoothstep(0.62, 0.04, uv.y);
  float lowSea = smoothstep(-0.08, -0.44, uv.y) * 0.62;
  return smoothstep(0.40, 0.74, base * (0.68 + ridgeBand * 0.46) + lowSea * 0.34);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.48;

  vec2 sunPos = vec2(0.44 + uPan * 0.22, 0.16 + uBass * 0.012);
  vec2 toSun = sunPos - uv;
  float sunDist = length(toSun);
  vec2 sunDir = toSun / max(sunDist, 0.001);

  float skyH = clamp((uv.y + 0.50) / 1.05, 0.0, 1.0);
  vec3 zenithDusk = uC0 * 0.88;
  vec3 duskRose = mix(vec3(0.30, 0.15, 0.22), uC1 * 0.82, 0.55);
  vec3 horizonGold = mix(uC1, uC2, 0.62);

  vec3 sky = mix(horizonGold * 0.68, duskRose, smoothstep(0.06, 0.52, skyH));
  sky = mix(sky, zenithDusk, smoothstep(0.42, 0.96, skyH));

  float sunCore = exp(-sunDist * 20.0);
  float sunHalo = exp(-sunDist * 3.5);
  float wideGlow = exp(-sunDist * 1.2);
  sky += vec3(1.0, 0.90, 0.70) * sunCore * (0.85 + uBass * 0.18);
  sky += uC2 * sunHalo * (0.52 + uMid * 0.20 + uBeat * 0.10);
  sky += mix(uC1, uC2, 0.5) * wideGlow * 0.22;

  float d = cloudDensity(uv, t);
  float dTowardSun = cloudDensity(uv + sunDir * 0.065, t);
  float silverLining = clamp(d - dTowardSun, 0.0, 1.0);
  float sunForward = exp(-sunDist * 1.75);

  vec3 cloudShadow = mix(uC0 * 0.78 + vec3(0.06, 0.03, 0.04), uC1 * 0.42, smoothstep(0.36, -0.36, uv.y));
  vec3 cloudRim = mix(uC2 * 1.15, vec3(1.0, 0.88, 0.64) * 1.32, sunForward);
  vec3 cloudCol = cloudShadow + cloudRim * (pow(silverLining, 0.88) * 1.95 + (1.0 - d) * sunForward * 0.22) * (0.85 + uMid * 0.22);

  vec3 col = mix(sky, cloudCol, d * 0.88);

  float rays = 0.0;
  float decay = 1.0;
  vec2 stepVec = (sunPos - uv) / 20.0;
  vec2 samplePos = uv;
  for (int i = 0; i < 20; i++) {
    samplePos += stepVec;
    float occ = cloudDensity(samplePos, t);
    rays += (1.0 - occ * 0.96) * decay;
    decay *= 0.925;
  }
  rays /= 20.0;
  float ang = atan(uv.y - sunPos.y, uv.x - sunPos.x);
  float shaftMod = 0.65 + 0.35 * sin(ang * 14.0 + fbm(vec2(ang * 3.0, t * 0.18)) * 4.5);
  float rayMask = exp(-sunDist * 0.95) * smoothstep(1.55, 0.06, sunDist);
  col += mix(uC2, vec3(1.0, 0.82, 0.50), 0.48) * pow(rays, 1.85) * shaftMod * rayMask * (0.76 + uBass * 0.30 + uMid * 0.22 + uBeat * 0.14);

  float fgCloud = fbm(uv * vec2(2.3, 3.2) + vec2(-t * 0.08, 2.1));
  float fgMask = smoothstep(-0.22, -0.52, uv.y) * smoothstep(0.28, 0.78, fgCloud);
  col = mix(col, uC0 * 0.55 + vec3(0.05, 0.025, 0.02), fgMask * 0.78);

  vec2 dustUv = uv * 24.0 + vec2(-t * 0.18, -t * 0.12);
  vec2 dId = floor(dustUv);
  vec2 dGv = fract(dustUv) - 0.5;
  vec2 rnd = hash22(dId + 9.3);
  if (rnd.x > 0.88) {
    vec2 mPos = (rnd - 0.5) * 0.44;
    float mote = smoothstep(0.055, 0.008, length(dGv - mPos)) * smoothstep(0.45, 0.2, length(dGv));
    float tw = 0.45 + 0.55 * sin(t * 2.2 + rnd.x * 30.0);
    col += vec3(1.0, 0.92, 0.72) * mote * tw * pow(rays, 1.4) * rayMask * (0.55 + uHigh * 0.40);
  }

  float vig = smoothstep(1.42, 0.22, length(uv * vec2(0.84, 1.02)));
  col *= (0.48 + 0.52 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 41.0) - 0.5) * 0.016;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
