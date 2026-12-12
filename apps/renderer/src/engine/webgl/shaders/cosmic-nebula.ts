/**
 * cosmic-nebula 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const COSMIC_NEBULA_FRAGMENT_SHADER = `#version 300 es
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

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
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
    p = rot * p * 2.04 + vec2(3.1, 7.4);
    a *= 0.5;
  }
  return v;
}

vec3 sampleLensedCosmos(vec3 dir) {
  vec3 bg = uC0 * 0.34;
  vec2 sph = vec2(atan(dir.z, dir.x), asin(clamp(dir.y, -1.0, 1.0)));

  float band = exp(-pow(dir.y * 2.05 + dir.x * 0.40, 2.0) * 3.0);
  vec2 q = vec2(fbm2(sph * 2.6 + vec2(0.0, uTime * 0.02)), fbm2(sph * 2.6 + vec2(4.1, 1.7)));
  float neb = fbm2(sph * vec2(2.4, 3.6) + q * 1.45);
  float wispy = smoothstep(0.28, 0.82, neb);
  vec3 cosmicViolet = vec3(0.26, 0.16, 0.64);
  bg += mix(uC1 * 0.56, cosmicViolet * 0.50, q.x) * band * wispy * (0.95 + uMid * 0.25);
  bg += uC2 * 0.25 * pow(wispy, 2.3) * band;

  vec3 g1 = dir * 92.0;
  vec3 id1 = floor(g1);
  vec3 f1 = fract(g1) - 0.5;
  float r1 = hash13(id1);
  if (r1 > 0.88) {
    vec3 offs = vec3(hash13(id1 + 5.1), hash13(id1 + 17.3), hash13(id1 + 31.7)) - 0.5;
    float d = length(f1 - offs * 0.52);
    float tw = 0.65 + 0.35 * sin(uTime * (1.8 + r1 * 3.0) + r1 * 50.0);
    float s = smoothstep(0.16, 0.0, d) * tw;
    vec3 starTint = mix(vec3(0.80, 0.90, 1.0), vec3(1.0, 0.92, 0.78), fract(r1 * 29.0));
    bg += starTint * s * 1.05;
  }

  vec3 g2 = dir * 168.0;
  vec3 id2 = floor(g2);
  vec3 f2 = fract(g2) - 0.5;
  float r2 = hash13(id2 + 73.0);
  if (r2 > 0.92) {
    bg += vec3(0.84, 0.92, 1.0) * smoothstep(0.14, 0.0, length(f2)) * 0.58;
  }

  return bg;
}

vec4 sampleAccretionPlane(vec3 hitPos, vec3 rayDir, float distToCenter) {
  const float R_IN = 1.56;
  const float R_OUT = 5.85;
  if (distToCenter < R_IN || distToCenter > R_OUT) {
    return vec4(0.0);
  }

  float radialT = (distToCenter - R_IN) / (R_OUT - R_IN);
  float innerEdge = smoothstep(0.0, 0.07, radialT);
  float outerFade = pow(clamp(1.0 - radialT, 0.0, 1.0), 1.55);

  float angle = atan(hitPos.z, hitPos.x);
  float spin = uTime * (0.95 / pow(distToCenter, 0.82));
  float spiralA = angle + spin + 2.6 / max(distToCenter, 1.0);
  vec2 swirlUv = vec2(cos(spiralA), sin(spiralA)) * (distToCenter * 0.70);

  float streak1 = fbm2(swirlUv * 1.38 + vec2(distToCenter * 0.9, -uTime * 0.16));
  float streak2 = fbm2(vec2(spiralA * 2.0, log(distToCenter) * 4.4 - uTime * 0.22));
  float fineRings = 0.72 + 0.28 * sin(distToCenter * 10.5 - uTime * 1.15 + streak1 * 4.2);
  float density = innerEdge * outerFade * (0.34 + 0.66 * streak1) * (0.50 + 0.50 * streak2) * fineRings;

  vec3 vel = normalize(vec3(-hitPos.z, 0.0, hitPos.x));
  float doppler = dot(vel, -rayDir) + uPan * 0.25;
  float beaming = clamp(1.0 + doppler * 0.65, 0.34, 1.75);

  float temp = clamp((1.0 - radialT) * 1.08 + streak1 * 0.28 + uBass * 0.20, 0.0, 1.0);
  vec3 col = mix(uC1 * 1.15, uC2 * 1.24, smoothstep(0.06, 0.62, temp));
  col = mix(col, vec3(1.0, 0.93, 0.80) * 1.48, smoothstep(0.66, 1.0, temp) * (0.62 + uBeat * 0.34));

  float energy = (1.02 + uBass * 0.44 + uMid * 0.18 + uBeat * 0.28) * beaming;
  float alpha = clamp(density * 1.36, 0.0, 0.92);
  return vec4(col * energy * alpha, alpha);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;

  float roll = -0.18;
  mat2 mRoll = mat2(cos(roll), -sin(roll), sin(roll), cos(roll));
  vec2 ruv = mRoll * uv;

  vec3 ro = vec3(uPan * 1.65, 2.28 + uBass * 0.08, -18.8);
  vec3 target = vec3(0.0, 0.02, 0.0);
  vec3 forward = normalize(target - ro);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
  vec3 up = cross(forward, right);
  vec3 rd = normalize(forward * 1.88 + right * ruv.x + up * ruv.y);

  const float R_HORIZON = 1.02;
  vec3 pos = ro;
  vec3 dir = rd;
  vec3 hVec = cross(pos, dir);
  float h2 = dot(hVec, hVec);

  vec3 accum = vec3(0.0);
  float transmittance = 1.0;
  float minRadius = 100.0;
  bool absorbed = false;

  for (int i = 0; i < 96; i++) {
    float r = length(pos);
    minRadius = min(minRadius, r);
    if (r < R_HORIZON) {
      absorbed = true;
      break;
    }
    if (r > 28.0) {
      break;
    }

    float stepSize = clamp(r * 0.058, 0.032, 0.40);
    vec3 prevPos = pos;

    float r5 = r * r * r * r * r + 0.001;
    vec3 accel = -1.5 * h2 * pos / r5;
    dir = normalize(dir + accel * stepSize);
    pos += dir * stepSize;

    if ((prevPos.y > 0.0 && pos.y <= 0.0) || (prevPos.y < 0.0 && pos.y >= 0.0)) {
      float frac = prevPos.y / (prevPos.y - pos.y);
      vec3 hitPos = mix(prevPos, pos, frac);
      float hitR = length(hitPos);
      vec4 disk = sampleAccretionPlane(hitPos, dir, hitR);
      if (disk.a > 0.001) {
        accum += disk.rgb * transmittance;
        transmittance *= (1.0 - disk.a * 0.78);
        if (transmittance < 0.02) {
          break;
        }
      }
    }
  }

  float photonRing = exp(-abs(minRadius - 1.54) * 20.0) * (0.90 + uBass * 0.46 + uBeat * 0.36);
  accum += mix(uC2, vec3(1.0, 0.93, 0.78), 0.62) * photonRing * transmittance * (absorbed ? 0.14 : 1.0);

  vec3 col = accum;
  if (!absorbed) {
    col += sampleLensedCosmos(dir) * transmittance;
  }

  float haloRing = exp(-abs(length(ruv) - 0.24) * 7.8) * (0.16 + uBass * 0.16 + uHigh * 0.06);
  col += mix(uC1, uC2, 0.55) * haloRing * (absorbed ? 0.04 : 0.90);

  float vig = smoothstep(1.46, 0.28, length(uv * vec2(0.84, 1.02)));
  col *= (0.54 + 0.46 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 47.0) - 0.5) * 0.016;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
