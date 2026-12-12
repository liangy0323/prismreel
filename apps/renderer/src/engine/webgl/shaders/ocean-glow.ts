/**
 * ocean-glow 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const OCEAN_GLOW_FRAGMENT_SHADER = `#version 300 es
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
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float waveHeight(vec2 p) {
  float t = uTime * 0.45;
  float amp = 1.65 + uBass * 1.15 + uBeat * 0.25;
  float swell = sin((p.x + p.y) * 0.042 + t * 0.65) * 1.9;
  float w1 = sin(p.x * 0.095 + t * 1.55 + swell) * 0.62;
  float w2 = sin(p.y * 0.145 - t * 1.15 + cos(p.x * 0.05 + t * 0.4) * 1.3) * 0.52;
  float w3 = sin((p.x * 0.16 - p.y * 0.12) + t * 1.85) * 0.24;
  float w4 = cos((p.x * 0.31 + p.y * 0.27) - t * 2.2) * (0.09 + uMid * 0.08 + uHigh * 0.04);
  return (w1 + w2 + w3 + w4) * amp;
}

vec3 waveNormal(vec2 p, float dist) {
  float e = 0.08 + dist * 0.0015;
  float hL = waveHeight(p - vec2(e, 0.0));
  float hR = waveHeight(p + vec2(e, 0.0));
  float hD = waveHeight(p - vec2(0.0, e));
  float hU = waveHeight(p + vec2(0.0, e));
  return normalize(vec3(hL - hR, 2.0 * e, hD - hU));
}

float starField(vec2 uv) {
  vec2 g = uv * 24.0;
  vec2 id = floor(g);
  vec2 gv = fract(g) - 0.5;
  float n = hash(id);
  if (n < 0.86) return 0.0;
  vec2 offs = vec2(hash(id + 13.7), hash(id + 41.3)) - 0.5;
  float d = length(gv - offs * 0.65);
  float twinkle = 0.55 + 0.45 * sin(uTime * (1.8 + n * 3.0) + n * 50.0);
  return smoothstep(0.09, 0.0, d) * twinkle;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 ro = vec3(uPan * 4.5, 13.5, 0.0);
  float pitch = -0.24 + uBass * 0.018;
  float yaw = uPan * 0.16;
  vec3 rd = normalize(vec3(uv.x, uv.y, 1.42));
  mat2 mp = mat2(cos(pitch), -sin(pitch), sin(pitch), cos(pitch));
  rd.yz = mp * rd.yz;
  mat2 my = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw));
  rd.xz = my * rd.xz;

  vec3 sunDir = normalize(vec3(uPan * 0.85, 0.2 + uBass * 0.04, 1.0));
  float horizonGrad = pow(clamp(1.0 - max(rd.y, 0.0) * 2.5, 0.0, 1.0), 2.4);
  vec3 skyCol = mix(uC0 * 0.28, uC1 * 0.68, horizonGrad);
  float sunHalo = pow(max(dot(rd, sunDir), 0.0), 10.0);
  float sunCore = pow(max(dot(rd, sunDir), 0.0), 180.0);
  skyCol += uC2 * sunHalo * (0.52 + uBass * 0.36 + uBeat * 0.12) + vec3(0.96, 1.0, 0.98) * sunCore * 0.95;

  if (rd.y > 0.015) {
    skyCol += vec3(0.86, 0.97, 1.0) * starField(rd.xz / (rd.y + 0.18)) * smoothstep(0.015, 0.2, rd.y) * 0.75;
  }

  vec3 col = skyCol;
  if (rd.y < 0.01) {
    float dist = 0.0;
    float prevDist = 0.0;
    bool hit = false;
    for (int i = 0; i < 96; i++) {
      vec3 p = ro + rd * dist;
      float d = p.y - waveHeight(p.xz);
      if (d <= 0.004 * dist + 0.01) {
        hit = true;
        break;
      }
      prevDist = dist;
      dist += max(d * 0.36, 0.05 + dist * 0.004);
      if (dist > 280.0) break;
    }
    if (hit) {
      float lo = prevDist;
      float hi = dist;
      for (int j = 0; j < 6; j++) {
        float mid = 0.5 * (lo + hi);
        vec3 pm = ro + rd * mid;
        if (pm.y - waveHeight(pm.xz) > 0.0) lo = mid;
        else hi = mid;
      }
      dist = 0.5 * (lo + hi);
      vec3 pos = ro + rd * dist;
      vec3 N = waveNormal(pos.xz, dist);
      vec3 V = -rd;
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.2);
      float diff = clamp(dot(N, sunDir) * 0.5 + 0.5, 0.0, 1.0);
      vec3 H = normalize(sunDir + V);
      float spec = pow(max(dot(N, H), 0.0), 72.0) * (1.4 + uBass * 1.1 + uBeat * 0.3);
      float sheen = pow(max(dot(N, H), 0.0), 12.0) * 0.46;

      vec3 waterBase = mix(uC0 * 0.32, uC1 * 0.92, diff * diff * (3.0 - 2.0 * diff));
      vec3 waterCol = waterBase + uC2 * (fresnel * 0.78 + sheen) + vec3(0.95, 1.0, 0.99) * spec;
      float fog = 1.0 - exp(-dist * 0.012);
      col = mix(waterCol, skyCol, clamp(fog, 0.0, 1.0));
    }
  }

  float vig = smoothstep(1.38, 0.26, length(uv * vec2(0.86, 1.05)));
  col *= (0.44 + 0.56 * vig) * uBright;
  col += (hash(gl_FragCoord.xy + fract(uTime) * 71.0) - 0.5) * 0.025;
  col = col / (col + vec3(0.82));
  outColor = vec4(pow(max(col, 0.0), vec3(0.92)), 1.0);
}`;
