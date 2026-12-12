import { tintFlagshipColor } from './flagship-color';
import { configureFlagshipColorOutput } from './three-output';
import { POST_FX_HEADER } from '../webgl/post-fx';
import { MUSIC_VISUAL_FLAGSHIPS } from '@prismreel/shared';

import * as THREE from 'three';

import { hexToRgb01 } from '../webgl/color';
import type { FlagshipSceneId, FlagshipRenderer, RenderAudioFrame, FlagshipRenderParams } from './types';
import { createGalleryFloorMaps, createOpticalStarburstTexture } from './prism-wave-textures';

/**
 * 光学晶体棱镜色散着色器（每个切割晶面按三通道 RGB 折射率差真实折射出内部虹彩火彩与高透菲涅尔光泽）
 */
const CRYSTAL_PRISM_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocalPos;
void main() {
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const CRYSTAL_PRISM_FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uBeat;
uniform vec3 uAccent;
uniform vec3 uTint;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocalPos;

vec3 spectrumColor(float t) {
  vec3 a = vec3(0.52, 0.52, 0.56);
  vec3 b = vec3(0.48, 0.46, 0.46);
  vec3 c = vec3(1.0, 1.0, 1.0);
  vec3 d = vec3(0.02, 0.24, 0.52);
  return clamp(a + b * cos(6.28318 * (c * t + d)), 0.0, 1.0);
}

// 解析模拟展厅顶灯与折射光场环境反射
vec3 sampleCrystalEnv(vec3 dir, float shift) {
  float topStrip = smoothstep(0.52, 0.95, dir.y) * 1.45;
  float leftBeam = pow(max(0.0, dot(dir, normalize(vec3(-0.92, 0.1, 0.35)))), 7.0) * 1.75;
  float rightSplit = pow(max(0.0, dot(dir, normalize(vec3(0.84, 0.38, 0.32)))), 5.0) * 1.15;
  float rightLow = pow(max(0.0, dot(dir, normalize(vec3(0.84, -0.42, 0.32)))), 5.0) * 1.1;
  float wave = 0.5 + 0.5 * sin(dir.x * 5.2 + dir.y * 6.8 + dir.z * 4.0 + shift * 6.0 + uTime * 0.4);
  vec3 rainbow = spectrumColor(fract(dir.y * 0.72 + dir.x * 0.35 + shift * 0.16 + 0.18));
  vec3 base = vec3(0.11, 0.14, 0.19) + vec3(topStrip) + vec3(0.95, 0.98, 1.0) * leftBeam;
  base += rainbow * (rightSplit + rightLow + wave * 0.42) * (0.95 + uBass * 0.35);
  return base;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (dot(N, V) < 0.0) N = -N;

  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 2.35);

  // RGB 三通道物理色散折射采样（模拟高折射率光学火石玻璃棱镜内部火彩）
  vec3 refrR = refract(-V, N, 1.0 / 1.48);
  vec3 refrG = refract(-V, N, 1.0 / 1.54);
  vec3 refrB = refract(-V, N, 1.0 / 1.62);

  vec3 refl = reflect(-V, N);
  vec3 envRefl = sampleCrystalEnv(refl, 0.0);

  vec3 refrCol = vec3(
    sampleCrystalEnv(refrR, 0.08).r,
    sampleCrystalEnv(refrG, 0.0).g,
    sampleCrystalEnv(refrB, -0.09).b
  );

  // 内部横穿棱镜核心的克制分光亮带（保留清晰切面与内部火彩，绝不死白过曝）
  float coreY = exp(-abs(vWorldPos.y - 0.04) * 7.5) * exp(-abs(vWorldPos.x + 0.1) * 1.4);
  float splitBand = exp(-abs(vWorldPos.y - (vWorldPos.x + 0.06) * 0.48) * 6.5) +
                    exp(-abs(vWorldPos.y + (vWorldPos.x + 0.06) * 0.50) * 6.5);
  float internalRainbowPhase = clamp((vWorldPos.y * 1.65 + vWorldPos.x * 0.85) * 0.5 + 0.5, 0.0, 1.0);
  vec3 internalPrismFire = spectrumColor(internalRainbowPhase + 0.12) * splitBand * (0.68 + uBass * 0.36 + uBeat * 0.22);

  // 锐利光学切割晶面高光（顶棚展厅灯 + 左侧光束折射闪点）
  vec3 L1 = normalize(vec3(-0.62, 0.72, 0.68));
  vec3 L2 = normalize(vec3(0.58, 0.78, 0.52));
  vec3 L3 = normalize(vec3(0.15, -0.65, 0.75));
  float spec1 = pow(max(0.0, dot(N, normalize(L1 + V))), 96.0);
  float spec2 = pow(max(0.0, dot(N, normalize(L2 + V))), 64.0);
  float spec3 = pow(max(0.0, dot(N, normalize(L3 + V))), 48.0);

  // 每个平切晶面按法线朝向形成精致明暗反差，凸显立体切割玻璃质感
  float facetShade = 0.58 + 0.42 * clamp(dot(N, normalize(vec3(-0.35, 0.82, 0.45))), 0.0, 1.0);
  vec3 glassCol = mix(refrCol * 0.84, envRefl * 0.96, 0.25 + fresnel * 0.66) * facetShade;
  glassCol += vec3(0.95, 0.98, 1.0) * coreY * 0.24 * (0.85 + uBeat * 0.25);
  glassCol += internalPrismFire * (0.58 + (1.0 - ndotv) * 0.48);
  glassCol += vec3(1.0) * (spec1 * 1.05 + spec2 * 0.52 + spec3 * 0.32);
  glassCol += mix(uTint, uAccent, 0.5) * fresnel * (0.24 + uMid * 0.14);

  float alpha = clamp(0.32 + fresnel * 0.58 + (spec1 + spec2) * 0.35 + splitBand * 0.18, 0.3, 0.94);
  gl_FragColor = vec4(glassCol, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * 同心声浪玻璃环着色器（通透硼硅玻璃双棱菲涅尔高光 + 彩虹光束穿环实时光学染色！）
 */
const GLASS_RING_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const GLASS_RING_FRAG = /* glsl */ `
precision highp float;

uniform float uBass;
uniform float uBeat;
uniform vec3 uTint;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;

vec3 rainbowGradient(float s) {
  // 真实光学可见光谱顺序：紫 -> 靛蓝 -> 青 -> 翠绿 -> 金黄 -> 橙 -> 绯红
  vec3 c0 = vec3(0.46, 0.30, 1.00);
  vec3 c1 = vec3(0.18, 0.56, 1.00);
  vec3 c2 = vec3(0.16, 0.92, 0.84);
  vec3 c3 = vec3(0.36, 0.92, 0.48);
  vec3 c4 = vec3(1.00, 0.84, 0.26);
  vec3 c5 = vec3(1.00, 0.44, 0.18);
  vec3 c6 = vec3(0.96, 0.22, 0.36);

  float x = clamp(s, 0.0, 1.0) * 6.0;
  if (x < 1.0) return mix(c0, c1, x);
  if (x < 2.0) return mix(c1, c2, x - 1.0);
  if (x < 3.0) return mix(c2, c3, x - 2.0);
  if (x < 4.0) return mix(c3, c4, x - 3.0);
  if (x < 5.0) return mix(c4, c5, x - 4.0);
  return mix(c5, c6, x - 5.0);
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (dot(N, V) < 0.0) N = -N;

  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float rim = pow(1.0 - ndotv, 1.85);
  float sharpEdge = pow(1.0 - ndotv, 4.2);

  // 顶光与前侧高光勾勒通透玻璃圆角棱边
  vec3 L1 = normalize(vec3(-0.35, 0.85, 0.65));
  vec3 L2 = normalize(vec3(0.45, -0.4, 0.78));
  float spec = pow(max(0.0, dot(N, normalize(L1 + V))), 36.0) * 1.15 +
               pow(max(0.0, dot(N, normalize(L2 + V))), 24.0) * 0.45;

  // 计算该玻璃环像素是否被右侧双彩虹光扇穿过，若穿过则玻璃棱边自动被光谱点亮！
  vec3 beamGlow = vec3(0.0);
  if (vWorldPos.x > 0.05) {
    float dx = vWorldPos.x - 0.05;
    float fanHalf = mix(0.28, 1.18, clamp(dx / 3.6, 0.0, 1.0));
    float yUpper = 0.03 + dx * 0.50;
    float yLower = 0.03 - dx * 0.54;
    float dUp = (vWorldPos.y - yUpper) / fanHalf;
    float dLo = (vWorldPos.y - yLower) / fanHalf;
    float hitUp = exp(-dUp * dUp * 2.2) * smoothstep(2.1, 0.25, abs(vWorldPos.z));
    float hitLo = exp(-dLo * dLo * 2.2) * smoothstep(2.1, 0.25, abs(vWorldPos.z));
    beamGlow += rainbowGradient(0.5 - dUp * 0.52) * hitUp * 0.95;
    beamGlow += rainbowGradient(0.5 + dLo * 0.52) * hitLo * 0.95;
  } else {
    // 左侧入口环被入射白光束轻微照亮内缘
    float leftHit = exp(-length(vWorldPos.yz - vec2(0.03, 0.0)) * 2.1);
    beamGlow += vec3(0.88, 0.95, 1.0) * leftHit * 0.52;
  }

  vec3 baseGlass = mix(vec3(0.38, 0.45, 0.54), vec3(0.9, 0.95, 1.0), rim);
  vec3 col = baseGlass * (0.16 + rim * 0.72) + vec3(1.0) * (sharpEdge * 0.68 + spec * 0.85);
  col += beamGlow * (0.65 + rim * 0.85) * (0.88 + uBass * 0.35 + uBeat * 0.18);
  col += uTint * rim * 0.12;

  float alpha = clamp(0.06 + rim * 0.48 + sharpEdge * 0.36 + spec * 0.34 + length(beamGlow) * 0.26, 0.05, 0.92);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * 左侧纯白相干入射激光束着色器
 */
const WHITE_BEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const WHITE_BEAM_FRAG = /* glsl */ `
precision highp float;
uniform float uBass;
uniform float uBeat;
uniform vec3 uTint;
varying vec2 vUv;
void main() {
  float x = vUv.x; // 0 = 画面最左缘, 1 = 击中左棱镜核心
  float dy = abs(vUv.y - 0.5) * 2.0;

  // 精致聚拢的相干白光束核心（越靠近棱镜入射点越纤细锋利）
  float coreWidth = mix(0.068, 0.028, x);
  float core = exp(-pow(dy / coreWidth, 2.0));

  // 外围柔和宽散暗房微雾晕染
  float haloWidth = mix(0.54, 0.18, x);
  float halo = exp(-pow(dy / haloWidth, 1.75)) * 0.16;

  // 入射端点柔滑收束至左棱镜前晶面，绝不糊满晶体内部
  float endFade = smoothstep(1.0, 0.91, x) * smoothstep(0.0, 0.04, x);
  float pulse = 0.92 + uBass * 0.18 + uBeat * 0.14;

  vec3 col = mix(uTint, vec3(1.0), 0.82) * halo + vec3(1.0, 0.995, 1.0) * core * 1.15;
  float alpha = (core * 0.88 + halo) * endFade * pulse;
  gl_FragColor = vec4(col * alpha, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * 右侧双翼物理彩虹色散体积光扇着色器
 */
const RAINBOW_FAN_VERT = /* glsl */ `
varying vec2 vUv;
varying float vWorldY;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldY = wp.y;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const RAINBOW_FAN_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uBeat;
uniform float uFlipSpectrum;
varying vec2 vUv;
varying float vWorldY;

vec3 spectrumBands(float s) {
  vec3 c0 = vec3(0.45, 0.24, 0.98); // 紫罗兰
  vec3 c1 = vec3(0.14, 0.50, 1.00); // 钴蓝
  vec3 c2 = vec3(0.12, 0.90, 0.86); // 棱镜青
  vec3 c3 = vec3(0.34, 0.88, 0.44); // 翠绿
  vec3 c4 = vec3(1.00, 0.82, 0.22); // 暖金
  vec3 c5 = vec3(1.00, 0.42, 0.14); // 琥珀橙
  vec3 c6 = vec3(0.95, 0.18, 0.34); // 绯红

  float x = clamp(s, 0.0, 1.0) * 6.0;
  if (x < 1.0) return mix(c0, c1, x);
  if (x < 2.0) return mix(c1, c2, x - 1.0);
  if (x < 3.0) return mix(c2, c3, x - 2.0);
  if (x < 4.0) return mix(c3, c4, x - 3.0);
  if (x < 5.0) return mix(c4, c5, x - 4.0);
  return mix(c5, c6, x - 5.0);
}

void main() {
  float u = vUv.x; // 0 = 棱镜分光原点, 1 = 远端墙面/地面
  float v = (vUv.y - 0.5) * 2.0; // [-1, 1]

  // 光扇随距离对称张开（使用 abs(normV) 杜绝 GLSL 负底数 pow 截断），并在平面内与地面前柔和羽化
  float halfSpread = mix(0.06, 0.52, pow(max(0.0, u), 0.82));
  float normV = v / max(0.02, halfSpread);
  float quadGuard = smoothstep(0.98, 0.66, abs(v));
  float floorFade = smoothstep(-2.44, -1.92, vWorldY);
  float crossEnvelope = exp(-pow(abs(normV) * 1.15, 2.2)) * quadGuard;

  float specPos = clamp(normV * 0.48 + 0.5, 0.0, 1.0);
  if (uFlipSpectrum > 0.5) {
    specPos = 1.0 - specPos;
  }

  vec3 rainbow = spectrumBands(specPos);
  // 近棱镜焦点偏明亮混白，拉远后完整 7 色光谱丝滑铺展
  vec3 col = mix(vec3(1.0), rainbow, smoothstep(0.0, 0.16, u));

  // 随音乐中频流淌的极轻柔波纹光丝
  float shimmer = 0.93 + 0.07 * sin(u * 14.0 - uTime * 2.4 + specPos * 5.0) * (0.4 + uMid * 0.8);
  float distFade = smoothstep(0.0, 0.045, u) * mix(1.0, 0.34, pow(max(0.0, u), 0.68)) * smoothstep(1.0, 0.86, u);
  float energy = 0.66 + uBass * 0.24 + uBeat * 0.15;

  float intensity = crossEnvelope * distFade * floorFade * shimmer * energy;
  gl_FragColor = vec4(col * intensity, intensity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * 美术馆抛光暗岩地面实时焦散 + 彩虹倒影溅射着色器
 */
const FLOOR_CAUSTICS_VERT = /* glsl */ `
varying vec2 vWorldXZ;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldXZ = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FLOOR_CAUSTICS_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uBeat;
uniform vec3 uAccent;
varying vec2 vWorldXZ;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// 晶面焦散尖锐光丝场（类似真实光学玻璃投射在微水泥地面的明亮焦散丝）
float causticField(vec2 p, float t) {
  vec2 q = vec2(
    sin(p.x * 2.1 + t * 0.45) + cos(p.y * 1.9 - t * 0.35),
    cos(p.x * 1.8 - t * 0.38) - sin(p.y * 2.3 + t * 0.42)
  );
  float v1 = abs(sin(p.x * 2.8 + q.y * 1.35 + t * 0.3) + cos(p.y * 2.6 + q.x * 1.25));
  float v2 = abs(sin(p.x * 4.4 - q.x * 1.1 - t * 0.25) + cos(p.y * 4.1 + q.y * 1.4));
  float net = pow(max(0.0, 1.0 - v1 * 0.62), 4.2) + pow(max(0.0, 1.0 - v2 * 0.68), 5.0) * 0.65;
  return net;
}

vec3 floorSpectrum(float s) {
  vec3 c0 = vec3(0.46, 0.26, 0.98);
  vec3 c1 = vec3(0.14, 0.56, 1.00);
  vec3 c2 = vec3(0.14, 0.90, 0.84);
  vec3 c3 = vec3(0.42, 0.90, 0.42);
  vec3 c4 = vec3(1.00, 0.80, 0.24);
  vec3 c5 = vec3(1.00, 0.38, 0.16);
  vec3 c6 = vec3(0.95, 0.20, 0.38);
  float x = clamp(s, 0.0, 1.0) * 6.0;
  if (x < 1.0) return mix(c0, c1, x);
  if (x < 2.0) return mix(c1, c2, x - 1.0);
  if (x < 3.0) return mix(c2, c3, x - 2.0);
  if (x < 4.0) return mix(c3, c4, x - 3.0);
  if (x < 5.0) return mix(c4, c5, x - 4.0);
  return mix(c5, c6, x - 5.0);
}

void main() {
  vec2 p = vWorldXZ;
  float concreteTex = 0.68 + 0.45 * noise(p * 2.4) + 0.18 * noise(p * 9.0);

  // 1. 棱镜正下方及左下方：带轻微色散拆分的纯净晶体焦散光丝
  vec2 prismPos = (p - vec2(-0.85, 0.55)) * vec2(0.58, 0.88);
  float prismMask = exp(-dot(prismPos, prismPos) * 0.72);
  float cR = causticField(p * 1.15 + vec2(0.06, 0.02), uTime);
  float cG = causticField(p * 1.15, uTime);
  float cB = causticField(p * 1.15 - vec2(0.06, 0.02), uTime);
  vec3 prismCaustic = vec3(cR, cG, cB) * prismMask * (0.48 + uBass * 0.25 + uBeat * 0.18);

  // 2. 玻璃声浪环正下方：精致同心涟漪倒影纹
  vec2 ringPos = (p - vec2(1.05, 0.35)) * vec2(0.75, 1.25);
  float ringDist = length(ringPos);
  float ripple = pow(0.5 + 0.5 * sin(ringDist * 14.0 - uTime * 1.4), 5.0);
  float ringMask = exp(-ringDist * ringDist * 0.85) * smoothstep(0.15, 0.55, ringDist);
  vec3 ringGlow = mix(vec3(0.78, 0.88, 1.0), uAccent, 0.3) * ripple * ringMask * (0.28 + uMid * 0.18);

  // 3. 右下彩虹光扇落于抛光地面的绚丽光谱溅射倒影（精确对应封面右下地面彩虹反射！）
  vec2 splashOrigin = p - vec2(3.85, 0.45);
  // 沿地面斜向铺展的光谱条带
  float along = splashOrigin.x * 0.78 - splashOrigin.y * 0.42;
  float across = splashOrigin.x * 0.42 + splashOrigin.y * 0.78;
  float splashEnv = exp(-pow(along / 2.9, 2.0)) * exp(-pow(across / 1.35, 2.0));
  float specCoord = clamp(across * 0.34 + 0.52, 0.0, 1.0);
  vec3 rainbowSplash = floorSpectrum(specCoord) * splashEnv * (0.58 + uBass * 0.24 + uBeat * 0.15);

  // 4. 棱镜正下方柔和白色镜面倒影核心
  vec2 mirrorPos = (p - vec2(0.05, 1.35)) * vec2(0.72, 0.82);
  float mirrorMask = exp(-dot(mirrorPos, mirrorPos) * 1.35);
  float mirrorStreak = 0.5 + 0.5 * noise(vec2(p.x * 5.2, p.y * 1.4));
  vec3 mirrorGlow = vec3(0.78, 0.86, 0.98) * mirrorMask * mirrorStreak * 0.22;

  vec3 total = (prismCaustic + ringGlow + rainbowSplash + mirrorGlow) * concreteTex;
  float alpha = clamp(length(total) * 0.9, 0.0, 0.92);
  gl_FragColor = vec4(total, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface WaveRingSpec {
  x: number;
  baseRadius: number;
  radialThickness: number;
  axialThickness: number;
  waveLobes: number;
  waveAmp: number;
  secondaryAmp: number;
  phaseOffset: number;
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  normals: Float32Array;
}

const RING_RADIAL_SEGMENTS = 128;
const RING_PROFILE_SEGMENTS = 8;

/**
 * 构建支持 60fps 零 GC 原地波形更新的光学斜边玻璃环几何体
 */
const createWaveRingGeometry = (): {
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  normals: Float32Array;
} => {
  const segU = RING_RADIAL_SEGMENTS;
  const segV = RING_PROFILE_SEGMENTS;
  const vertCount = (segU + 1) * (segV + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  for (let u = 0; u < segU; u += 1) {
    for (let v = 0; v < segV; v += 1) {
      const a = u * (segV + 1) + v;
      const b = (u + 1) * (segV + 1) + v;
      const c = (u + 1) * (segV + 1) + (v + 1);
      const d = u * (segV + 1) + (v + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return { geometry, positions, normals };
};

/**
 * 原地更新单个玻璃声浪环的谐波顶点与平滑法线（零对象分配，保障 60fps 丝滑）
 */
const updateWaveRingVertices = (
  ring: WaveRingSpec,
  timeSec: number,
  bass: number,
  mid: number,
  high: number,
  beat: number,
  intensity: number
): void => {
  const segU = RING_RADIAL_SEGMENTS;
  const segV = RING_PROFILE_SEGMENTS;
  const pos = ring.positions;
  const norm = ring.normals;

  const ampScale = 0.72 + (bass * 0.42 + mid * 0.28 + beat * 0.22) * intensity;
  const highRipple = high * 0.025 * intensity * (ring.waveAmp > 0.08 ? 1 : 0.25);
  const tPhase = timeSec * 0.58 + ring.phaseOffset;
  const breathRadius = ring.baseRadius * (1 + (bass * 0.032 + beat * 0.018) * intensity);

  for (let u = 0; u <= segU; u += 1) {
    const theta = (u / segU) * Math.PI * 2;
    const wave1 = Math.sin(theta * ring.waveLobes + tPhase) * ring.waveAmp * ampScale;
    const wave2 = Math.cos(theta * 3.0 - tPhase * 0.72 + ring.phaseOffset * 1.4) * ring.secondaryAmp * ampScale;
    const wave3 = Math.sin(theta * 10.0 + timeSec * 1.6 + ring.phaseOffset) * highRipple;
    const rCenter = breathRadius + wave1 + wave2 + wave3;

    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    for (let v = 0; v <= segV; v += 1) {
      const phi = (v / segV) * Math.PI * 2;
      // 略扁圆角矩形截面（模拟真实水刀精切光学玻璃环厚边棱角）
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      const squircleR = Math.sign(cp) * Math.pow(Math.abs(cp), 0.65);
      const squircleX = Math.sign(sp) * Math.pow(Math.abs(sp), 0.65);

      const dr = squircleR * ring.radialThickness;
      const dx = squircleX * ring.axialThickness;
      const r = rCenter + dr;

      const idx = (u * (segV + 1) + v) * 3;
      pos[idx] = ring.x + dx;
      pos[idx + 1] = sinT * r;
      pos[idx + 2] = cosT * r;

      // 解析法线（高效准确，免去每帧全图重新 computeVertexNormals）
      const nx = sp;
      const ny = sinT * cp;
      const nz = cosT * cp;
      const invLen = 1 / Math.max(1e-5, Math.hypot(nx, ny, nz));
      norm[idx] = nx * invLen;
      norm[idx + 1] = ny * invLen;
      norm[idx + 2] = nz * invLen;
    }
  }

  (ring.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  (ring.geometry.getAttribute('normal') as THREE.BufferAttribute).needsUpdate = true;
};

/**
 * 【内置场景 3】3D 棱镜声浪雕塑（`prism-wave`，纯 TS Three.js，确定性 `renderAt(t)`）
 *
 * 复刻封面级极简暗黑美术馆光学装置艺术：
 * - 中央双交错切割光学晶体棱镜（三棱镜 + 八面体晶体），逐晶面 RGB 物理色散火彩 + 精抛晶棱亮线；
 * - 11 层共轴嵌套光学玻璃声浪同心环（3 枚左入口环 + 5 枚巨幅谐波流动声浪环 + 3 枚右收束环），
 *   零 GC 实时响应频谱律动，且被彩虹光扇穿过处玻璃棱边自动被对应波长光谱点亮；
 * - 左侧纯白相干激光束 + 棱镜核心光学衍射星芒 + 右侧上下双翼物理 CIE 彩虹体积光扇；
 * - 美术馆抛光暗岩地面 + 实时流动晶体焦散光丝与右下彩虹溅射倒影。
 */
export class PrismWaveSceneRenderer implements FlagshipRenderer {
  public readonly postFragmentShader = POST_FRAGMENT_SHADER;
  public readonly sceneId: FlagshipSceneId = 'prism-wave-3d';
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer | null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 60);

  private readonly sculptureRoot = new THREE.Group();
  private leftPrismGroup: THREE.Group | null = null;
  private rightPrismGroup: THREE.Group | null = null;
  private starEntrySprite: THREE.Sprite | null = null;
  private starSplitSprite: THREE.Sprite | null = null;

  private backdropKey = '';
  private wallKey = '';
  private readonly originalBackdrop = new THREE.Color(0x090b0f);
  private readonly originalWall = new THREE.Color(0x1f232c);
  private readonly defaultBackdrop = new THREE.Color(MUSIC_VISUAL_FLAGSHIPS['prism-wave-3d'].palette.bg);
  private readonly defaultWall = new THREE.Color(MUSIC_VISUAL_FLAGSHIPS['prism-wave-3d'].palette.c1);
  private wallMaterial: THREE.MeshStandardMaterial | null = null;
  private prismMaterial: THREE.ShaderMaterial | null = null;
  private ringMaterial: THREE.ShaderMaterial | null = null;
  private whiteBeamMaterial: THREE.ShaderMaterial | null = null;
  private upperFanMaterial: THREE.ShaderMaterial | null = null;
  private lowerFanMaterial: THREE.ShaderMaterial | null = null;
  private floorCausticMaterial: THREE.ShaderMaterial | null = null;
  private keyPointLight: THREE.PointLight | null = null;

  private readonly waveRings: WaveRingSpec[] = [];
  private readonly disposableTextures: THREE.Texture[] = [];
  private readonly disposableGeometries: THREE.BufferGeometry[] = [];
  private readonly disposableMaterials: THREE.Material[] = [];

  private isDisposed = false;

  public constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = true) {
    this.canvas = canvas;
    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer,
      });
    } catch (error) {
      console.error('[PrismReel Engine] Three.js 棱镜声浪渲染器初始化失败:', error);
    }

    this.renderer = renderer;
    if (renderer) {
      try {
        this.initScene(renderer);
      } catch (error) {
        this.dispose();
        throw error;
      }
    }
  }

  public get isSupported(): boolean {
    return this.renderer !== null && !this.isDisposed;
  }

  private trackGeometry<T extends THREE.BufferGeometry>(geom: T): T {
    this.disposableGeometries.push(geom);
    return geom;
  }

  private trackMaterial<T extends THREE.Material>(mat: T): T {
    this.disposableMaterials.push(mat);
    return mat;
  }

  private trackTexture<T extends THREE.Texture>(tex: T): T {
    this.disposableTextures.push(tex);
    return tex;
  }

  private initScene(renderer: THREE.WebGLRenderer): void {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    this.scene.background = this.originalBackdrop.clone();
    this.scene.fog = new THREE.FogExp2(0x090b0f, 0.024);

    this.buildGalleryArchitecture();
    this.buildOpticalSculpture();
    this.buildBeamsAndCaustics();
  }

  private buildGalleryArchitecture(): void {
    const floorMaps = createGalleryFloorMaps();
    this.trackTexture(floorMaps.map);
    this.trackTexture(floorMaps.roughnessMap);
    this.trackTexture(floorMaps.bumpMap);

    // 抛光暗黑玄武岩微水泥展厅地面
    const floorMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: floorMaps.map,
        roughnessMap: floorMaps.roughnessMap,
        bumpMap: floorMaps.bumpMap,
        bumpScale: 0.012,
        color: new THREE.Color(0x3a404c),
        roughness: 0.42,
        metalness: 0.26,
      })
    );
    const floorMesh = new THREE.Mesh(this.trackGeometry(new THREE.PlaneGeometry(32, 22)), floorMat);
    floorMesh.rotation.x = -Math.PI * 0.5;
    floorMesh.position.set(0, -2.42, 0.5);
    this.scene.add(floorMesh);

    // 极简暗黑美术馆双折角哑光墙面（在雕塑后方形成深邃展厅建筑转角与柔和光瀑）
    const wallMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: this.originalWall.clone(),
        roughness: 0.9,
        metalness: 0.04,
      })
    );

    this.wallMaterial = wallMat;
    const leftWall = new THREE.Mesh(this.trackGeometry(new THREE.PlaneGeometry(20, 14)), wallMat);
    leftWall.position.set(-6.4, 3.4, -5.2);
    leftWall.rotation.y = 0.28;
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(this.trackGeometry(new THREE.PlaneGeometry(20, 14)), wallMat);
    rightWall.position.set(6.4, 3.4, -5.2);
    rightWall.rotation.y = -0.28;
    this.scene.add(rightWall);

    // 美术馆展厅柔和顶置氛围照明（勾勒建筑转角与抛光地面质感，不喧宾夺主）
    const hemi = new THREE.HemisphereLight(0xd4e2f4, 0x10131a, 0.46);
    this.scene.add(hemi);

    const galleryWash = new THREE.SpotLight(0xd8e4f5, 42, 26, Math.PI * 0.48, 0.92, 1.25);
    galleryWash.position.set(0.0, 5.8, 2.2);
    galleryWash.target.position.set(0.0, -1.2, -2.5);
    this.scene.add(galleryWash);
    this.scene.add(galleryWash.target);

    const centerLight = new THREE.PointLight(0xdcecff, 18, 16, 1.5);
    centerLight.position.set(0.0, 0.4, 1.8);
    this.scene.add(centerLight);
    this.keyPointLight = centerLight;
  }

  private buildOpticalSculpture(): void {
    // 优雅 3/4 展厅透视偏角，让 11 层共轴玻璃环舒展呈现优雅椭圆纵深！
    this.sculptureRoot.position.set(0.08, 0.04, 0);
    this.sculptureRoot.rotation.y = -0.44;
    this.scene.add(this.sculptureRoot);

    /* ==================== 1. 中央双交错切割光学晶体棱镜 ==================== */
    this.prismMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        vertexShader: CRYSTAL_PRISM_VERT,
        fragmentShader: CRYSTAL_PRISM_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uBass: { value: 0.36 },
          uMid: { value: 0.28 },
          uBeat: { value: 0.2 },
          uAccent: { value: new THREE.Color(0x5b9bff) },
          uTint: { value: new THREE.Color(0x68d8d6) },
        },
      })
    );

    const edgeMat = this.trackMaterial(
      new THREE.LineBasicMaterial({
        color: new THREE.Color(0xe6f2ff),
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
      })
    );

    const toFlatFaceted = (raw: THREE.BufferGeometry): THREE.BufferGeometry => {
      if (raw.index) {
        const nonIndexed = raw.toNonIndexed();
        raw.dispose();
        nonIndexed.computeVertexNormals();
        return this.trackGeometry(nonIndexed);
      }
      raw.computeVertexNormals();
      return this.trackGeometry(raw);
    };

    // 1a. 左侧主三棱晶体（锐利等边三棱柱 + 切割斜面，迎接入射纯白激光）
    this.leftPrismGroup = new THREE.Group();
    this.leftPrismGroup.position.set(-0.34, 0.05, 0.06);
    this.sculptureRoot.add(this.leftPrismGroup);

    const triGeom = toFlatFaceted(new THREE.CylinderGeometry(0.88, 0.88, 1.24, 3, 1));

    const triMesh = new THREE.Mesh(triGeom, this.prismMaterial);
    // 经典直立光学三棱镜迎光切角，正三角晶面面向前左方迎接白光束
    triMesh.rotation.set(Math.PI * 0.5, 0.26, 0.12);
    this.leftPrismGroup.add(triMesh);

    const triEdges = new THREE.LineSegments(this.trackGeometry(new THREE.EdgesGeometry(triGeom, 12)), edgeMat);
    triEdges.rotation.copy(triMesh.rotation);
    this.leftPrismGroup.add(triEdges);

    // 1b. 右侧交错钻石八面体棱镜（精准咬合左棱镜并向右侧分光双翼聚焦）
    this.rightPrismGroup = new THREE.Group();
    this.rightPrismGroup.position.set(0.36, -0.02, -0.04);
    this.sculptureRoot.add(this.rightPrismGroup);

    const octRaw = new THREE.OctahedronGeometry(0.92, 0);
    octRaw.scale(1.06, 0.96, 0.92);
    const octGeom = toFlatFaceted(octRaw);

    const octMesh = new THREE.Mesh(octGeom, this.prismMaterial);
    octMesh.rotation.set(0.28, -0.36, 0.14);
    this.rightPrismGroup.add(octMesh);

    const octEdges = new THREE.LineSegments(this.trackGeometry(new THREE.EdgesGeometry(octGeom, 12)), edgeMat);
    octEdges.rotation.copy(octMesh.rotation);
    this.rightPrismGroup.add(octEdges);

    /* ==================== 2. 11 层共轴嵌套光学玻璃声浪同心环 ==================== */
    this.ringMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        vertexShader: GLASS_RING_VERT,
        fragmentShader: GLASS_RING_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uBass: { value: 0.36 },
          uBeat: { value: 0.2 },
          uTint: { value: new THREE.Color(0x68d8d6) },
        },
      })
    );

    const ringDefs: readonly Omit<WaveRingSpec, 'geometry' | 'positions' | 'normals'>[] = [
      // 左侧入口 3 枚纤细水晶圆环（引导白光束穿入主棱镜）
      {
        x: -2.18,
        baseRadius: 0.44,
        radialThickness: 0.024,
        axialThickness: 0.015,
        waveLobes: 4,
        waveAmp: 0.006,
        secondaryAmp: 0.003,
        phaseOffset: 0.2,
      },
      {
        x: -1.72,
        baseRadius: 0.76,
        radialThickness: 0.028,
        axialThickness: 0.017,
        waveLobes: 4,
        waveAmp: 0.01,
        secondaryAmp: 0.005,
        phaseOffset: 0.6,
      },
      {
        x: -1.2,
        baseRadius: 1.14,
        radialThickness: 0.032,
        axialThickness: 0.019,
        waveLobes: 5,
        waveAmp: 0.018,
        secondaryAmp: 0.008,
        phaseOffset: 1.0,
      },

      // 中央 5 枚纤薄优雅波浪声场玻璃环（严格保留上下展厅留白，绝不裁切屏幕边缘）
      {
        x: 0.46,
        baseRadius: 1.24,
        radialThickness: 0.028,
        axialThickness: 0.016,
        waveLobes: 6,
        waveAmp: 0.095,
        secondaryAmp: 0.042,
        phaseOffset: 0.0,
      },
      {
        x: 0.68,
        baseRadius: 1.4,
        radialThickness: 0.029,
        axialThickness: 0.016,
        waveLobes: 6,
        waveAmp: 0.125,
        secondaryAmp: 0.055,
        phaseOffset: 0.24,
      },
      {
        x: 0.9,
        baseRadius: 1.56,
        radialThickness: 0.03,
        axialThickness: 0.017,
        waveLobes: 6,
        waveAmp: 0.15,
        secondaryAmp: 0.065,
        phaseOffset: 0.48,
      },
      {
        x: 1.12,
        baseRadius: 1.72,
        radialThickness: 0.03,
        axialThickness: 0.017,
        waveLobes: 6,
        waveAmp: 0.175,
        secondaryAmp: 0.075,
        phaseOffset: 0.72,
      },
      {
        x: 1.34,
        baseRadius: 1.86,
        radialThickness: 0.028,
        axialThickness: 0.016,
        waveLobes: 6,
        waveAmp: 0.195,
        secondaryAmp: 0.082,
        phaseOffset: 0.96,
      },

      // 右侧收束 3 枚递减玻璃环（勾勒声波能量包络尾迹）
      {
        x: 1.74,
        baseRadius: 1.04,
        radialThickness: 0.027,
        axialThickness: 0.015,
        waveLobes: 6,
        waveAmp: 0.042,
        secondaryAmp: 0.018,
        phaseOffset: 1.25,
      },
      {
        x: 2.04,
        baseRadius: 0.76,
        radialThickness: 0.024,
        axialThickness: 0.014,
        waveLobes: 5,
        waveAmp: 0.02,
        secondaryAmp: 0.01,
        phaseOffset: 1.55,
      },
      {
        x: 2.3,
        baseRadius: 0.48,
        radialThickness: 0.021,
        axialThickness: 0.013,
        waveLobes: 4,
        waveAmp: 0.01,
        secondaryAmp: 0.005,
        phaseOffset: 1.85,
      },
    ];

    for (const def of ringDefs) {
      const { geometry, positions, normals } = createWaveRingGeometry();
      this.trackGeometry(geometry);
      const spec: WaveRingSpec = { ...def, geometry, positions, normals };
      this.waveRings.push(spec);
      const mesh = new THREE.Mesh(geometry, this.ringMaterial);
      mesh.renderOrder = 2;
      this.sculptureRoot.add(mesh);
    }
  }

  private buildBeamsAndCaustics(): void {
    /* ==================== 1. 左侧纯白相干入射激光束 ==================== */
    this.whiteBeamMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        vertexShader: WHITE_BEAM_VERT,
        fragmentShader: WHITE_BEAM_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uBass: { value: 0.36 },
          uBeat: { value: 0.2 },
          uTint: { value: new THREE.Color(0x68d8d6) },
        },
      })
    );
    const beamGeom = this.trackGeometry(new THREE.PlaneGeometry(9.2, 1.6));
    const beamMesh = new THREE.Mesh(beamGeom, this.whiteBeamMaterial);
    beamMesh.position.set(-5.15, 0.06, 0.02);
    beamMesh.renderOrder = 3;
    this.scene.add(beamMesh);

    /* ==================== 2. 棱镜入射与分光双精致针点光学星芒（克制不遮晶面） ==================== */
    const starTex = this.trackTexture(createOpticalStarburstTexture());
    const starMat1 = this.trackMaterial(
      new THREE.SpriteMaterial({
        map: starTex,
        color: new THREE.Color(0xffffff),
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.starEntrySprite = new THREE.Sprite(starMat1);
    this.starEntrySprite.position.set(-0.52, 0.06, 0.42);
    this.starEntrySprite.scale.set(0.68, 0.54, 1);
    this.starEntrySprite.renderOrder = 5;
    this.scene.add(this.starEntrySprite);

    const starMat2 = this.trackMaterial(
      new THREE.SpriteMaterial({
        map: starTex,
        color: new THREE.Color(0xf4faff),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.starSplitSprite = new THREE.Sprite(starMat2);
    this.starSplitSprite.position.set(0.08, 0.05, 0.46);
    this.starSplitSprite.scale.set(0.82, 0.64, 1);
    this.starSplitSprite.renderOrder = 5;
    this.scene.add(this.starSplitSprite);

    /* ==================== 3. 右侧上下双翼物理 CIE 彩虹体积光扇（宽幅画布彻底消除硬边） ==================== */
    const fanGeom = this.trackGeometry(new THREE.PlaneGeometry(13.6, 8.4));
    // 将左边缘移至原点，方便直接从棱镜分光中心旋转张开
    fanGeom.translate(6.8, 0, 0);

    this.upperFanMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        vertexShader: RAINBOW_FAN_VERT,
        fragmentShader: RAINBOW_FAN_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uBass: { value: 0.36 },
          uMid: { value: 0.28 },
          uBeat: { value: 0.2 },
          uFlipSpectrum: { value: 0 },
        },
      })
    );
    const upperFan = new THREE.Mesh(fanGeom, this.upperFanMaterial);
    upperFan.position.set(0.08, 0.06, -0.06);
    upperFan.rotation.z = 0.47; // +27° 向上右墙面投射
    upperFan.renderOrder = 1;
    this.scene.add(upperFan);

    this.lowerFanMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        vertexShader: RAINBOW_FAN_VERT,
        fragmentShader: RAINBOW_FAN_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uBass: { value: 0.36 },
          uMid: { value: 0.28 },
          uBeat: { value: 0.2 },
          uFlipSpectrum: { value: 1 },
        },
      })
    );
    const lowerFan = new THREE.Mesh(fanGeom, this.lowerFanMaterial);
    lowerFan.position.set(0.08, 0.06, -0.04);
    lowerFan.rotation.z = -0.5; // -28.6° 斜射打中抛光地面
    lowerFan.renderOrder = 1;
    this.scene.add(lowerFan);

    /* ==================== 4. 抛光暗岩地面焦散光丝 + 右下彩虹溅射倒影 ==================== */
    this.floorCausticMaterial = this.trackMaterial(
      new THREE.ShaderMaterial({
        vertexShader: FLOOR_CAUSTICS_VERT,
        fragmentShader: FLOOR_CAUSTICS_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uBass: { value: 0.36 },
          uMid: { value: 0.28 },
          uBeat: { value: 0.2 },
          uAccent: { value: new THREE.Color(0x5b9bff) },
        },
      })
    );
    const causticPlane = new THREE.Mesh(this.trackGeometry(new THREE.PlaneGeometry(20, 11)), this.floorCausticMaterial);
    causticPlane.rotation.x = -Math.PI * 0.5;
    causticPlane.position.set(0.8, -2.41, 0.8);
    causticPlane.renderOrder = 1;
    this.scene.add(causticPlane);
  }

  private updateDeterministicMotion(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    aspect: number
  ): void {
    const scaledIntensity = Math.max(0.2, state.intensity);
    const speed = Math.max(0.1, state.speed);
    const t = timeSec * speed;

    // 1. 双交错晶体棱镜沉稳缓慢悬浮与反向微旋（克制优雅，展现切割晶面流光）
    if (this.leftPrismGroup) {
      this.leftPrismGroup.rotation.x = Math.sin(t * 0.24) * 0.16;
      this.leftPrismGroup.rotation.y = Math.cos(t * 0.19) * 0.22;
      this.leftPrismGroup.position.y = 0.05 + Math.sin(t * 0.55) * 0.035;
    }
    if (this.rightPrismGroup) {
      this.rightPrismGroup.rotation.x = -Math.cos(t * 0.21) * 0.18;
      this.rightPrismGroup.rotation.y = -Math.sin(t * 0.17) * 0.24;
      this.rightPrismGroup.position.y = -0.02 + Math.cos(t * 0.52) * 0.035;
    }

    // 2. 11 层声浪玻璃同心环原地更新波形顶点（60fps 零 GC）
    for (const ring of this.waveRings) {
      updateWaveRingVertices(ring, t, audio.bass, audio.mid, audio.high, audio.beat, scaledIntensity);
    }

    // 背景与展墙相对定稿色板调色，默认值还原摄影棚原有的颜色。
    if (this.backdropKey !== state.palette.bg && this.scene.background instanceof THREE.Color && this.scene.fog) {
      this.backdropKey = state.palette.bg;
      tintFlagshipColor(this.scene.background.set(state.palette.bg), this.originalBackdrop, this.defaultBackdrop);
      this.scene.fog.color.copy(this.scene.background);
    }
    if (this.wallKey !== state.palette.c1 && this.wallMaterial) {
      this.wallKey = state.palette.c1;
      tintFlagshipColor(this.wallMaterial.color.set(state.palette.c1), this.originalWall, this.defaultWall);
    }

    // 3. 色板与所有光学着色器 Uniforms 联动
    const [c2r, c2g, c2b] = hexToRgb01(state.palette.c2, [0.41, 0.85, 0.84]);
    const [ar, ag, ab] = hexToRgb01(state.palette.accent, [0.36, 0.61, 1.0]);

    if (this.prismMaterial) {
      const u = this.prismMaterial.uniforms;
      u.uTime!.value = t;
      u.uBass!.value = audio.bass * scaledIntensity;
      u.uMid!.value = audio.mid * scaledIntensity;
      u.uBeat!.value = audio.beat * scaledIntensity;
      (u.uTint!.value as THREE.Color).setRGB(c2r, c2g, c2b);
      (u.uAccent!.value as THREE.Color).setRGB(ar, ag, ab);
    }

    if (this.ringMaterial) {
      const u = this.ringMaterial.uniforms;
      u.uBass!.value = audio.bass * scaledIntensity;
      u.uBeat!.value = audio.beat * scaledIntensity;
      (u.uTint!.value as THREE.Color).setRGB(c2r, c2g, c2b);
    }

    if (this.whiteBeamMaterial) {
      const u = this.whiteBeamMaterial.uniforms;
      u.uBass!.value = audio.bass * scaledIntensity;
      u.uBeat!.value = audio.beat * scaledIntensity;
      (u.uTint!.value as THREE.Color).setRGB(c2r, c2g, c2b);
    }

    for (const fanMat of [this.upperFanMaterial, this.lowerFanMaterial]) {
      if (!fanMat) continue;
      const u = fanMat.uniforms;
      u.uTime!.value = t;
      u.uBass!.value = audio.bass * scaledIntensity;
      u.uMid!.value = audio.mid * scaledIntensity;
      u.uBeat!.value = audio.beat * scaledIntensity;
    }

    if (this.floorCausticMaterial) {
      const u = this.floorCausticMaterial.uniforms;
      u.uTime!.value = t;
      u.uBass!.value = audio.bass * scaledIntensity;
      u.uMid!.value = audio.mid * scaledIntensity;
      u.uBeat!.value = audio.beat * scaledIntensity;
      (u.uAccent!.value as THREE.Color).setRGB(ar, ag, ab);
    }

    // 光学焦点星芒随强拍克制微绽（精致针点不遮晶面）
    const starBoost = 1 + (audio.beat * 0.24 + audio.bass * 0.12) * scaledIntensity;
    if (this.starEntrySprite) {
      this.starEntrySprite.scale.set(0.68 * starBoost, 0.54 * starBoost, 1);
    }
    if (this.starSplitSprite) {
      this.starSplitSprite.scale.set(0.82 * starBoost, 0.64 * starBoost, 1);
    }
    if (this.keyPointLight) {
      this.keyPointLight.intensity = 17 + (audio.bass * 6 + audio.beat * 4) * scaledIntensity;
    }

    // 4. 美术馆从容全景雕塑机位（上下充足呼吸留白 + 竖屏/方屏自适应 + 8D 空间平滑视差）
    const safeAspect = Math.max(0.45, aspect);
    const portraitScale = safeAspect < 1.35 ? 1 + (1.35 - safeAspect) * 0.88 : 1;
    const punch = state.postFx.enabled ? state.postFx.cameraPunch : 0;
    const beatPush = 1 - (audio.beat * 0.02 + audio.bass * 0.009) * punch * scaledIntensity;
    const distScale = portraitScale * beatPush;

    const swayX = audio.pan * 0.72 + Math.sin(t * 0.32) * 0.12 * (0.4 + punch);
    const swayY = Math.cos(t * 0.26) * 0.07 * (0.4 + punch);

    this.camera.aspect = safeAspect;
    this.camera.position.set(swayX * distScale, (0.32 + swayY) * distScale, 9.45 * distScale);
    this.camera.lookAt(0.1, -0.32, 0.0);
    this.camera.updateProjectionMatrix();
  }

  public renderAt(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ): void {
    const renderer = this.renderer;
    if (!renderer || this.isDisposed) return;

    const targetW = Math.max(2, Math.round(width));
    const targetH = Math.max(2, Math.round(height));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      renderer.setSize(targetW, targetH, false);
    }

    configureFlagshipColorOutput(renderer);
    renderer.toneMappingExposure = 1.15 * Math.pow(2, state.exposure * 0.025);
    this.updateDeterministicMotion(timeSec, audio, state, targetW / targetH);

    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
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
    if (!this.isSupported || !this.renderer) return null;
    const prevW = this.canvas.width;
    const prevH = this.canvas.height;
    try {
      this.renderAt(timeSec, audio, state, width, height);
      this.renderer.getContext().finish();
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

    for (const tex of this.disposableTextures) {
      tex.dispose();
    }
    this.disposableTextures.length = 0;

    for (const geom of this.disposableGeometries) {
      geom.dispose();
    }
    this.disposableGeometries.length = 0;

    for (const mat of this.disposableMaterials) {
      mat.dispose();
    }
    this.disposableMaterials.length = 0;

    this.waveRings.length = 0;
    this.scene.traverse((object) => {
      if (object instanceof THREE.Light && 'shadow' in object) {
        const light = object as THREE.DirectionalLight | THREE.SpotLight | THREE.PointLight;
        light.shadow.dispose();
      }
    });
    this.scene.clear();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
  }
}

/** 场景专属的电影后期采样曲线，由统一宿主执行一次。 */
const POST_FRAGMENT_SHADER = `${POST_FX_HEADER}
vec3 extractHighlight(vec3 col) {
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float mask = smoothstep(0.45, 0.98, luma);
  return col * mask;
}

void main() {
  vec2 uv = (gl_FragCoord.xy / max(uRes, vec2(1.0)) - 0.5) / (1.0 + uTransZoom) + 0.5;
  vec2 px = 1.0 / max(uRes, vec2(1.0));
  vec2 centered = uv - 0.5;
  float radial = length(centered);
  float beatClamped = clamp(uBeat, 0.0, 1.2);
  float bassClamped = clamp(uBass, 0.0, 1.2);

  float caAmt = (0.0006 + pow(clamp(uBeat, 0.0, 1.0), 1.55) * 0.0065) * uChromatic;
  vec3 col;
  if (caAmt > 0.00012) {
    vec2 dir = centered * (radial * 1.5) * caAmt;
    float r = sampleStage(uv + dir).r;
    float g = sampleStage(uv).g;
    float b = sampleStage(uv - dir).b;
    col = vec3(r, g, b);
  } else {
    col = sampleStage(uv);
  }

  if (uBloom > 0.001) {
    vec2 r1 = px * 3.0;
    vec2 r2 = px * 8.4;
    vec3 glow = vec3(0.0);
    glow += extractHighlight(sampleStage(uv + vec2( r1.x,  r1.y)));
    glow += extractHighlight(sampleStage(uv + vec2(-r1.x,  r1.y)));
    glow += extractHighlight(sampleStage(uv + vec2( r1.x, -r1.y)));
    glow += extractHighlight(sampleStage(uv + vec2(-r1.x, -r1.y)));
    glow += extractHighlight(sampleStage(uv + vec2( r2.x,  0.0))) * 0.72;
    glow += extractHighlight(sampleStage(uv + vec2(-r2.x,  0.0))) * 0.72;
    glow += extractHighlight(sampleStage(uv + vec2( 0.0,  r2.y))) * 0.72;
    glow += extractHighlight(sampleStage(uv + vec2( 0.0, -r2.y))) * 0.72;
    glow /= 6.88;
    col += glow * uBloom * (0.5 + beatClamped * 0.24);
  }

  float fxPresence = clamp(uBloom * 0.5 + uGrain * 0.5 + uCameraPunch * 0.4, 0.0, 1.0);
  if (fxPresence > 0.001) {
    float vig = smoothstep(1.08, 0.28, radial * (1.1 - bassClamped * 0.04));
    col *= mix(1.0, 0.85 + 0.15 * vig, fxPresence);
  }
  if (abs(uVignetteExtra) > 0.005) {
    float extraVig = smoothstep(0.98, 0.26, radial * 1.15);
    col *= clamp(mix(1.0, 0.44 + 0.56 * extraVig, uVignetteExtra), 0.25, 1.2);
  }

  if (uGrain > 0.001) {
    float filmFrame = floor(uTime * 24.0);
    vec2 seed = gl_FragCoord.xy + vec2(filmFrame * 17.13, filmFrame * 31.71);
    float noise = fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float midShadowWeight = 1.0 - smoothstep(0.6, 1.0, luma) * 0.55;
    col += vec3(noise * uGrain * 0.04 * midShadowWeight);
  }

  col += vec3(0.95, 0.94, 1.0) * uTransFlash;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
