/**
 * neon-stage 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const NEON_STAGE_FRAGMENT_SHADER = `#version 300 es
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
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.03 + vec2(3.1, 7.4);
    a *= 0.5;
  }
  return v;
}

vec3 evalConcertLights(vec2 p, float t, float smoke, float isRefl) {
  vec3 sum = vec3(0.0);
  vec3 electricMint = vec3(0.16, 0.90, 0.72);
  vec3 coldWhite = vec3(0.84, 0.96, 1.0);

  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float norm = (fi - 2.0) * 0.5;
    vec2 origin = vec2(norm * 0.80 + uPan * 0.07, 0.78);

    float sweepFreq = 0.30 + fi * 0.065;
    float baseAngle = -norm * 0.32;
    float sweep = sin(t * sweepFreq + fi * 1.55) * 0.28 + uPan * 0.12;
    float ang = baseAngle + sweep;

    vec2 dir = vec2(sin(ang), -cos(ang));
    vec2 rel = p - origin;
    float along = dot(rel, dir);

    if (along > 0.02) {
      float perp = abs(rel.x * dir.y - rel.y * dir.x);
      float coneW = 0.013 + along * (0.118 + uBass * 0.024 + uBeat * 0.018);
      float beamCone = exp(-pow(perp / coneW, 2.0));
      float laserCore = exp(-pow(perp / max(coneW * 0.13, 0.0032), 2.0));
      float atten = exp(-along * 0.86) * smoothstep(0.02, 0.16, along);

      vec3 tint = (i == 2) ? coldWhite : ((mod(fi, 2.0) < 0.5) ? uC1 : mix(uC2, electricMint, 0.34));
      float strobe = 0.68 + 0.24 * sin(t * 2.0 + fi * 2.1) + uBass * 0.34 + uBeat * 0.44;
      float hazeDensity = mix(0.42 + 0.82 * smoke, 0.78, isRefl);

      sum += tint * beamCone * atten * hazeDensity * strobe * 0.48;
      sum += mix(tint, coldWhite, 0.52) * laserCore * atten * (0.36 + uBeat * 0.48 + uHigh * 0.20);
    }
  }

  float horizonY = -0.18;
  float stageGlow = exp(-pow((p.y - horizonY) * 6.2, 2.0)) * exp(-abs(p.x - uPan * 0.18) * 1.25);
  sum += mix(uC1, uC2, 0.58) * stageGlow * (0.40 + uBass * 0.38 + uBeat * 0.28) * (0.62 + 0.48 * smoke);

  float ringDist = length((p - vec2(uPan * 0.10, horizonY - 0.02)) * vec2(0.82, 1.22));
  float ringRadius = 0.30 + uBass * 0.04 + uBeat * 0.03;
  float haloArc = exp(-abs(ringDist - ringRadius) * 28.0) * smoothstep(horizonY - 0.03, horizonY + 0.14, p.y);
  sum += mix(uC2, coldWhite, 0.32) * haloArc * (0.28 + uBeat * 0.50 + uMid * 0.18);

  return sum;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime;
  float horizonY = -0.18;

  vec2 fogUv = uv * vec2(1.9, 1.55) + vec2(t * 0.06 + uPan * 0.12, -t * 0.10);
  float smoke1 = fbm(fogUv);
  float smoke2 = fbm(fogUv * 2.1 - vec2(t * 0.11, t * 0.05) + smoke1 * 0.95);
  float smoke = smoothstep(0.18, 0.88, mix(smoke1, smoke2, 0.55));

  vec3 col = mix(uC0 * 0.38, uC0 * 0.95 + uC1 * 0.085, smoothstep(0.55, -0.25, uv.y));
  col += uC1 * 0.065 * smoke * smoothstep(0.45, -0.22, uv.y);

  if (uv.y >= horizonY) {
    vec3 lights = evalConcertLights(uv, t, smoke, 0.0);
    col += lights;

    float lightLum = dot(lights, vec3(0.3, 0.5, 0.2));
    vec2 dustGrid = (uv + vec2(0.0, -t * 0.035)) * 32.0;
    vec2 dId = floor(dustGrid);
    vec2 dGv = fract(dustGrid) - 0.5;
    float rnd = hash12(dId);
    if (rnd > 0.82) {
      vec2 offs = (vec2(hash12(dId + 5.1), hash12(dId + 17.3)) - 0.5) * 0.52;
      float sparkle = smoothstep(0.065, 0.008, length(dGv - offs));
      float tw = 0.5 + 0.5 * sin(t * (2.6 + rnd * 4.0) + rnd * 30.0);
      col += mix(uC2, vec3(1.0), 0.5) * sparkle * tw * clamp(lightLum * 1.3, 0.0, 1.0) * 0.68;
    }
  } else {
    float floorDepth = clamp((horizonY - uv.y) * 2.9, 0.0, 1.0);
    float rippleX = (fbm(vec2(uv.x * 10.0, uv.y * 40.0 + t * 0.45)) - 0.5) * (0.015 + floorDepth * 0.044);
    float rippleY = (noise(vec2(uv.x * 18.0, uv.y * 55.0 - t * 0.6)) - 0.5) * 0.014;
    vec2 reflUv = vec2(uv.x + rippleX, horizonY + (horizonY - uv.y) * 1.12 + rippleY);

    vec3 reflLights = evalConcertLights(reflUv, t, smoke, 1.0);
    float fresnel = mix(0.72, 0.16, pow(floorDepth, 0.65));
    vec3 floorBase = mix(uC0 * 0.48, uC0 * 0.12, floorDepth);
    col = floorBase + reflLights * fresnel * vec3(0.84, 0.96, 1.06);

    float pulseDist = length(vec2(uv.x - uPan * 0.15, (uv.y - horizonY) * 3.8));
    float waveRing = exp(-abs(pulseDist - fract(t * 0.55) * 1.25) * 22.0) * (1.0 - fract(t * 0.55));
    col += uC2 * waveRing * (0.26 + uBeat * 0.58 + uBass * 0.25) * (1.0 - floorDepth * 0.5);
  }

  float seamLine = exp(-abs(uv.y - horizonY) * 155.0) * exp(-abs(uv.x) * 0.95);
  col += mix(uC2, vec3(0.92, 0.98, 1.0), 0.48) * seamLine * (0.40 + uBeat * 0.50 + uBass * 0.24);

  float vig = smoothstep(1.38, 0.22, length(uv * vec2(0.84, 1.02)));
  col *= (0.46 + 0.54 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(t) * 61.0) - 0.5) * 0.018;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
