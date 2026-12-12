import { DEFAULT_MUSIC_POST_FX, MUSIC_POST_FX_PRESETS } from '@prismreel/shared';
import type { MusicPostFxConfig, MusicPostFxPreset, MusicTransitionStyle } from '@prismreel/shared';

import type { TransitionBlendParams } from '@/types';

/**
 * 读取指定电影后期档位的默认完整参数配置
 */
export const createPostFxForPreset = (preset: MusicPostFxPreset): MusicPostFxConfig => {
  const matched = MUSIC_POST_FX_PRESETS.find((item) => item.id === preset);
  if (!matched) {
    return { ...DEFAULT_MUSIC_POST_FX };
  }
  return {
    preset: matched.id,
    ...matched.defaults,
  };
};

/**
 * 规整并兜底校验电影后期配置（旧项目未含 postFx 字段时自动启用克制的电影胶片质感）
 */
export const resolvePostFxConfig = (raw?: Partial<MusicPostFxConfig> | null): MusicPostFxConfig => {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MUSIC_POST_FX };
  }

  const preset: MusicPostFxPreset =
    raw.preset === 'clean' || raw.preset === 'live-punch' || raw.preset === 'cinema'
      ? raw.preset
      : DEFAULT_MUSIC_POST_FX.preset;
  const fallback = createPostFxForPreset(preset);

  const clamp01 = (val: unknown, fb: number): number =>
    typeof val === 'number' && Number.isFinite(val) ? Math.min(1, Math.max(0, val)) : fb;

  if (preset === 'clean') {
    return {
      preset: 'clean',
      bloom: 0,
      grain: 0,
    };
  }

  return {
    preset,
    bloom: clamp01(raw.bloom, fallback.bloom),
    grain: clamp01(raw.grain, fallback.grain),
  };
};

/**
 * 判断当前是否需要激活 Pass 2 离屏电影后期（纯净原画模式直接走单 Pass 零额外 GPU 开销）
 */
export const isPostFxActive = (config: MusicPostFxConfig): boolean => {
  if (config.preset === 'clean') {
    return false;
  }
  return config.bloom > 0.001 || config.grain > 0.001;
};

/**
 * 纯函数计算双着色器转场在归一化进度 `progress ∈ [0, 1]` 下的混合权重、闪切亮度与镜头推进量
 *
 * @param progress 归一化转场进度（0 = 原场景，1 = 目标场景）
 * @param style 转场风格
 */
export const computeTransitionBlend = (progress: number, style: MusicTransitionStyle): TransitionBlendParams => {
  const t = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 1));
  const smooth = t * t * (3 - 2 * t);
  const bell = Math.sin(t * Math.PI);

  if (style === 'beat-flash') {
    const steep = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    return {
      mixWeight: steep,
      flashIntensity: bell * bell * 0.32,
      zoomBoost: bell * 0.024,
    };
  }

  if (style === 'zoom-cut') {
    const punchMix = Math.min(1, Math.max(0, (t - 0.18) / 0.64));
    const easedMix = punchMix * punchMix * (3 - 2 * punchMix);
    return {
      mixWeight: easedMix,
      flashIntensity: bell * bell * 0.12,
      zoomBoost: bell * 0.085,
    };
  }

  return {
    mixWeight: smooth,
    flashIntensity: 0,
    zoomBoost: 0,
  };
};

/**
 * WebGL2 统一 Pass 2 电影后期与双着色器交叉溶解片段着色器（GLSL 300 es）
 *
 * 对 6 套内置着色器及所有 AI 自定义 GLSL 统一生效，100% 确定性数学无帧间累积，保证预览与导出像素一致。
 */
export const POST_FX_HEADER = `#version 300 es
precision highp float;

uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform vec2 uRes;
uniform float uTime;
uniform float uMix;
uniform float uTransFlash;
uniform float uTransZoom;
uniform float uBloom;
uniform float uGrain;
uniform float uVignetteExtra;

out vec4 outColor;

vec3 sampleStage(vec2 p) {
  vec2 clamped = clamp(p, vec2(0.001), vec2(0.999));
  vec3 colA = texture(uTexA, clamped).rgb;
  if (uMix <= 0.0005) {
    return colA;
  }
  vec3 colB = texture(uTexB, clamped).rgb;
  return mix(colA, colB, uMix);
}

`;

/**
 * 在最终合成阶段统一应用辉光与颗粒的片元着色器。
 */
export const POST_FX_FRAGMENT_SHADER = `${POST_FX_HEADER}
vec3 extractHighlight(vec3 col) {
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float mask = smoothstep(0.42, 0.96, luma);
  return col * mask;
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  vec2 px = 1.0 / max(uRes, vec2(1.0));

  // 只在显式转场期间改变取景。音频只传入场景自身。
  vec2 camUv = clamp((uv - 0.5) / (1.0 + uTransZoom) + 0.5, vec2(0.001), vec2(0.999));
  float radial = length(camUv - 0.5);
  vec3 col = sampleStage(camUv);

  // 轻量化单 Pass 双环 HDR 光学泛光（8 采样点，兼顾 60fps 与 1080p 导出速度）
  if (uBloom > 0.001) {
    vec2 r1 = px * 2.8;
    vec2 r2 = px * 7.6;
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
    col += glow * uBloom * 0.56;
  }

  // 高潮闪切转场柔光提亮
  if (uTransFlash > 0.001) {
    col += vec3(0.95, 0.94, 1.0) * uTransFlash;
  }

  // 静态暗角，衬托画幅中上部白字歌词的高对比度
  float fxPresence = clamp(uBloom * 0.6 + uGrain * 0.6, 0.0, 1.0);
  if (fxPresence > 0.001) {
    float vig = smoothstep(1.02, 0.24, radial * 1.16);
    col *= mix(1.0, 0.84 + 0.16 * vig, fxPresence);
  }

  if (abs(uVignetteExtra) > 0.005) {
    float extraVig = smoothstep(0.96, 0.28, radial * 1.15);
    col *= clamp(mix(1.0, 0.45 + 0.55 * extraVig, uVignetteExtra), 0.25, 1.2);
  }

  // 确定性 24fps 35mm 电影胶片颗粒（中暗部柔和分布，彻底洗掉数字梯度带）
  if (uGrain > 0.001) {
    float filmFrame = floor(uTime * 24.0);
    vec2 seed = gl_FragCoord.xy + vec2(filmFrame * 17.13, filmFrame * 31.71);
    float noise = fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float midShadowWeight = 1.0 - smoothstep(0.62, 1.0, luma) * 0.55;
    col += vec3(noise * uGrain * 0.052 * midShadowWeight);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
