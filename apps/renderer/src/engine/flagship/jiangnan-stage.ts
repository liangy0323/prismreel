import { POST_FX_HEADER } from '../webgl/post-fx';
import { MUSIC_VISUAL_FLAGSHIPS } from '@prismreel/shared';

import { hexToRgb01 } from '../webgl/color';
import type { FlagshipSceneId, FlagshipRenderer, RenderAudioFrame, FlagshipRenderParams } from './types';
import { createJiangnanPaintLayers, JIANGNAN_LANTERN_LIGHTS, JIANGNAN_WATERLINE_TOP_RATIO } from './jiangnan-layers';

const FULLSCREEN_VERTEX_SHADER = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const WATERLINE_UV_Y = (1 - JIANGNAN_WATERLINE_TOP_RATIO).toFixed(4);

/**
 * 将光源表编译为 GLSL 常量数组初始化代码，保证着色器光晕与 2D 建筑画层精确像素对齐
 */
const buildLanternShaderConsts = (): string => {
  const posRad = JIANGNAN_LANTERN_LIGHTS.map(
    (l) => `vec4(${l.x.toFixed(4)}, ${l.y.toFixed(4)}, ${l.radius.toFixed(4)}, ${l.intensity.toFixed(4)})`
  ).join(',\n  ');
  const colors = JIANGNAN_LANTERN_LIGHTS.map(
    (l) => `vec3(${l.color[0].toFixed(3)}, ${l.color[1].toFixed(3)}, ${l.color[2].toFixed(3)})`
  ).join(',\n  ');

  return `const int LIGHT_COUNT = ${JIANGNAN_LANTERN_LIGHTS.length};
const vec4 LIGHT_POS_RAD[LIGHT_COUNT] = vec4[LIGHT_COUNT](
  ${posRad}
);
const vec3 LIGHT_COLOR[LIGHT_COUNT] = vec3[LIGHT_COUNT](
  ${colors}
);`;
};

/**
 * 烟雨江南 — Pass 1 电影级实时水乡雨雾、透视镜面涟漪与暖灯体积光合成片段着色器
 */
const JIANGNAN_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uTexFar;
uniform sampler2D uTexMain;
uniform sampler2D uTexWillow;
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
uniform vec3 uAccentDelta;

out vec4 outColor;

const float WATERLINE = ${WATERLINE_UV_Y};
const float TEX_ASPECT = 16.0 / 9.0;

${buildLanternShaderConsts()}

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

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += amp * vnoise(p);
    p = rot * p * 2.03 + vec2(13.7, 7.1);
    amp *= 0.5;
  }
  return v;
}

/**
 * 16:9 画层 Cover 裁切映射（自适应 16:9 / 9:16 / 1:1 舞台且零拉伸）
 */
vec2 computeSceneUv(vec2 screenUv, float viewAspect) {
  vec2 uv = screenUv;
  if (viewAspect > TEX_ASPECT) {
    float scaleY = TEX_ASPECT / viewAspect;
    uv.y = (uv.y - 0.5) * scaleY + 0.5;
  } else {
    float scaleX = viewAspect / TEX_ASPECT;
    // 竖屏/方屏聚焦在拱桥与茶楼交汇的黄金构图中心
    uv.x = (uv.x - 0.5) * scaleX + 0.52;
  }
  return uv;
}

/**
 * 烟雨暮色天幕：深青黛雨夜苍穹 → 温润青瓷烟雾地平线 + 流动水墨雨云 + 穿云冷月微晕
 */
vec3 evalSky(vec2 uv, float t) {
  float h = clamp((uv.y - WATERLINE) / (1.0 - WATERLINE), 0.0, 1.0);

  // 深邃克制的青黛烟雨蓝调暮色，既保留水墨通透空灵，又让暖琥珀灯火瞬间惊艳
  vec3 zenithCol = mix(uC0 * 0.92, vec3(0.038, 0.088, 0.118), 0.52);
  vec3 midCol = mix(uC1 * 0.68, vec3(0.115, 0.215, 0.252), 0.54);
  vec3 horizonCol = mix(uC1 * 1.12 + vec3(0.06), vec3(0.305, 0.435, 0.462), 0.58);

  vec3 sky = mix(horizonCol, midCol, smoothstep(0.0, 0.44, h));
  sky = mix(sky, zenithCol, smoothstep(0.34, 0.98, h));

  // 2 层慢速域扭曲江南水墨雨云
  vec2 cloudUv = vec2(uv.x * 2.5 - t * 0.018, h * 3.1 + 0.4);
  float w = fbm(cloudUv * 0.8 + vec2(t * 0.01, -t * 0.005));
  float clouds = fbm(cloudUv + vec2(w * 0.85, -w * 0.35));
  float cloudMask = smoothstep(0.36, 0.78, clouds) * smoothstep(0.04, 0.45, h) * smoothstep(1.02, 0.58, h);
  vec3 cloudLight = mix(horizonCol * 1.18, vec3(0.46, 0.60, 0.62), 0.44);
  vec3 cloudDark = zenithCol * 0.72;
  sky = mix(sky, cloudDark, smoothstep(0.45, 0.82, clouds) * 0.42 * smoothstep(0.12, 0.62, h));
  sky += cloudLight * cloudMask * 0.13;

  // 极克制的云后微月漫射青白光晕（烘托江南烟雨夜的静谧呼吸）
  vec2 moonCenter = vec2(0.33, 0.79);
  float moonDist = length((uv - moonCenter) * vec2(TEX_ASPECT, 1.0));
  float moonMist = exp(-moonDist * 3.9) * (0.16 + 0.07 * (1.0 - clouds));
  float moonCore = exp(-moonDist * 11.5) * (0.09 + 0.04 * (1.0 - clouds));
  sky += vec3(0.64, 0.79, 0.82) * (moonMist + moonCore) * (1.0 + uBass * 0.12);

  // 桥洞与古塔中轴线后方一缕空灵烟波透光，托举「桥洞满月」视觉焦点
  float archGlowDist = length((uv - vec2(0.44, WATERLINE + 0.05)) * vec2(1.15, 2.2));
  sky += vec3(0.36, 0.52, 0.55) * exp(-archGlowDist * 2.15) * 0.18;

  return sky;
}

/**
 * 合成岸上完整江南场景（天空 + 远山古塔 + 斜帘远雾 + 拱桥茶楼乌篷船 + 贴水流动薄雾）
 */
vec3 sampleAboveWaterScene(vec2 uv, float t, float panShift, out float buildingAlpha) {
  vec2 skyUv = vec2(uv.x + panShift * 0.004, uv.y);
  vec3 col = evalSky(skyUv, t);

  // 1. 远景水墨重峦、薄雾五层古塔与疏朗远岸檐影
  vec2 farUv = vec2(clamp(uv.x + panShift * 0.009, 0.001, 0.999), clamp(uv.y, 0.001, 0.999));
  vec4 farTex = texture(uTexFar, farUv);
  vec3 farMistTint = mix(uC1 * 0.94 + vec3(0.05), vec3(0.24, 0.37, 0.40), 0.55);
  vec3 farBlended = mix(farTex.rgb, farMistTint * farTex.a, 0.30);
  col = col * (1.0 - farTex.a) + farBlended;

  // 2. 远山与古桥之间飘逸的斜向雨幕轻帘（营造电影级“烟雨朦胧”大气感）
  float lowBand = smoothstep(WATERLINE + 0.28, WATERLINE - 0.01, uv.y) * smoothstep(WATERLINE - 0.04, WATERLINE + 0.04, uv.y);
  float mistFbm1 = fbm(vec2(uv.x * 3.8 - t * 0.042, uv.y * 7.2 + 1.2));
  float mistDensity1 = smoothstep(0.34, 0.80, mistFbm1) * lowBand * (0.34 + uBass * 0.08);
  col = mix(col, mix(farMistTint * 1.18, vec3(0.38, 0.52, 0.55), 0.45), mistDensity1);

  // 斜拂远山古塔的薄纱风吹雨帘
  float curtainWave = fbm(vec2((uv.x + uv.y * 0.22) * 5.2 - t * 0.09, uv.y * 1.8 + t * 0.05));
  float curtainMask = smoothstep(0.48, 0.82, curtainWave) * smoothstep(WATERLINE, WATERLINE + 0.42, uv.y) * smoothstep(0.98, 0.55, uv.y);
  col += vec3(0.22, 0.34, 0.37) * curtainMask * 0.14;

  // 3. 中近景：左岸马头墙、半月青石拱桥、油纸伞行者、双层飞檐古茶楼与乌篷小舟（预乘 Alpha 无黑边）
  vec2 mainUv = vec2(clamp(uv.x + panShift * 0.015, 0.001, 0.999), clamp(uv.y, 0.001, 0.999));
  vec4 mainTex = texture(uTexMain, mainUv);
  buildingAlpha = mainTex.a;

  // 暖窗与朱红灯笼在深蓝雨夜中保持饱满温润的琥珀橙金，绝不惨白过曝
  float warmness = max(0.0, mainTex.r - mainTex.b * 0.92);
  vec3 mainRgb = mainTex.rgb * mix(vec3(0.86, 0.93, 0.96), vec3(1.04, 0.98, 0.90), clamp(warmness * 2.2, 0.0, 1.0));
  mainRgb += vec3(0.24, 0.09, 0.01) * warmness * (0.30 + uMid * 0.34 + uBeat * 0.22);
  col = col * (1.0 - mainTex.a) + mainRgb;

  // 4. 穿桥洞而过的近水游丝薄雾
  float archMistBand = smoothstep(WATERLINE + 0.14, WATERLINE, uv.y) * smoothstep(WATERLINE - 0.02, WATERLINE + 0.025, uv.y);
  float mistFbm2 = fbm(vec2(uv.x * 5.2 + t * 0.055, uv.y * 9.0 + 4.3));
  float mistDensity2 = smoothstep(0.42, 0.86, mistFbm2) * archMistBand * 0.22;
  col = mix(col, mix(farMistTint * 1.15, vec3(0.36, 0.49, 0.52), 0.5), mistDensity2);

  return col;
}

/**
 * 计算 7 处灯笼、暖窗与船头渔灯的实时体积雨雾光晕（温润饱和琥珀朱砂色，不冲白窗棂细节）
 */
vec3 evalLanternMistGlow(vec2 uv, float t, float panShift, out float warmWeight) {
  vec3 glow = vec3(0.0);
  warmWeight = 0.0;
  vec3 paletteWarm = mix(vec3(1.0, 0.54, 0.20), max(uC2, vec3(0.35, 0.20, 0.08)), 0.26);

  for (int i = 0; i < LIGHT_COUNT; i++) {
    float fi = float(i);
    vec4 pr = LIGHT_POS_RAD[i];
    vec2 lPos = vec2(pr.x - panShift * 0.015, pr.y);
    float rad = pr.z;
    float baseInt = pr.w;

    float flicker =
      0.92 +
      0.06 * sin(t * 2.1 + fi * 2.3) +
      0.04 * sin(t * 4.7 + fi * 1.4) +
      uMid * 0.14 +
      uBeat * 0.11;

    vec2 delta = (uv - lPos) * vec2(TEX_ASPECT, 1.0);
    float dist = length(delta);

    float wideMist = exp(-dist / max(rad, 0.01) * 2.65) * 0.25;
    float tightCore = exp(-dist / max(rad * 0.22, 0.005) * 3.4) * 0.14;

    vec3 lCol = mix(LIGHT_COLOR[i], paletteWarm, 0.20);
    float energy = (wideMist + tightCore) * baseInt * flicker;
    glow += lCol * energy;
    warmWeight += wideMist * baseInt * 1.55;
  }

  return glow;
}

/**
 * 透视水面上确定性扩散的雨滴同心圆涟漪（返回法线梯度 + 涟漪亮环高光 + 落水小水花）
 */
vec4 evalPerspectiveRainRipples(vec2 planePos, float t, float scale, float speedMul, float seedOffset) {
  vec2 p = planePos * scale;
  vec2 cell = floor(p);
  vec2 fracP = fract(p);

  vec2 grad = vec2(0.0);
  float ringSpec = 0.0;
  float splashPip = 0.0;

  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 nb = vec2(float(dx), float(dy));
      vec2 cid = cell + nb;
      vec2 rnd = hash22(cid + seedOffset);

      float rate = (0.38 + rnd.x * 0.34) * speedMul;
      float cycle = floor(t * rate + rnd.y * 17.3);
      float life = fract(t * rate + rnd.y * 17.3);

      // 每次循环换一个落水点
      vec2 dropOffset = hash22(cid * 1.7 + cycle * 13.1 + seedOffset);
      vec2 center = nb + 0.18 + dropOffset * 0.64;
      vec2 diff = fracP - center;
      float dist = length(diff);

      // 扩散同心双环波纹
      float maxR = 0.24 + rnd.x * 0.26;
      float radius = life * maxR;
      float fade = (1.0 - life) * (1.0 - life) * smoothstep(0.0, 0.06, life);

      float dRing = dist - radius;
      float wave = sin(dRing * 42.0) * exp(-abs(dRing) * 16.5) * fade;
      vec2 dir = diff / max(dist, 0.0008);
      grad += dir * wave;

      // 涟漪外缘受天光/灯火照亮的极纤细高光弧
      float crest = exp(-abs(dRing) * 28.0) * fade * smoothstep(0.015, 0.08, radius);
      ringSpec += crest;

      // 雨滴刚击中水面一刹那跳起的纤小水花星点（保持精细锐利，不产生大团模糊光斑）
      if (life < 0.09) {
        float pipLife = 1.0 - life / 0.09;
        float pip = exp(-dist * 76.0) * pipLife;
        splashPip += pip;
      }
    }
  }

  return vec4(grad, ringSpec, splashPip);
}

/**
 * 单层景深斜织江南细雨丝（100% 确定性非均匀自然疏密网格，10° 柔风斜织，避免机械排线感）
 */
float evalRainStreakLayer(vec2 screenUv, float viewAspect, float t, float cols, float speed, float lenScale, float seed) {
  vec2 p = vec2(screenUv.x * viewAspect, screenUv.y);
  p.x += p.y * 0.175;

  vec2 grid = vec2(cols, cols * 0.20);
  vec2 st = p * grid;
  float colId = floor(st.x);
  float colRnd = hash12(vec2(colId, seed));

  float fall = t * speed * (0.72 + colRnd * 0.52) + colRnd * 41.0;
  st.y += fall;

  vec2 id = floor(st);
  vec2 f = fract(st);

  float cellRnd = hash12(id + seed * 19.3);
  // 提高留白阈值，让雨丝呈现自然灵动的江南细雨质感，拒绝密集扫描线感
  if (cellRnd < 0.56) return 0.0;

  float xJitter = 0.12 + hash12(id * 2.1 + seed) * 0.76;
  float dx = abs(f.x - xJitter);
  float streakWidth = 0.034 + (1.0 - lenScale) * 0.022;
  float xMask = smoothstep(streakWidth, 0.0, dx);

  float yStart = 0.08 + hash12(id * 3.7 + seed) * 0.26;
  float yLen = (0.36 + hash12(id * 5.3 + seed) * 0.46) * lenScale;
  float yRel = (f.y - yStart) / max(yLen, 0.05);
  float yMask = smoothstep(0.0, 0.10, yRel) * smoothstep(1.0, 0.18, yRel);

  return xMask * yMask * (0.35 + 0.65 * cellRnd);
}

void main() {
  vec2 screenUv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  float viewAspect = uRes.x / max(uRes.y, 1.0);
  vec2 sceneUv = computeSceneUv(screenUv, viewAspect);

  float t = uTime;
  float panShift = uPan;
  vec3 col = vec3(0.0);
  float localWarmForRain = 0.0;

  if (sceneUv.y >= WATERLINE) {
    // ==================== 岸上世界：烟雨天幕、远塔古桥与灯火茶楼 ====================
    float bAlpha = 0.0;
    col = sampleAboveWaterScene(sceneUv, t, panShift, bAlpha);

    // 7 处灯笼与暖窗的柔和雨雾体积光晕
    float warmW = 0.0;
    vec3 lanternGlow = evalLanternMistGlow(sceneUv, t, panShift, warmW);
    col += lanternGlow;
    localWarmForRain = warmW;
  } else {
    // ==================== 水下镜面：江南运河实时波纹倒影与透视雨滴涟漪 ====================
    float waterDepth = clamp((WATERLINE - sceneUv.y) / WATERLINE, 0.0, 1.0);
    // 真透视水面平面坐标（远密近疏，拉出悠长运河空间感）
    float perspZ = 1.0 / (waterDepth + 0.105);
    vec2 waterPlane = vec2((sceneUv.x - 0.5) * TEX_ASPECT * perspZ * 0.72, perspZ * 1.15);

    // 1. 运河轻柔微澜横向细波
    float gentleWave1 = sin(waterPlane.y * 8.5 - t * 1.45 + sin(waterPlane.x * 2.1 + t * 0.5) * 1.3);
    float gentleWave2 = sin(waterPlane.y * 19.0 + t * 2.2 - waterPlane.x * 3.8) * 0.45;
    float baseRipple = (gentleWave1 + gentleWave2) * (0.65 + uBass * 0.35);

    // 2. 双层透视雨滴同心圆扩散涟漪（中景与近景错落散落水波）
    vec4 ripNear = evalPerspectiveRainRipples(waterPlane, t, 1.55, 1.02, 11.7);
    vec4 ripFar = evalPerspectiveRainRipples(waterPlane, t, 2.65, 1.22, 53.9);
    vec2 rippleGrad = ripNear.xy * 0.72 + ripFar.xy * 0.48;
    float rippleRing = (ripNear.z * 0.85 + ripFar.z * 0.56) * smoothstep(0.0, 0.12, waterDepth);
    float splashPip = (ripNear.w * 0.88 + ripFar.w * 0.62) * smoothstep(0.02, 0.14, waterDepth);

    // 随水深渐强的倒影扰动（岸边紧实清澈，前景优雅荡漾）
    float distortScale = mix(0.0024, 0.016, pow(waterDepth, 0.8));
    float dx = (baseRipple * 0.38 + rippleGrad.x * 1.55) * distortScale;
    float dy = (baseRipple * 0.24 + rippleGrad.y * 1.2) * distortScale * 0.75;

    // 严格镜像 Y 坐标：让半月石拱桥倒影严丝合缝合成「桥洞满月」
    float refY = WATERLINE + (WATERLINE - sceneUv.y);
    vec2 reflUv = vec2(clamp(sceneUv.x + dx, 0.002, 0.998), clamp(refY + dy, WATERLINE + 0.001, 0.998));

    float refAlpha = 0.0;
    vec3 reflCol = sampleAboveWaterScene(reflUv, t, panShift, refAlpha);

    // 反射的暖灯雾光晕
    float refWarmW = 0.0;
    reflCol += evalLanternMistGlow(reflUv, t, panShift, refWarmW) * 0.85;

    // 深邃润泽的江南运河青黛水体底色 + 菲涅尔衰减（近景沉稳幽暗，完美托举白色字幕与金色灯影）
    vec3 deepWaterCol = mix(uC0 * 0.48, vec3(0.022, 0.062, 0.078), 0.56);
    float reflStrength = mix(0.84, 0.42, pow(waterDepth, 0.74));
    col = mix(deepWaterCol, reflCol * vec3(0.80, 0.92, 0.94), reflStrength);

    // 3. 标志性江南雨夜：灯笼与暖窗在水面拉出的破碎摇曳琥珀金红光柱
    vec3 waterShimmer = vec3(0.0);
    float localWaterWarm = 0.0;
    vec3 paletteWarm = mix(vec3(1.0, 0.55, 0.20), max(uC2, vec3(0.35, 0.20, 0.08)), 0.24);
    for (int i = 0; i < LIGHT_COUNT; i++) {
      float fi = float(i);
      vec4 pr = LIGHT_POS_RAD[i];
      float lx = pr.x - panShift * 0.015;
      float ly = pr.y;
      float heightAboveWater = max(0.02, ly - WATERLINE);

      // 水平水波撕裂偏移
      float xDelta = (sceneUv.x - lx) + dx * 1.75 + sin(waterDepth * 36.0 - t * 2.8 + fi) * 0.0042;
      float colWidth = mix(0.011, 0.042, waterDepth) * (0.72 + pr.w * 0.35);
      float streakX = exp(-(xDelta * xDelta) / max(colWidth * colWidth, 0.00008));

      // 垂直拖尾随距光源镜像位置衰减，呈现粼粼波光断点
      float expectedDepth = clamp(heightAboveWater / WATERLINE, 0.04, 0.92);
      float streakY = exp(-abs(waterDepth - expectedDepth * 0.76) * 2.2) * smoothstep(0.0, 0.05, waterDepth);
      float waveBreak = 0.52 + 0.48 * sin(waterPlane.y * 16.0 - t * 2.4 + rippleGrad.y * 8.0 + fi * 2.0);
      float rippleBoost = 1.0 + rippleRing * 1.65;

      float shimmerAmt = streakX * streakY * waveBreak * rippleBoost * pr.w * (0.42 + uMid * 0.20 + uBeat * 0.14);
      vec3 lCol = mix(LIGHT_COLOR[i], paletteWarm, 0.20);
      waterShimmer += lCol * shimmerAmt;
      localWaterWarm += streakX * smoothstep(0.84, 0.0, waterDepth) * pr.w * 0.95;
    }
    col += waterShimmer;
    localWarmForRain = localWaterWarm * 0.82;

    // 4. 透视扩散雨滴涟漪的银青/暖金微光环 + 细小水花
    vec3 ringTint = mix(vec3(0.46, 0.68, 0.72), vec3(1.0, 0.72, 0.36), clamp(localWaterWarm * 1.35, 0.0, 0.88));
    col += ringTint * rippleRing * (0.30 + uHigh * 0.18);
    col += mix(vec3(0.68, 0.84, 0.86), vec3(1.0, 0.82, 0.52), clamp(localWaterWarm, 0.0, 0.84)) * splashPip * (0.44 + uHigh * 0.24);

    // 5. 水岸线柔和接触阴影与贴水薄雾带（让桥墩、驳岸与乌篷船自然扎根于水中）
    float bankAo = exp(-waterDepth * 36.0) * 0.44;
    col *= 1.0 - bankAo;
  }

  // ==================== 跨水岸游丝轻雾（温柔衔接桥洞、船身与运河水面） ====================
  float seamMistBand = exp(-abs(sceneUv.y - WATERLINE) * 15.5);
  float seamMistNoise = fbm(vec2(sceneUv.x * 4.5 - t * 0.048, sceneUv.y * 10.0 + 2.1));
  vec3 seamMistCol = mix(uC1 * 0.98 + vec3(0.05), vec3(0.32, 0.46, 0.49), 0.54);
  col = mix(col, seamMistCol, seamMistBand * smoothstep(0.38, 0.84, seamMistNoise) * 0.24);

  // ==================== 三层景深斜织江南细雨（掠过灯笼暖光区自动被暖光照亮！） ====================
  float rainFar = evalRainStreakLayer(screenUv, viewAspect, t, 126.0, 1.25, 0.68, 1.3);
  float rainMid = evalRainStreakLayer(screenUv, viewAspect, t, 72.0, 1.95, 0.92, 7.9);
  float rainNear = evalRainStreakLayer(screenUv, viewAspect, t, 38.0, 2.75, 1.15, 19.4);

  float rainTotal = rainFar * 0.11 + rainMid * 0.20 + rainNear * 0.14;
  rainTotal *= smoothstep(-0.02, 0.12, screenUv.y);
  vec3 coolRainCol = max(vec3(0.62, 0.78, 0.82) + uAccentDelta, vec3(0.0));
  vec3 warmRainCol = vec3(1.0, 0.76, 0.42);
  float warmFactor = clamp(localWarmForRain * 1.75, 0.0, 0.94);
  vec3 rainCol = mix(coolRainCol, warmRainCol, warmFactor);
  float rainBoost = (1.0 + warmFactor * 1.95) * (0.90 + uHigh * 0.35 + uBeat * 0.14);
  col += rainCol * rainTotal * rainBoost;

  // ==================== 前景实时微风轻摆的江南垂柳框景 ====================
  float drop = clamp(1.0 - sceneUv.y, 0.0, 1.0);
  float windSway =
    (sin(t * 1.05 + sceneUv.x * 6.8 + drop * 3.4) * 0.0052 +
      sin(t * 2.05 + sceneUv.x * 13.5 + drop * 5.2) * 0.0019) *
    pow(drop, 1.35) *
    (1.0 + uBass * 0.32);
  vec2 willowUv = vec2(clamp(sceneUv.x + panShift * 0.024 + windSway, 0.001, 0.999), clamp(sceneUv.y, 0.001, 0.999));
  vec4 willowTex = texture(uTexWillow, willowUv);
  // 垂柳叶尖轻沾一丝雨雾清光，融入深青暮色
  vec3 willowLit = willowTex.rgb + vec3(0.018, 0.042, 0.046) * willowTex.a;
  col = col * (1.0 - willowTex.a) + willowLit;

  // ==================== 电影感青黛×琥珀标准 ACES 色调映射与深邃影调平衡 ====================
  col *= uBright;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);

  // 克制四角电影暗角，引导视线汇聚于半月拱桥、油纸伞、乌篷船与茶楼暖灯
  vec2 vigP = (screenUv - 0.5) * vec2(1.12, 1.06);
  float vig = smoothstep(0.94, 0.26, length(vigP));
  col *= 0.78 + 0.22 * vig;

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

interface JiangnanSceneUniforms {
  uTexFar: WebGLUniformLocation | null;
  uTexMain: WebGLUniformLocation | null;
  uTexWillow: WebGLUniformLocation | null;
  uRes: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uBass: WebGLUniformLocation | null;
  uMid: WebGLUniformLocation | null;
  uHigh: WebGLUniformLocation | null;
  uBeat: WebGLUniformLocation | null;
  uPan: WebGLUniformLocation | null;
  uBright: WebGLUniformLocation | null;
  uC0: WebGLUniformLocation | null;
  uC1: WebGLUniformLocation | null;
  uC2: WebGLUniformLocation | null;
  uAccentDelta: WebGLUniformLocation | null;
}

/**
 * 烟雨江南 — 纯 TS WebGL2 国风电影意境实时渲染器（零外部素材、严格确定性 renderAt(t)）
 *
 * 将确定性绘制的 3 层江南古镇高精度画层（远景烟塔、半月石拱桥+飞檐茶楼+乌篷船、垂柳前景）
 * 与实时 WebGL2 流动雨云、透视水镜倒影、扩散雨滴同心涟漪、灯笼体积雾晕、三层斜雨逆光染色及微风垂柳合成。
 */
export class JiangnanRainSceneRenderer implements FlagshipRenderer {
  public readonly postFragmentShader = POST_FRAGMENT_SHADER;
  public readonly sceneId: FlagshipSceneId = 'jiangnan-rain';
  private readonly defaultAccent = hexToRgb01(MUSIC_VISUAL_FLAGSHIPS['jiangnan-rain'].palette.accent, [
    126 / 255,
    196 / 255,
    190 / 255,
  ]);
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext | null;
  private sceneProgram: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private texFar: WebGLTexture | null = null;
  private texMain: WebGLTexture | null = null;
  private texWillow: WebGLTexture | null = null;
  private sceneUniforms: JiangnanSceneUniforms | null = null;
  private isDisposed = false;

  public constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = true) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer,
      powerPreference: 'high-performance',
    });

    if (this.gl) {
      try {
        this.initPipeline(this.gl);
      } catch (error) {
        this.dispose();
        throw error;
      }
    }
  }

  public get isSupported(): boolean {
    return (
      this.gl !== null &&
      this.sceneProgram !== null &&
      this.texFar !== null &&
      this.texMain !== null &&
      this.texWillow !== null &&
      !this.isDisposed
    );
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, source: string, label: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(`[PrismReel Engine] 烟雨江南着色器编译失败(${label}):`, gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  private linkProgram(gl: WebGL2RenderingContext, fragSource: string, label: string): WebGLProgram | null {
    const vert = this.compileShader(gl, gl.VERTEX_SHADER, FULLSCREEN_VERTEX_SHADER, `${label}:vert`);
    const frag = this.compileShader(gl, gl.FRAGMENT_SHADER, fragSource, `${label}:frag`);
    if (!vert || !frag) {
      if (vert) gl.deleteShader(vert);
      if (frag) gl.deleteShader(frag);
      return null;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vert);
      gl.deleteShader(frag);
      return null;
    }

    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.bindAttribLocation(program, 0, 'aPos');
    gl.linkProgram(program);
    gl.deleteShader(vert);
    gl.deleteShader(frag);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error(`[PrismReel Engine] 烟雨江南着色器链接失败(${label}):`, gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    return program;
  }

  private uploadLayerTexture(gl: WebGL2RenderingContext, source: HTMLCanvasElement): WebGLTexture | null {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    return tex;
  }

  private initPipeline(gl: WebGL2RenderingContext): void {
    const sceneProgram = this.linkProgram(gl, JIANGNAN_FRAGMENT_SHADER, 'jiangnan-rain');
    if (!sceneProgram) return;
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) {
      gl.deleteProgram(sceneProgram);
      if (vao) gl.deleteVertexArray(vao);
      if (vbo) gl.deleteBuffer(vbo);
      return;
    }

    this.sceneProgram = sceneProgram;
    this.vao = vao;
    this.vbo = vbo;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const layers = createJiangnanPaintLayers();
    this.texFar = this.uploadLayerTexture(gl, layers.farTown);
    this.texMain = this.uploadLayerTexture(gl, layers.mainScene);
    this.texWillow = this.uploadLayerTexture(gl, layers.willow);

    this.sceneUniforms = {
      uTexFar: gl.getUniformLocation(sceneProgram, 'uTexFar'),
      uTexMain: gl.getUniformLocation(sceneProgram, 'uTexMain'),
      uTexWillow: gl.getUniformLocation(sceneProgram, 'uTexWillow'),
      uRes: gl.getUniformLocation(sceneProgram, 'uRes'),
      uTime: gl.getUniformLocation(sceneProgram, 'uTime'),
      uBass: gl.getUniformLocation(sceneProgram, 'uBass'),
      uMid: gl.getUniformLocation(sceneProgram, 'uMid'),
      uHigh: gl.getUniformLocation(sceneProgram, 'uHigh'),
      uBeat: gl.getUniformLocation(sceneProgram, 'uBeat'),
      uPan: gl.getUniformLocation(sceneProgram, 'uPan'),
      uBright: gl.getUniformLocation(sceneProgram, 'uBright'),
      uC0: gl.getUniformLocation(sceneProgram, 'uC0'),
      uC1: gl.getUniformLocation(sceneProgram, 'uC1'),
      uC2: gl.getUniformLocation(sceneProgram, 'uC2'),
      uAccentDelta: gl.getUniformLocation(sceneProgram, 'uAccentDelta'),
    };
  }

  private drawPass1(
    gl: WebGL2RenderingContext,
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ): void {
    const u = this.sceneUniforms;
    if (!this.sceneProgram || !this.vao || !u || !this.texFar || !this.texMain || !this.texWillow) return;

    const c0 = hexToRgb01(state.palette.bg, [0.047, 0.11, 0.133]);
    const c1 = hexToRgb01(state.palette.c1, [0.18, 0.345, 0.376]);
    const c2 = hexToRgb01(state.palette.c2, [0.949, 0.643, 0.322]);
    const accent = hexToRgb01(state.palette.accent, this.defaultAccent);
    const scaledIntensity = Math.max(0.2, state.intensity);
    const brightness = (1.02 + scaledIntensity * 0.06) * Math.pow(2, state.exposure * 0.025);

    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);
    gl.useProgram(this.sceneProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texFar);
    gl.uniform1i(u.uTexFar, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texMain);
    gl.uniform1i(u.uTexMain, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texWillow);
    gl.uniform1i(u.uTexWillow, 2);

    gl.uniform2f(u.uRes, width, height);
    gl.uniform1f(u.uTime, timeSec * Math.max(0.1, state.speed));
    gl.uniform1f(u.uBass, audio.bass * scaledIntensity);
    gl.uniform1f(u.uMid, audio.mid * scaledIntensity);
    gl.uniform1f(u.uHigh, audio.high * scaledIntensity);
    gl.uniform1f(u.uBeat, audio.beat * scaledIntensity);
    gl.uniform1f(u.uPan, audio.pan);
    gl.uniform1f(u.uBright, brightness);
    gl.uniform3f(u.uC0, c0[0], c0[1], c0[2]);
    gl.uniform3f(u.uC1, c1[0], c1[1], c1[2]);
    gl.uniform3f(u.uC2, c2[0], c2[1], c2[2]);
    gl.uniform3f(
      u.uAccentDelta,
      accent[0] - this.defaultAccent[0],
      accent[1] - this.defaultAccent[1],
      accent[2] - this.defaultAccent[2]
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  public renderAt(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ): void {
    const gl = this.gl;
    if (!gl || !this.isSupported) return;

    const targetW = Math.max(2, Math.round(width));
    const targetH = Math.max(2, Math.round(height));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.drawPass1(gl, timeSec, audio, state, targetW, targetH);
    gl.bindVertexArray(null);
  }

  public captureFrame(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number,
    mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
    quality = 0.94
  ): string | null {
    if (!this.isSupported) return null;
    const prevW = this.canvas.width;
    const prevH = this.canvas.height;
    try {
      this.renderAt(timeSec, audio, state, width, height);
      this.gl?.finish();
      return this.canvas.toDataURL(mimeType, quality);
    } finally {
      if (prevW > 0 && prevH > 0 && (prevW !== width || prevH !== height)) {
        this.renderAt(timeSec, audio, state, prevW, prevH);
      }
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    const gl = this.gl;
    if (!gl) return;
    if (this.texFar) gl.deleteTexture(this.texFar);
    if (this.texMain) gl.deleteTexture(this.texMain);
    if (this.texWillow) gl.deleteTexture(this.texWillow);
    if (this.sceneProgram) gl.deleteProgram(this.sceneProgram);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.vbo) gl.deleteBuffer(this.vbo);
    this.texFar = null;
    this.texMain = null;
    this.texWillow = null;
    this.sceneProgram = null;
    this.vao = null;
    this.vbo = null;
    this.sceneUniforms = null;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** 场景专属的电影后期采样曲线，由统一宿主执行一次。 */
const POST_FRAGMENT_SHADER = `${POST_FX_HEADER}
vec3 extractHighlight(vec3 col) {
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float mask = smoothstep(0.54, 0.98, luma);
  return col * mask;
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  vec2 px = 1.0 / max(uRes, vec2(1.0));

  float beatClamped = clamp(uBeat, 0.0, 1.0);
  float bassClamped = clamp(uBass, 0.0, 1.0);

  // 极温润的江南镜头呼吸感（克制推拉，拒绝剧烈抖动破坏诗意）
  float zoom = 1.0 + (beatClamped * 0.012 + bassClamped * 0.008) * uCameraPunch + uTransZoom;
  vec2 sway = vec2(
    uPan * 0.012 + sin(uTime * 0.42) * 0.003,
    cos(uTime * 0.34) * 0.0025
  ) * uCameraPunch;
  vec2 camUv = clamp((uv - 0.5) / zoom + 0.5 + sway, vec2(0.001), vec2(0.999));

  vec2 centered = camUv - 0.5;
  float radial = length(centered);
  float caAmt = (0.0005 + pow(clamp(uBeat, 0.0, 1.0), 1.65) * 0.0045) * uChromatic;
  vec3 col;
  if (caAmt > 0.00012) {
    vec2 dir = centered * (radial * 1.45) * caAmt;
    float r = sampleStage(camUv + dir).r;
    float g = sampleStage(camUv).g;
    float b = sampleStage(camUv - dir).b;
    col = vec3(r, g, b);
  } else {
    col = sampleStage(camUv);
  }

  if (uBloom > 0.001) {
    vec2 r1 = px * 3.0;
    vec2 r2 = px * 8.2;
    vec3 glow = vec3(0.0);
    glow += extractHighlight(sampleStage(camUv + vec2( r1.x,  r1.y)));
    glow += extractHighlight(sampleStage(camUv + vec2(-r1.x,  r1.y)));
    glow += extractHighlight(sampleStage(camUv + vec2( r1.x, -r1.y)));
    glow += extractHighlight(sampleStage(camUv + vec2(-r1.x, -r1.y)));
    glow += extractHighlight(sampleStage(camUv + vec2( r2.x,  0.0))) * 0.72;
    glow += extractHighlight(sampleStage(camUv + vec2(-r2.x,  0.0))) * 0.72;
    glow += extractHighlight(sampleStage(camUv + vec2( 0.0,  r2.y))) * 0.72;
    glow += extractHighlight(sampleStage(camUv + vec2( 0.0, -r2.y))) * 0.72;
    glow /= 6.88;
    col += glow * uBloom * (0.48 + beatClamped * 0.22);
  }

  if (abs(uVignetteExtra) > 0.005) {
    float extraVig = smoothstep(0.96, 0.26, radial * 1.15);
    col *= clamp(mix(1.0, 0.45 + 0.55 * extraVig, uVignetteExtra), 0.25, 1.2);
  }

  if (uGrain > 0.001) {
    float filmFrame = floor(uTime * 24.0);
    vec2 seed = gl_FragCoord.xy + vec2(filmFrame * 17.13, filmFrame * 31.71);
    float noise = fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float midShadowWeight = 1.0 - smoothstep(0.62, 1.0, luma) * 0.55;
    col += vec3(noise * uGrain * 0.044 * midShadowWeight);
  }

  col += vec3(0.95, 0.94, 1.0) * uTransFlash;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
