/**
 * sonic-terrain 舞台的 WebGL2 片段着色器，供内置舞台注册表按标识选用。
 */
export const SONIC_TERRAIN_FRAGMENT_SHADER = `#version 300 es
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

// 计算某条 3D 音频频谱山脊在世界坐标 (wx, wz) 处的瞬时声压高度
float sampleWaveRidge(float wx, float wz, float t) {
  // 对称多频段声场包络：中央低频主峰 + 中频双翼谐波 + 高频外缘余波
  float absX = abs(wx);
  float bassEnv = exp(-wx * wx * 0.095);
  float midEnv = exp(-pow(absX - 2.35, 2.0) * 0.36) * 0.68;
  float highEnv = exp(-pow(absX - 4.35, 2.0) * 0.44) * 0.30;
  float bandEnv = bassEnv + midEnv + highEnv;

  // 行级节拍律动：历史波形片从远端地平线持续推进至镜头前
  float rowId = floor(wz * 1.92);
  float rowRand = hash11(rowId * 1.37 + 4.1);
  float kickBeat = pow(0.5 + 0.5 * cos(wz * 1.18 - t * 1.85), 4.0);
  float beatPulse = 0.58 + 0.42 * kickBeat + rowRand * 0.22;

  // 锐利谐波峰（Ridged Harmonic Spikes）：还原真实音频示波器与频谱瞬态尖峰
  float phaseA = wz * 0.62 - t * 1.45 + rowRand * 2.4;
  float phaseB = wz * 1.08 + t * 2.15 - rowRand * 3.1;
  float spikeLow = pow(max(0.0, 1.0 - abs(sin(wx * 0.92 + phaseA))), 2.6);
  float spikeMid = pow(max(0.0, 1.0 - abs(sin(wx * 2.15 - phaseB))), 3.4);
  float spikeHigh = pow(0.5 + 0.5 * sin(wx * 4.85 + wz * 1.65 - t * 3.8), 2.5);

  float flowNoise = noise2(vec2(wx * 0.72, wz * 0.54));
  float detailNoise = noise2(vec2(wx * 2.05 + 11.4, wz * 1.15 - t * 0.4));

  float bassH = (0.36 + uBass * 0.88 + uBeat * 0.48) * bassEnv * beatPulse * (0.45 + 0.85 * spikeLow) * (0.55 + 0.75 * flowNoise);
  float midH = (0.24 + uMid * 0.68) * (midEnv + bassEnv * 0.42) * spikeMid * (0.42 + 0.88 * detailNoise);
  float highH = (0.06 + uHigh * 0.26) * bandEnv * spikeHigh;

  // 外缘干净衰减回零基线，呈现精密光学仪器轮廓
  float edgeMask = smoothstep(7.4, 1.05, absX);
  return max(bassH + midH + highH, 0.0) * edgeMask;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float px = 1.0 / uRes.y;
  float t = uTime;

  const float FOV = 1.06;
  const float CAM_Y = 1.48;
  const float HORIZON_Y = 0.13;

  // 深黑曜石太空暗场：上方高对比度留白，歌词通透清晰
  float skyGrad = clamp((uv.y - HORIZON_Y) * 1.9, 0.0, 1.0);
  vec3 col = mix(uC0 * 0.72 + uC1 * 0.075, uC0 * 0.16, pow(skyGrad, 0.58));

  // 克制的地平线冷蓝大气散射窄带
  float horizonBand = exp(-pow((uv.y - HORIZON_Y) * 9.5, 2.0)) * (0.19 + uBass * 0.14 + uBeat * 0.08);
  col += mix(uC1, uC2, 0.35) * horizonBand;

  // 远空极微弱空间音频全息相位刻度弧（高阶声学仪器感，严格低亮度不抢歌词）
  if (uv.y > HORIZON_Y - 0.02) {
    vec2 hudPos = uv - vec2(uPan * 0.055, HORIZON_Y - 0.08);
    float r = length(hudPos);
    float ang = atan(hudPos.y, hudPos.x);
    float upperMask = smoothstep(HORIZON_Y - 0.01, HORIZON_Y + 0.09, uv.y) * smoothstep(0.54, 0.14, uv.y);

    float arc1 = 1.0 - smoothstep(0.55 * px, 1.55 * px, abs(r - 0.39));
    float arc2 = 1.0 - smoothstep(0.55 * px, 1.55 * px, abs(r - 0.50));
    float tickPhase = abs(fract(ang * 18.0 / 3.14159265 + 0.5) - 0.5);
    float tickMask = smoothstep(0.036, 0.009, tickPhase) * smoothstep(0.016, 0.011, abs(r - 0.445));
    float sweepAng = 1.570796 + sin(t * 0.48) * 0.78 + uPan * 0.35;
    float arcPulse = 0.55 + 0.45 * exp(-pow((ang - sweepAng) * 2.8, 2.0));

    col += mix(uC1, uC2, 0.72) * (arc1 * 0.15 + arc2 * 0.09 + tickMask * 0.18) * upperMask * arcPulse * (0.85 + uHigh * 0.35);

    // 极细腻深空声场尘埃微星点
    vec2 starGrid = (uv + vec2(uPan * 0.02, 0.0)) * 34.0;
    vec2 starCell = floor(starGrid);
    vec2 starF = fract(starGrid) - 0.5;
    float starRnd = hash12(starCell);
    if (starRnd > 0.84) {
      vec2 starOff = (vec2(hash12(starCell + 3.1), hash12(starCell + 8.7)) - 0.5) * 0.65;
      float starDot = smoothstep(0.09, 0.012, length(starF - starOff));
      float twinkle = 0.55 + 0.45 * sin(t * 2.2 + starRnd * 40.0);
      col += uC2 * starDot * twinkle * upperMask * 0.22;
    }
  }

  // 8D 空间激光雷达扫描平面位置
  float radarX = sin(t * 0.58) * 3.4 + uPan * 2.4;

  // 38 层真透视 3D 激光声浪山脊（由远及近绘制，精确暗面遮挡 + 屏幕像素级抗锯齿）
  const int LAYERS = 38;
  const float Z_MIN = 1.72;
  const float Z_STEP = 0.50;
  float scrollZ = fract(t * 1.05) * Z_STEP;
  float baseRowIndex = floor(t * 1.05);

  for (int i = LAYERS - 1; i >= 0; i--) {
    float fi = float(i);
    float z = Z_MIN + fi * Z_STEP - scrollZ;
    if (z < 1.25) continue;

    float depthNorm = clamp((z - Z_MIN) / (float(LAYERS) * Z_STEP), 0.0, 1.0);
    float proj = FOV / z;

    // 精确透视映射：d(wx) / d(uv.x) = z / FOV
    float wx = (uv.x - uPan * 0.055 * (1.0 - depthNorm)) / proj;
    float worldRowZ = (baseRowIndex + fi) * Z_STEP;

    float h = sampleWaveRidge(wx, worldRowZ, t);

    // 中心差分计算屏幕空间真实切线斜率，保证陡峭峰壁激光线均匀锐利
    float duv = px * 1.15;
    float dwx = duv / proj;
    float hLeft = sampleWaveRidge(wx - dwx, worldRowZ, t);
    float hRight = sampleWaveRidge(wx + dwx, worldRowZ, t);

    float baseY = HORIZON_Y - CAM_Y * proj;
    float ridgeY = baseY + h * proj * 1.12;
    float slope = min(abs((hRight - hLeft) * proj * 1.12) / (2.0 * duv), 5.5);
    float aaWidth = px * sqrt(1.0 + slope * slope);

    // 远景大气消隐与近景柔化，彻底消除生硬地平线截断
    float farFog = smoothstep(1.0, 0.16, depthNorm);
    float nearFade = smoothstep(1.25, 1.85, z);
    float layerVis = farFog * nearFade;

    // 1. 实体暗黑遮挡层 + 紧贴山脊下方的全息能量光幕
    float fillMask = smoothstep(ridgeY + aaWidth * 1.1, ridgeY - aaWidth * 1.1, uv.y);
    float belowDist = max(ridgeY - uv.y, 0.0);
    float underCurtain = exp(-belowDist * mix(26.0, 54.0, depthNorm));
    float energy = smoothstep(0.14, 1.05, h);

    // 精确屏幕像素级 1px 纵向 LiDAR 透视经线（无模糊竖条，随远距自动抗摩尔纹消隐）
    const float GRID_X = 0.88;
    float gx = abs(fract(wx / GRID_X + 0.5) - 0.5) * GRID_X;
    float gxPx = gx * proj / px;
    float longWire = (1.0 - smoothstep(0.45, 1.35, gxPx)) * smoothstep(14.5, 3.2, z);
    float wireMask = (underCurtain * 0.55 + (1.0 - energy) * exp(-belowDist * 16.0) * 0.28) * longWire;

    // 频率与能量色域：谷底电光钴蓝 → 坡面冰晶青蓝 → 峰顶电光白 + 极淡全息紫罗兰色散
    vec3 prismAccent = vec3(0.42, 0.36, 1.0);
    vec3 ridgeTint = mix(uC1 * 1.25, uC2 * 1.38, clamp(energy * 0.82 + (1.0 - depthNorm) * 0.18, 0.0, 1.0));
    ridgeTint = mix(ridgeTint, prismAccent * 1.28, smoothstep(0.55, 1.0, depthNorm) * 0.35);

    vec3 bodyCol = mix(uC0 * 0.32, uC0 * 0.58 + uC1 * 0.055, depthNorm);
    bodyCol += ridgeTint * (underCurtain * (0.16 + energy * 0.24 + uBass * 0.10) + wireMask * 0.42) * layerVis;

    col = mix(col, bodyCol, fillMask * smoothstep(1.0, 0.72, depthNorm));

    // 2. 亚像素级抗锯齿激光山脊轮廓线（外缘静谧暗弱，中央声浪峰锐利耀眼）
    float distToCrest = abs(uv.y - ridgeY) / max(aaWidth, px);
    float lineCore = 1.0 - smoothstep(0.38, 1.18, distToCrest);
    float lineHalo = exp(-distToCrest * 0.58);

    // 8D 雷达光束掠过时的瞬态白热高亮
    float radarHit = exp(-pow((wx - radarX) * 1.15, 2.0)) * (0.65 + uBeat * 0.72);
    float wingAtten = mix(0.28, 1.0, smoothstep(0.03, 0.24, h));
    float crestGain = (0.58 + energy * 1.05 + uBass * 0.34 + radarHit * 0.95) * wingAtten * layerVis;

    vec3 coreCol = mix(ridgeTint, vec3(0.92, 0.98, 1.0) * 1.55, clamp(energy * 0.58 + radarHit * 0.55, 0.0, 1.0));
    vec3 haloCol = mix(ridgeTint, prismAccent * 1.15, 0.22);
    col += (coreCol * lineCore * 1.32 + haloCol * lineHalo * 0.24) * crestGain;

    // 3. 音频峰值保持微光节点（Peak-Hold Telemetry Sparks）：仅浮于高能峰顶上方
    if (energy > 0.52 && z > 2.2 && z < 11.5) {
      float nodeCell = floor(wx * 1.45);
      float nodeCenter = (nodeCell + 0.5) / 1.45;
      float nodeSeed = hash12(vec2(nodeCell, baseRowIndex + fi));
      if (nodeSeed > 0.62) {
        float dxPx = abs(wx - nodeCenter) * proj / px;
        float floatOffset = (0.016 + 0.012 * fract(nodeSeed * 9.3)) * proj * 3.2;
        float dyPx = abs(uv.y - (ridgeY + floatOffset)) / px;
        float spark = exp(-(dxPx * dxPx + dyPx * dyPx) * 0.16);
        col += vec3(0.84, 0.96, 1.0) * spark * energy * layerVis * (0.72 + uHigh * 0.45);
      }
    }
  }

  // 轻柔暗角 + 电影级 ACES 色调映射
  float vig = smoothstep(1.45, 0.26, length(uv * vec2(0.82, 1.02)));
  col *= (0.48 + 0.52 * vig) * uBright;
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.014;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.95)), 1.0);
}`;
