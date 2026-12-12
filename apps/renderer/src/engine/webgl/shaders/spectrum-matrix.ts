/**
 * spectrum-matrix 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const SPECTRUM_MATRIX_FRAGMENT_SHADER = `#version 300 es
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

const float CELL = 0.9;
const float HALF_COLS = 14.0;
const float Z_FAR = 40.0;
const float MAX_H = 5.2;
const float BAR_HALF = 0.27;

// 声谱瀑布整体沿 +Z 匀速后移的偏移量（每行内容固定，新行从镜头前方升起）
float gScroll;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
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

// 频率归一化坐标：0 为中央低音，1 为两翼高频（左右镜像对称频谱）
float freqOf(vec2 cell) {
  return clamp((abs(cell.x + 0.5) - 0.5) / (HALF_COLS - 1.0), 0.0, 1.0);
}

// 单根频谱柱高度：合成频谱包络 + 旋律峰游走 + 实时三频能量（越靠近镜头的新行响应越强）
float barHeight(vec2 cell) {
  float f = freqOf(cell);
  float tk = cell.y * 0.21;
  float base = noise2(vec2(f * 3.2, tk)) * 0.7 + noise2(vec2(f * 9.0 + 5.0, tk * 1.7)) * 0.3;
  float melody = exp(-pow((f - (0.45 + 0.3 * sin(cell.y * 0.17))) * 6.0, 2.0));
  float env = mix(1.0, 0.38, pow(f, 0.8));
  // 历史行中每 4 行一次的底鼓脉冲，让声谱瀑布呈现清晰的节拍韵律
  float kick = pow(0.5 + 0.5 * cos(cell.y * 1.5708), 6.0) * pow(1.0 - f, 2.0);
  float shape = env * (pow(base, 2.2) * 2.0 + melody * 0.5) + kick * 0.55;

  float zc = (cell.y + 0.5) * CELL + gScroll;
  float live = exp(-max(zc, 0.0) * 0.07);
  float band = mix(mix(uBass, uMid, smoothstep(0.0, 0.45, f)), uHigh, smoothstep(0.45, 1.0, f));
  float h = 0.1 + shape * 2.3 * (0.65 + band * 1.7 * live) + uBeat * env * live * 0.7;
  float rise = smoothstep(0.0, 3.0, zc) * smoothstep(Z_FAR, Z_FAR - 6.0, zc);
  return min(h, 4.6) * rise + 0.02;
}

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

vec3 freqColor(float f) {
  return mix(uC1 * 1.5, uC2 * 1.15, smoothstep(0.0, 1.0, f));
}

// 网格 DDA + 单元内 SDF 混合步进：步长不超过当前单元边界，保证细柱阵不穿帮
float marchBars(vec3 ro, vec3 rd, float tMax, int maxSteps, out vec2 hitCell, out float hitH, inout vec3 glow) {
  hitCell = vec2(0.0);
  hitH = 0.0;
  float tt = 0.0;
  if (ro.y > MAX_H) {
    if (rd.y >= 0.0) return -1.0;
    tt = (ro.y - MAX_H) / -rd.y;
  }
  vec2 dirXZ = vec2(abs(rd.x) < 1e-4 ? 1e-4 : rd.x, abs(rd.z) < 1e-4 ? 1e-4 : rd.z);
  vec2 lastCell = vec2(1e5);
  float h = 0.0;
  bool valid = false;
  vec3 cellGlow = vec3(0.0);
  for (int i = 0; i < 180; i++) {
    if (i >= maxSteps || tt > tMax) break;
    vec3 p = ro + rd * tt;
    if (p.y > MAX_H + 0.01 && rd.y > 0.0) break;
    vec2 q = vec2(p.x, p.z - gScroll);
    vec2 cell = floor(q / CELL);
    if (cell != lastCell) {
      lastCell = cell;
      float zc = (cell.y + 0.5) * CELL + gScroll;
      valid = abs(cell.x + 0.5) < HALF_COLS && zc > 0.0 && zc < Z_FAR;
      h = valid ? barHeight(cell) : 0.0;
      cellGlow = valid ? freqColor(freqOf(cell)) * smoothstep(0.8, 3.6, h) : vec3(0.0);
    }
    vec2 local = q - (cell + 0.5) * CELL;
    float d = valid ? sdBox(vec3(local.x, p.y - h * 0.5, local.y), vec3(BAR_HALF, h * 0.5, BAR_HALF)) : 1e3;
    if (d < 0.0015 * tt + 0.001) {
      hitCell = cell;
      hitH = h;
      return tt;
    }
    vec2 wall = ((cell + step(0.0, dirXZ)) * CELL - q) / dirXZ;
    float stepLen = max(min(d, min(wall.x, wall.y) + 0.002), 0.002);
    // 高能柱顶端的体积霓虹辉光（近似泛光）
    glow += cellGlow * exp(-d * 6.0) * exp(-abs(p.y - h) * 2.2) * stepLen * 0.5;
    tt += stepLen;
  }
  return -1.0;
}

// 沿 Z 轴往复掠过柱阵与地面的激光扫描面，鼓点瞬态加亮
float laserScan(float z) {
  float scanZ = mod(uTime * 7.0, Z_FAR + 10.0) - 5.0;
  return exp(-abs(z - scanZ) * 2.5) * (0.45 + uBeat * 0.9);
}

// 自发光柱体：底部暗、顶部亮的能量渐变 + 全息线框棱边 + 高能顶盖
vec3 shadeBar(vec3 p, vec2 cell, float h, float tt) {
  vec2 q = vec2(p.x, p.z - gScroll);
  vec2 local = q - (cell + 0.5) * CELL;
  vec3 lp = vec3(local.x, p.y - h * 0.5, local.y);
  vec3 ext = vec3(BAR_HALF, max(h * 0.5, 0.001), BAR_HALF);
  vec3 dF = max(ext - abs(lp), 0.0);
  float a = min(dF.x, min(dF.y, dF.z));
  float b = max(dF.x, max(dF.y, dF.z));
  float second = dF.x + dF.y + dF.z - a - b;

  float f = freqOf(cell);
  vec3 fc = freqColor(f);
  float yN = clamp(p.y / max(h, 0.01), 0.0, 1.0);
  float heat = smoothstep(1.4, 3.8, h);
  vec3 hot = mix(fc, vec3(1.0, 0.92, 1.0), heat * 0.6);

  // 暗色玻璃柱体 + 自底向顶点亮的能量液位
  vec3 col = fc * (0.015 + 0.16 * yN * yN * yN);
  float px = 0.006 + tt * 0.0011;
  float edge = 1.0 - smoothstep(px, px * 2.6, second);
  col += hot * edge * (0.85 + heat * 0.9) * (0.35 + 0.65 * yN);
  if (dF.y <= a + 1e-4 && lp.y > 0.0) {
    col += hot * (0.16 + heat * 0.95 + uBeat * 0.4);
  }
  col += uC2 * laserScan(p.z) * 1.1;
  return col;
}

vec3 skyColor(vec3 rd) {
  vec3 col = mix(uC0 * 0.6 + uC1 * 0.05, uC0 * 0.25, smoothstep(0.0, 0.45, rd.y));
  col += mix(uC1, uC2, 0.5) * exp(-abs(rd.y) * 18.0) * (0.1 + uBass * 0.1);
  return col;
}

// 暗色镜面地台：单元网格细线 + 激光扫描 + 柱阵倒影
vec3 shadeFloor(vec3 p, vec3 rd, float tt) {
  vec2 q = vec2(p.x, p.z - gScroll);
  vec2 g = abs(fract(q / CELL) - 0.5);
  float lineD = (0.5 - max(g.x, g.y)) * CELL;
  float line = 1.0 - smoothstep(0.0, 0.01 + tt * 0.004, lineD);
  float inside = step(abs(p.x), HALF_COLS * CELL) * step(0.0, p.z) * step(p.z, Z_FAR);
  vec3 col = uC0 * 0.15 + mix(uC1, uC2, 0.6) * line * 0.22 * inside;
  col += uC2 * laserScan(p.z) * 0.8 * inside;

  vec3 rrd = reflect(rd, vec3(0.0, 1.0, 0.0));
  vec2 rc;
  float rh;
  vec3 rGlow = vec3(0.0);
  float tr = marchBars(p + vec3(0.0, 0.01, 0.0), rrd, 40.0, 90, rc, rh, rGlow);
  float fresnel = 0.18 + 0.5 * pow(1.0 - max(-rd.y, 0.0), 4.0);
  col += rGlow * fresnel;
  if (tr > 0.0) {
    vec3 rp = p + rrd * tr;
    col += shadeBar(rp, rc, rh, tt + tr) * fresnel * exp(-tr * 0.18);
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  gScroll = uTime * 1.4;

  // 高机位俯瞰声谱瀑布，随时间缓慢横移，8D 声像带动镜头左右偏移
  vec3 ro = vec3(sin(uTime * 0.08) * 2.2 + uPan * 1.8, 8.2 + uBass * 0.15, -9.5);
  vec3 ta = vec3(uPan * 0.6, 0.0, 14.0);
  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw));
  vec3 up = cross(fw, rt);
  vec3 rd = normalize(fw * 1.35 + rt * uv.x + up * uv.y);

  float tFloor = rd.y < 0.0 ? -ro.y / rd.y : 1e4;
  vec2 cell;
  float h;
  vec3 glow = vec3(0.0);
  float tHit = marchBars(ro, rd, min(tFloor, 120.0), 180, cell, h, glow);

  vec3 col;
  float tt;
  if (tHit > 0.0) {
    tt = tHit;
    col = shadeBar(ro + rd * tHit, cell, h, tHit);
  } else if (rd.y < 0.0) {
    tt = tFloor;
    col = shadeFloor(ro + rd * tFloor, rd, tFloor);
  } else {
    tt = 1e4;
    col = skyColor(rd);
  }
  col = mix(col, skyColor(rd), clamp(1.0 - exp(-tt * 0.032), 0.0, 1.0));
  col += glow * (0.8 + uBass * 0.6);

  float vig = smoothstep(1.45, 0.28, length(uv * vec2(0.84, 1.04)));
  col *= (0.5 + 0.5 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 59.0) - 0.5) * 0.016;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
