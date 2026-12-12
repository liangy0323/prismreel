/**
 * rain-glass 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const RAIN_GLASS_FRAGMENT_SHADER = `#version 300 es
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

float smoothNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

vec3 bokehDisc(vec2 uv, vec2 pos, float radius, vec3 tint, float intensity) {
  float d = length(uv - pos);
  float fill = smoothstep(radius, radius * 0.18, d);
  float rim = smoothstep(radius * 1.06, radius * 0.80, d) - smoothstep(radius * 0.78, radius * 0.45, d);
  float halo = exp(-d * d / max(radius * radius * 2.8, 0.0005));
  return tint * (fill * 0.40 + rim * 0.28 + halo * 0.34) * intensity;
}

vec3 sampleRainyCity(vec2 uv, float blur) {
  float horizon = -0.06;
  vec2 parallaxUv = uv + vec2(uPan * 0.07, 0.0);

  // 雨夜天际与远处城市柔雾
  float skyT = clamp((parallaxUv.y - horizon) * 1.65, 0.0, 1.0);
  vec3 skyCol = mix(uC1 * 0.64 + vec3(0.05, 0.04, 0.09), uC0 * 0.32, pow(skyT, 0.72));

  // 柔和虚化的远景城市天际线剪影（消除垂直硬边界）
  float bldgF = (parallaxUv.x + 2.0) * 6.5;
  float bldgI = floor(bldgF);
  float bldgT = smoothstep(0.18, 0.82, fract(bldgF));
  float bldgH =
    horizon + 0.08 + mix(hash12(vec2(bldgI, 3.1)), hash12(vec2(bldgI + 1.0, 3.1)), bldgT) * 0.22;
  float edgeSoft = mix(0.035, 0.095, blur);
  float skylineMask = smoothstep(bldgH + edgeSoft, bldgH - edgeSoft, parallaxUv.y) * step(horizon - 0.02, parallaxUv.y);
  skyCol = mix(skyCol, uC0 * 0.24, skylineMask * 0.45);

  // 湿润沥青路面与纵向拉丝倒影
  float roadMask = smoothstep(horizon + 0.04, horizon - 0.04, parallaxUv.y);
  vec3 roadCol = mix(uC1 * 0.36, uC0 * 0.16, clamp((horizon - parallaxUv.y) * 2.2, 0.0, 1.0));
  vec3 col = mix(skyCol, roadCol, roadMask);

  // 集中在视平线与街道层的真实大光圈景深焦外光斑
  vec3 warmAmber = vec3(1.0, 0.68, 0.34);
  vec3 coolCyan = vec3(0.32, 0.80, 0.96);
  vec3 neonRose = mix(uC2, vec3(0.96, 0.44, 0.72), 0.42);

  for (int i = 0; i < 15; i++) {
    float fi = float(i);
    vec2 rnd = hash22(vec2(fi * 1.73, 5.19));
    float lx = (rnd.x * 1.68 - 0.84) + sin(uTime * 0.12 + fi) * 0.02;
    float ly = horizon + (rnd.y * 0.42 - 0.09);
    float baseSize = 0.018 + hash12(vec2(fi, 9.7)) * 0.036;
    float radius = mix(baseSize * 0.70, baseSize * 2.35, blur) + uBass * 0.009 + uBeat * 0.005;

    vec3 tint = warmAmber;
    if (mod(fi, 3.0) > 1.5) tint = neonRose;
    else if (mod(fi, 3.0) > 0.5) tint = coolCyan;

    float pulse = 0.80 + 0.20 * sin(uTime * (0.7 + rnd.x * 1.1) + fi) + uBass * 0.28 + uMid * 0.10;
    col += bokehDisc(parallaxUv, vec2(lx, ly), radius, tint, pulse * 0.54);

    // 湿润路面的柔和水波倒影柱
    if (parallaxUv.y < horizon + 0.03) {
      float reflY = horizon - abs(ly - horizon) * 0.92;
      float ripple = (smoothNoise(vec2(parallaxUv.x * 12.0, parallaxUv.y * 30.0 + uTime * 0.35)) - 0.5) * 0.045;
      float dx = abs(parallaxUv.x - lx + ripple) / max(radius * 0.78, 0.018);
      float dy = abs(parallaxUv.y - reflY) / max(radius * 3.8, 0.10);
      float streak = exp(-(dx * dx + dy * dy * 0.72));
      col += tint * streak * roadMask * pulse * 0.28;
    }
  }

  float sweep = exp(-pow((parallaxUv.x - uPan * 0.48) * 2.0, 2.0)) * (0.14 + uBass * 0.16);
  col += mix(uC2, warmAmber, 0.38) * sweep;

  return col;
}

float staticMicroDrops(vec2 uv, float t) {
  vec2 st = uv * 22.0;
  vec2 id = floor(st);
  vec2 gv = fract(st) - 0.5;
  vec2 n = hash22(id);
  vec2 offset = (n - 0.5) * 0.58;
  float d = length(gv - offset);
  float fade = fract(t * 0.03 + n.x);
  float lifecycle = smoothstep(0.0, 0.18, fade) * smoothstep(1.0, 0.62, fade);
  float size = 0.09 + n.y * 0.11;
  return smoothstep(size, size * 0.25, d) * lifecycle * step(0.56, n.x);
}

vec2 slidingRainLayer(vec2 uv, float t, float scale) {
  vec2 aspect = vec2(2.0, 1.0);
  vec2 st = uv * scale * aspect;
  st.y += t * 0.24;
  vec2 id = floor(st);
  float n = hash12(id);
  t += n * 6.28318;

  vec2 gv = fract(st) - 0.5;
  float y = -sin(t + sin(t + sin(t) * 0.5)) * 0.42;
  float wiggle = sin(uv.y * 12.0 + sin(uv.y * 24.0) * 0.5 + n * 18.0);
  float x = (n - 0.5) * 0.62 + wiggle * (0.11 - abs(n - 0.5) * 0.14);

  vec2 dropVec = (gv - vec2(x, y)) / aspect;
  float drop = smoothstep(0.056, 0.014, length(dropVec));

  vec2 trailPos = (gv - vec2(x, t * 0.24)) / aspect;
  trailPos.y = (fract(trailPos.y * 6.5) - 0.5) / 6.5;
  float trailBeads = smoothstep(0.022, 0.005, length(trailPos));
  float aboveDrop = smoothstep(-0.02, 0.03, gv.y - y);
  float topFade = smoothstep(0.48, y, gv.y);
  trailBeads *= aboveDrop * topFade;

  float fogTrail = smoothstep(0.052, 0.012, abs(dropVec.x)) * aboveDrop * topFade * 0.85;
  return vec2(max(drop, trailBeads * 0.62), max(drop, fogTrail));
}

vec2 evaluateGlassDrops(vec2 uv, float t) {
  float micro = staticMicroDrops(uv, t) * 0.48;
  vec2 layer1 = slidingRainLayer(uv, t * 0.70, 3.2);
  vec2 layer2 = slidingRainLayer(uv * 1.16 + vec2(1.73, 0.41), t * 0.92, 4.8) * vec2(0.72, 0.68);
  float height = max(max(micro, layer1.x), layer2.x);
  float clearMask = clamp(max(layer1.y, layer2.y) + micro * 0.4, 0.0, 1.0);
  return vec2(height, clearMask);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.72;

  vec2 dropInfo = evaluateGlassDrops(uv, t);
  float eps = 0.0032;
  float hX = evaluateGlassDrops(uv + vec2(eps, 0.0), t).x - dropInfo.x;
  float hY = evaluateGlassDrops(uv + vec2(0.0, eps), t).x - dropInfo.x;
  vec2 normal2d = vec2(hX, hY) * 11.5;

  // 凝雾玻璃与清晰水痕双层采景，水珠呈晶莹剔透折射而非暗点
  float localBlur = mix(0.88, 0.08, dropInfo.y);
  vec2 refractedUv = uv - normal2d * 0.22;
  vec3 col = sampleRainyCity(refractedUv, localBlur);

  vec3 mistTint = mix(uC0 * 0.46, uC1 * 0.56, 0.48) + vec3(0.025, 0.03, 0.05);
  col = mix(col, mistTint, (1.0 - dropInfo.y) * 0.14);

  // 柔和晶莹水珠顶边高光与极轻底部边缘阴影
  vec3 n3 = normalize(vec3(normal2d, 0.48));
  vec3 keyLight = normalize(vec3(0.36 + uPan * 0.35, 0.72, 0.60));
  float spec = pow(max(dot(n3, keyLight), 0.0), 22.0) * smoothstep(0.08, 0.48, dropInfo.x);
  float rimShadow = clamp(-normal2d.y * 0.24, 0.0, 0.12) * smoothstep(0.10, 0.45, dropInfo.x);
  col = col * (1.0 - rimShadow) + mix(vec3(0.95, 0.97, 1.0), uC2, 0.22) * spec * 0.82;
  col += col * smoothstep(0.15, 0.75, dropInfo.x) * 0.14;

  float vig = smoothstep(1.40, 0.26, length(uv * vec2(0.84, 1.04)));
  col *= (0.48 + 0.52 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 43.0) - 0.5) * 0.018;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
