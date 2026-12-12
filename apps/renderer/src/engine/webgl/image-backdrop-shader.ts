/**
 * 内置参数化本地图片背景 WebGL2 片段着色器（GLSL 300 es）
 *
 * 严格遵循确定性 `renderAt(t)` 契约：
 * - 按舞台分辨率 `uRes` 与图片原始尺寸 `uBgImageSize` 精确计算等比 `cover / contain` 映射；
 * - 支持构图焦点 `(focalX, focalY)`、静态缩放、暗场压暗、硬件 Mipmap 柔焦、缓慢呼吸推拉、低频鼓点推近与 8D 声场微视差；
 * - 无缝汇入既有 Pass 2 电影后期（Bloom / 35mm 颗粒 / 双着色器转场）与 GPU 单 Pass YUV420p 导出管线。
 */
export const IMAGE_BACKDROP_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uBgImageTex;
uniform vec2 uBgImageSize;
uniform vec4 uBgImageLayout;
uniform vec4 uBgImageMotion;
uniform float uBgImageParallax;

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

vec3 sampleBlurred(vec2 uv, float blurAmount) {
  vec2 clamped = clamp(uv, vec2(0.001), vec2(0.999));
  if (blurAmount <= 0.005) {
    return texture(uBgImageTex, clamped).rgb;
  }

  float lod = blurAmount * 4.2;
  float radius = (0.004 + blurAmount * 0.022);
  vec2 aspectRadius = vec2(radius, radius * (uBgImageSize.x / max(uBgImageSize.y, 1.0)));

  vec3 sum = textureLod(uBgImageTex, clamped, lod).rgb * 0.28;
  sum += textureLod(uBgImageTex, clamp(clamped + vec2( aspectRadius.x,  0.0), vec2(0.001), vec2(0.999)), lod).rgb * 0.09;
  sum += textureLod(uBgImageTex, clamp(clamped + vec2(-aspectRadius.x,  0.0), vec2(0.001), vec2(0.999)), lod).rgb * 0.09;
  sum += textureLod(uBgImageTex, clamp(clamped + vec2( 0.0,  aspectRadius.y), vec2(0.001), vec2(0.999)), lod).rgb * 0.09;
  sum += textureLod(uBgImageTex, clamp(clamped + vec2( 0.0, -aspectRadius.y), vec2(0.001), vec2(0.999)), lod).rgb * 0.09;
  sum += textureLod(uBgImageTex, clamp(clamped + vec2( aspectRadius.x,  aspectRadius.y) * 0.72, vec2(0.001), vec2(0.999)), lod).rgb * 0.09;
  sum += textureLod(uBgImageTex, clamp(clamped + vec2(-aspectRadius.x,  aspectRadius.y) * 0.72, vec2(0.001), vec2(0.999)), lod).rgb * 0.09;
  sum += textureLod(uBgImageTex, clamp(clamped + vec2( aspectRadius.x, -aspectRadius.y) * 0.72, vec2(0.001), vec2(0.999)), lod).rgb * 0.09;
  sum += textureLod(uBgImageTex, clamp(clamped + vec2(-aspectRadius.x, -aspectRadius.y) * 0.72, vec2(0.001), vec2(0.999)), lod).rgb * 0.09;
  return sum;
}

void main() {
  // 屏幕归一化坐标：左上角为 (0, 0)，右下角为 (1, 1)，与用户焦点语义与图像顶行优先方向一致。
  vec2 fragUv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  vec2 screenUv = vec2(fragUv.x, 1.0 - fragUv.y);

  float fitMode = uBgImageLayout.x;
  vec2 focal = clamp(uBgImageLayout.yz, vec2(0.0), vec2(1.0));
  float baseZoom = clamp(uBgImageLayout.w, 0.25, 3.0);

  float dim = clamp(uBgImageMotion.x, 0.0, 0.85);
  float blur = clamp(uBgImageMotion.y, 0.0, 1.0);
  float drift = clamp(uBgImageMotion.z, 0.0, 1.0);
  float beatZoom = clamp(uBgImageMotion.w, 0.0, 1.0);
  float parallax = clamp(uBgImageParallax, 0.0, 1.0);

  float stageAspect = uRes.x / max(uRes.y, 1.0);
  float imgAspect = uBgImageSize.x / max(uBgImageSize.y, 1.0);

  // 确定性呼吸推拉 + 低频强拍微推近，无帧间累加状态。
  float breathZoom = 1.0 + drift * 0.036 * (0.5 + 0.5 * sin(uTime * 0.34));
  float beatPulse = 1.0 + beatZoom * (clamp(uBeat, 0.0, 1.4) * 0.044 + clamp(uBass, 0.0, 1.4) * 0.016);
  float totalZoom = baseZoom * breathZoom * beatPulse;

  vec3 col;

  if (fitMode < 0.5 && baseZoom >= 1.0) {
    // cover 模式：等比铺满整个画幅，围绕焦点锚定且绝不露黑边。
    vec2 baseSpan = stageAspect > imgAspect
      ? vec2(1.0, imgAspect / stageAspect)
      : vec2(stageAspect / imgAspect, 1.0);

    // 若开启视差或缓慢漂移且缩放为 1.0，提供极克制的安全余量确保视差流畅而不露边。
    float motionPad = 1.0 + (parallax * 0.028 + drift * 0.018);
    vec2 vis = min(vec2(1.0), baseSpan / (totalZoom * motionPad));
    vec2 maxOffset = max(vec2(0.0), vec2(1.0) - vis);

    vec2 driftShift = vec2(
      sin(uTime * 0.24) * 0.022 * drift,
      cos(uTime * 0.19) * 0.018 * drift
    );
    vec2 panShift = vec2(clamp(uPan, -1.0, 1.0) * 0.032 * parallax, 0.0);

    vec2 targetOrigin = focal - vis * 0.5 + driftShift + panShift;
    vec2 origin = clamp(targetOrigin, vec2(0.0), maxOffset);
    vec2 texUv = origin + screenUv * vis;
    col = sampleBlurred(texUv, blur);
  } else {
    // contain 模式：完整呈现整张原图，画幅外留白处采用高柔焦氛围暗边平滑过渡。
    vec2 baseSpan = stageAspect > imgAspect
      ? vec2(stageAspect / imgAspect, 1.0)
      : vec2(1.0, imgAspect / stageAspect);
    // 完整显示时采用向外呼吸，保留原图边缘；有余量的方向才允许平移。
    float relaxedZoom = baseZoom <= 1.0 ? baseZoom / (breathZoom * beatPulse) : totalZoom;
    vec2 vis = baseSpan / relaxedZoom;
    vec2 panShift = vec2(clamp(uPan, -1.0, 1.0) * 0.018 * parallax, 0.0);
    vec2 centeredOrigin = (vec2(0.5) - vis * 0.5);
    if (baseZoom > 1.0) centeredOrigin += (focal - vec2(0.5)) * 0.25 + panShift;
    else {
      vec2 margin = max(vec2(0.0), (vis - vec2(1.0)) * 0.5);
      vec2 motion = panShift + drift * vec2(sin(uTime * 0.24), cos(uTime * 0.19)) * 0.018;
      centeredOrigin += clamp(motion, -margin, margin);
    }
    vec2 texUv = centeredOrigin + screenUv * vis;

    bool inside = texUv.x >= 0.0 && texUv.x <= 1.0 && texUv.y >= 0.0 && texUv.y <= 1.0;
    if (inside) {
      col = sampleBlurred(texUv, blur);
    } else {
      vec2 ambientUv = clamp((screenUv - vec2(0.5)) * 0.85 + vec2(0.5), vec2(0.02), vec2(0.98));
      vec3 ambient = textureLod(uBgImageTex, ambientUv, 5.2).rgb;
      col = mix(uC0, ambient * 0.42, 0.55);
    }
  }

  // 柔和暗场压暗与微弱鼓点空气光感，兼顾原图忠实度与前景白字歌词清晰可读。
  float pulseLift = 1.0 + beatZoom * clamp(uBeat, 0.0, 1.2) * 0.055;
  col *= pulseLift;
  col = mix(col, uC0 * 0.55, dim);

  float dist = length((screenUv - vec2(0.5, 0.48)) * vec2(1.08, 1.06));
  float vignette = smoothstep(1.22, 0.22, dist);
  float edgeShade = mix(1.0, 0.68 + 0.32 * vignette, 0.38 + dim * 0.42);
  float bottomScrim = 1.0 - smoothstep(0.62, 1.0, screenUv.y) * (0.12 + dim * 0.16);
  col *= edgeShade * bottomScrim;

  outColor = vec4(clamp(col * uBright, 0.0, 1.0), 1.0);
}
`;
