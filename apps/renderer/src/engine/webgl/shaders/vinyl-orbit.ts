/**
 * vinyl-orbit 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const VINYL_ORBIT_FRAGMENT_SHADER = `#version 300 es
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
  vec3 bg = uC0 * 0.22;
  vec2 sph = vec2(atan(dir.z, dir.x), asin(clamp(dir.y, -1.0, 1.0)));

  // 极淡银河尘埃带
  float band = exp(-pow(dir.y * 2.4 + dir.x * 0.35, 2.0) * 4.5);
  float dust = fbm2(sph * vec2(2.6, 4.2));
  bg += mix(uC1 * 0.12, uC2 * 0.06, dust) * band * dust;

  // 多尺度清晰深空星点（随引力弯曲自动呈现透镜畸变）
  vec3 g1 = dir * 95.0;
  vec3 id1 = floor(g1);
  vec3 f1 = fract(g1) - 0.5;
  float r1 = hash13(id1);
  if (r1 > 0.90) {
    vec3 offs = vec3(hash13(id1 + 5.1), hash13(id1 + 17.3), hash13(id1 + 31.7)) - 0.5;
    float d = length(f1 - offs * 0.52);
    float tw = 0.68 + 0.32 * sin(uTime * (1.8 + r1 * 3.0) + r1 * 50.0);
    float s = smoothstep(0.16, 0.0, d) * tw;
    vec3 starTint = mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.88, 0.70), fract(r1 * 29.0));
    bg += starTint * s * 0.95;
  }

  vec3 g2 = dir * 165.0;
  vec3 id2 = floor(g2);
  vec3 f2 = fract(g2) - 0.5;
  float r2 = hash13(id2 + 73.0);
  if (r2 > 0.93) {
    float d2 = length(f2);
    bg += vec3(0.85, 0.9, 1.0) * smoothstep(0.14, 0.0, d2) * 0.55;
  }

  return bg;
}

vec4 sampleAccretionPlane(vec3 hitPos, vec3 rayDir, float distToCenter) {
  const float R_IN = 1.62;
  const float R_OUT = 5.45;
  if (distToCenter < R_IN || distToCenter > R_OUT) {
    return vec4(0.0);
  }

  float radialT = (distToCenter - R_IN) / (R_OUT - R_IN);
  float innerEdge = smoothstep(0.0, 0.08, radialT);
  float outerFade = pow(clamp(1.0 - radialT, 0.0, 1.0), 1.65);

  // 开普勒差速旋转 + 极坐标流体丝带（彻底告别单调同心圆）
  float angle = atan(hitPos.z, hitPos.x);
  float spin = uTime * (0.85 / pow(distToCenter, 0.85));
  float spiralA = angle + spin + 2.4 / max(distToCenter, 1.0);
  vec2 swirlUv = vec2(cos(spiralA), sin(spiralA)) * (distToCenter * 0.72);

  float streak1 = fbm2(swirlUv * 1.35 + vec2(distToCenter * 0.95, -uTime * 0.14));
  float streak2 = fbm2(vec2(spiralA * 2.0, log(distToCenter) * 4.2 - uTime * 0.20));
  float fineRings = 0.70 + 0.30 * sin(distToCenter * 9.5 - uTime * 1.05 + streak1 * 4.5);
  float density = innerEdge * outerFade * (0.34 + 0.66 * streak1) * (0.50 + 0.50 * streak2) * fineRings;

  // 相对论多普勒聚束：顺行侧炽热白金，退行侧深熔铜红
  vec3 vel = normalize(vec3(-hitPos.z, 0.0, hitPos.x));
  float doppler = dot(vel, -rayDir) + uPan * 0.24;
  float beaming = clamp(1.0 + doppler * 0.62, 0.36, 1.78);

  float temp = clamp((1.0 - radialT) * 1.08 + streak1 * 0.32 + uBass * 0.22, 0.0, 1.0);
  vec3 col = mix(uC1 * 0.95, uC2 * 1.30, smoothstep(0.08, 0.68, temp));
  col = mix(col, vec3(1.0, 0.96, 0.86) * 1.55, smoothstep(0.68, 1.0, temp) * (0.58 + uBeat * 0.32));

  float energy = (1.12 + uBass * 0.48 + uMid * 0.18 + uBeat * 0.26) * beaming;
  float alpha = clamp(density * 1.38, 0.0, 0.92);
  return vec4(col * energy * alpha, alpha);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;

  // 10° 电影倾斜构图，星环斜掠深空
  float roll = -0.17;
  mat2 mRoll = mat2(cos(roll), -sin(roll), sin(roll), cos(roll));
  vec2 ruv = mRoll * uv;

  // 拉远电影长焦构图，完整框入漆黑视界球、上下双拱金环与深空星海
  vec3 ro = vec3(uPan * 1.55, 2.25 + uBass * 0.08, -18.2);
  vec3 target = vec3(0.0, -0.02, 0.0);
  vec3 forward = normalize(target - ro);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
  vec3 up = cross(forward, right);
  vec3 rd = normalize(forward * 1.92 + right * ruv.x + up * ruv.y);

  const float R_HORIZON = 1.02;
  vec3 pos = ro;
  vec3 dir = rd;
  vec3 hVec = cross(pos, dir);
  float h2 = dot(hVec, hVec);

  vec3 accum = vec3(0.0);
  float transmittance = 1.0;
  float minRadius = 100.0;
  bool absorbed = false;

  for (int i = 0; i < 104; i++) {
    float r = length(pos);
    minRadius = min(minRadius, r);
    if (r < R_HORIZON) {
      absorbed = true;
      break;
    }
    if (r > 28.0) {
      break;
    }

    // 精细自适应测地线步长，彻底消除光子环边缘锯齿噪点
    float stepSize = clamp(r * 0.056, 0.030, 0.38);
    vec3 prevPos = pos;

    // 精确广义相对论零测地线加速度：d²r/dλ² = -1.5 * h² * r / |r|^5
    float r5 = r * r * r * r * r + 0.001;
    vec3 accel = -1.5 * h2 * pos / r5;
    dir = normalize(dir + accel * stepSize);
    pos += dir * stepSize;

    // 赤道面（y = 0）精确线性求交，渲染零条纹的炽热旋转吸积盘（正面盘 + 引力弯曲上下拱）
    if ((prevPos.y > 0.0 && pos.y <= 0.0) || (prevPos.y < 0.0 && pos.y >= 0.0)) {
      float frac = prevPos.y / (prevPos.y - pos.y);
      vec3 hitPos = mix(prevPos, pos, frac);
      float hitR = length(hitPos);
      vec4 disk = sampleAccretionPlane(hitPos, dir, hitR);
      if (disk.a > 0.001) {
        accum += disk.rgb * transmittance;
        transmittance *= (1.0 - disk.a * 0.80);
        if (transmittance < 0.02) {
          break;
        }
      }
    }
  }

  // 紧贴光子球（r ≈ 1.54）的顺滑暖金爱因斯坦细环与柔和引力大气辉光
  float photonRing = exp(-abs(minRadius - 1.54) * 18.0) * (0.95 + uBass * 0.48 + uBeat * 0.30);
  accum += mix(uC2, vec3(1.0, 0.95, 0.85), 0.55) * photonRing * transmittance * (absorbed ? 0.12 : 1.0);

  vec3 col = accum;
  if (!absorbed) {
    col += sampleLensedCosmos(dir) * transmittance;
  }

  float haloRing = exp(-abs(length(ruv) - 0.25) * 8.0) * (0.16 + uBass * 0.14 + uHigh * 0.05);
  col += uC1 * haloRing * (absorbed ? 0.04 : 0.9);

  float vig = smoothstep(1.45, 0.30, length(uv * vec2(0.84, 1.04)));
  col *= (0.55 + 0.45 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 47.0) - 0.5) * 0.016;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
