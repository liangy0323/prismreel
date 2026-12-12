/**
 * neon-rain-street 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const NEON_RAIN_STREET_FRAGMENT_SHADER = `#version 300 es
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
    p = rot * p * 2.02 + vec2(2.1, 4.7);
    a *= 0.5;
  }
  return v;
}

vec2 softNeonBox(vec2 p, vec2 center, vec2 halfSize, float blur) {
  vec2 d = abs(p - center) - halfSize;
  float sdf = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  float core = smoothstep(blur * 0.52, -blur * 0.28, sdf);
  float halo = exp(-max(sdf, 0.0) / max(blur * 2.1, 0.01));
  return vec2(core, halo);
}

vec3 evalMidnightStreet(vec2 p, float t, float blurScale) {
  const float HORIZON_Y = -0.06;
  vec3 rubyRed = uC2;
  vec3 warmAmber = vec3(1.0, 0.48, 0.12);
  vec3 jadeNeon = vec3(0.04, 0.86, 0.68);
  vec3 warmGold = vec3(1.0, 0.72, 0.36);

  float skyH = clamp((p.y - HORIZON_Y) * 1.45, 0.0, 1.0);
  vec3 col = mix(uC1 * 0.28 + vec3(0.03, 0.015, 0.018), uC0 * 0.35, pow(skyH, 0.58));

  float fogCore = exp(-pow((p.y - HORIZON_Y - 0.02) * 6.5, 2.0)) * exp(-abs(p.x - uPan * 0.12) * 1.9);
  col += mix(warmAmber, rubyRed, 0.55) * fogCore * (0.20 + uBass * 0.16);

  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float side = (mod(fi, 2.0) < 0.5) ? -1.0 : 1.0;
    float depthIdx = floor(fi * 0.5);
    float zCycle = fract(depthIdx / 6.0 - t * 0.055);
    float persp = mix(0.18, 1.0, zCycle);

    float laneOffset = mix(0.20, 0.88, persp) + hash11(fi * 3.7 + 1.1) * 0.09;
    float sx = side * laneOffset + uPan * 0.14 * persp;
    float sy = HORIZON_Y + mix(0.04, 0.35, persp) + (hash11(fi * 7.3) - 0.5) * 0.12 * persp;

    bool isVertical = hash11(fi * 5.1) > 0.34;
    vec2 boxSize = isVertical
      ? vec2(0.015, 0.088) * (0.45 + 0.82 * persp)
      : vec2(0.072, 0.018) * (0.45 + 0.82 * persp);

    float blur = mix(0.016, 0.036, persp) * blurScale;
    vec2 box = softNeonBox(p, vec2(sx, sy), boxSize, blur);

    vec3 tint = jadeNeon;
    float cPick = mod(fi, 3.0);
    if (cPick > 1.5) tint = rubyRed;
    else if (cPick > 0.5) tint = warmAmber;

    float vis = smoothstep(0.0, 0.18, zCycle) * smoothstep(1.0, 0.82, zCycle);
    float flicker = 0.86 + 0.14 * sin(t * (1.8 + fi * 0.7) + fi * 4.2) + uMid * 0.24 + uBeat * 0.18;
    float weight = vis * flicker * mix(0.32, 0.74, persp);
    col += (mix(tint, vec3(1.0, 0.94, 0.90), 0.32) * box.x * 0.78 + tint * box.y * 0.52) * weight;
  }

  for (int j = 0; j < 6; j++) {
    float fj = float(j);
    float prog = fract(fj / 6.0 + t * (0.09 + mod(fj, 2.0) * 0.04));
    float near = pow(prog, 1.85);
    float isRightLane = (mod(fj, 2.0) < 0.5) ? 1.0 : -1.0;

    float cx = isRightLane * mix(0.04, 0.26, near) + uPan * 0.12 * near;
    float cy = HORIZON_Y + mix(0.006, 0.032, near);
    float sep = mix(0.011, 0.044, near);
    float rad = mix(0.008, 0.022, near) * blurScale;

    vec3 lampCol = (isRightLane > 0.0) ? rubyRed : warmGold;
    float laneEnergy = (isRightLane > 0.0) ? 0.88 : 0.46;
    float vis = smoothstep(0.0, 0.15, prog) * smoothstep(1.0, 0.75, prog);
    float dL = length((p - vec2(cx - sep, cy)) * vec2(1.0, 1.35));
    float dR = length((p - vec2(cx + sep, cy)) * vec2(1.0, 1.35));
    float lamps = exp(-dL / max(rad, 0.005)) + exp(-dR / max(rad, 0.005));
    float trail = exp(-abs(p.y - cy) / max(rad * 0.85, 0.005)) * exp(-abs(p.x - cx) / max(sep * 2.6, 0.035)) * 0.32;
    col += lampCol * (lamps * 0.52 + trail) * vis * laneEnergy * (0.85 + uBass * 0.45 + uBeat * 0.35);
  }

  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime;
  const float HORIZON_Y = -0.06;

  vec3 col;
  if (uv.y >= HORIZON_Y) {
    col = evalMidnightStreet(uv, t, 1.0);
    float mist = fbm(uv * vec2(2.4, 1.8) + vec2(t * 0.05, -t * 0.08));
    col += mix(uC1, uC2, 0.20) * mist * 0.06 * smoothstep(0.45, HORIZON_Y, uv.y);
  } else {
    float roadDepth = clamp((HORIZON_Y - uv.y) * 2.4, 0.0, 1.0);
    float perspZ = 0.55 / max(HORIZON_Y - uv.y + 0.02, 0.02);
    vec2 roadWorld = vec2(uv.x * perspZ, perspZ + t * 1.15);

    float asphaltTex = fbm(roadWorld * vec2(1.6, 0.62));
    float puddleMask = smoothstep(0.30, 0.72, fbm(roadWorld * vec2(0.55, 0.24) + vec2(3.1, 1.7)));

    float rippleX = (noise(vec2(uv.x * 18.0, uv.y * 72.0 + t * 1.5)) - 0.5) * mix(0.014, 0.048, 1.0 - puddleMask * 0.55);
    float rippleY = (asphaltTex - 0.5) * mix(0.022, 0.075, roadDepth);

    vec2 rainCell = floor(roadWorld * 0.85);
    vec2 rainGv = fract(roadWorld * 0.85) - 0.5;
    float rSeed = hash12(rainCell);
    float rPhase = fract(t * (0.65 + rSeed * 0.45) + rSeed * 7.3);
    float rDist = length(rainGv);
    float rainRing = sin((rDist - rPhase * 0.42) * 38.0) * exp(-abs(rDist - rPhase * 0.42) * 18.0) * (1.0 - rPhase);
    float ringDisp = rainRing * puddleMask * 0.014 * smoothstep(0.0, 0.35, roadDepth);

    vec2 reflUv = vec2(uv.x + rippleX + ringDisp, HORIZON_Y + (HORIZON_Y - uv.y) * 0.92 + rippleY);
    vec3 reflMain = evalMidnightStreet(reflUv, t, mix(1.25, 1.90, roadDepth));
    vec3 reflStreak = evalMidnightStreet(vec2(reflUv.x, HORIZON_Y + (HORIZON_Y - uv.y) * 0.46), t, 1.65);

    vec3 roadBase = mix(uC0 * 0.40, uC0 * 0.12, roadDepth);
    float fresnel = mix(0.92, 0.34, pow(roadDepth, 0.58)) * mix(0.58, 1.18, puddleMask);
    col = roadBase + mix(reflMain, reflStreak, 0.48) * fresnel;

    float centerLine = exp(-abs(roadWorld.x - uPan * 0.4) * 5.6) * smoothstep(0.35, 0.65, sin(roadWorld.y * 2.2));
    col += vec3(0.95, 0.65, 0.30) * centerLine * 0.06 * (1.0 - roadDepth * 0.4);
  }

  float sceneLum = dot(col, vec3(0.30, 0.50, 0.20));
  vec2 rainUv = vec2(uv.x * 42.0 + uv.y * 5.5, uv.y * 7.2 + t * 4.2);
  vec2 rId = floor(rainUv);
  vec2 rGv = fract(rainUv) - 0.5;
  float rr = hash12(rId);
  if (rr > 0.84) {
    float xOff = (hash12(rId + 4.2) - 0.5) * 0.48;
    float streak = smoothstep(0.042, 0.005, abs(rGv.x - xOff)) * smoothstep(0.42, 0.05, abs(rGv.y));
    col += mix(vec3(0.70, 0.96, 0.92), uC2, 0.35) * streak * clamp(sceneLum * 1.2, 0.02, 0.35) * (0.24 + uHigh * 0.26);
  }

  float edgeGlow = exp(-pow((abs(uv.x) - 0.90) * 3.4, 2.0)) * smoothstep(0.4, -0.35, uv.y);
  col += uC2 * edgeGlow * (0.14 + uBeat * 0.14);

  float vig = smoothstep(1.40, 0.20, length(uv * vec2(0.84, 1.02)));
  col *= (0.44 + 0.56 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(t) * 67.0) - 0.5) * 0.018;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
