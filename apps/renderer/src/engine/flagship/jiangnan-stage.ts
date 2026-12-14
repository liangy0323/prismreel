import * as THREE from 'three';
import gardenUrl from '@/assets/images/stages/jiangnan-garden.webp';
import { decodeImageUrl } from '@/utils';
import { POST_FX_HEADER } from '../webgl/post-fx';
import { createGarden, createRain, setGardenView, EYE_HEIGHT, EAVES, GARDEN_LENS } from './jiangnan-garden';
import {
  GARDEN_VERTEX,
  GARDEN_FRAGMENT,
  WATER_VERTEX,
  WATER_FRAGMENT,
  RAIN_VERTEX,
  RAIN_FRAGMENT,
} from './jiangnan-water';
import type { FlagshipConstructor, FlagshipRenderer, FlagshipRenderParams, RenderAudioFrame } from '@/types';

/**
 * 把底景解码纳入宿主的预热过程。图片损坏时直接拒绝本次预热，由宿主释放槽位并允许重试。
 */
export const loadJiangnanRenderer = async (): Promise<FlagshipConstructor> => {
  const garden = await decodeImageUrl(gardenUrl);
  return class extends JiangnanRainSceneRenderer {
    public constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = true) {
      super(canvas, garden, preserveDrawingBuffer);
    }
  };
};

/**
 * 由固定种子生成可重复采样的风场，远处的细小扰动使用纹理多级渐远过滤。
 */
const createWind = (): THREE.DataTexture => {
  const cells = new Uint8Array(256 * 256);
  let seed = 4139;
  for (let i = 0; i < cells.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    cells[i] = seed >>> 24;
  }
  const texture = new THREE.DataTexture(cells, 256, 256, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
};

/**
 * 从水下对称机位渲染园林，再将镜像颜色和深度交给池面着色器。
 * 场景只提交园林、水面和雨丝，电影后期仍由宿主统一执行。
 */
class JiangnanRainSceneRenderer implements FlagshipRenderer {
  public readonly sceneId = 'jiangnan-rain';
  public readonly postFragmentShader = POST_FRAGMENT_SHADER;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.15, 150);
  private readonly mirror = this.camera.clone();
  private readonly reflection = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) });
  private readonly uniforms = {
    lens: { value: GARDEN_LENS },
    eaves: { value: EAVES },
    garden: { value: new THREE.Texture() },
    field: { value: createWind() },
    reflection: { value: this.reflection.texture },
    mirrorDepth: { value: this.reflection.depthTexture },
    mirrorMatrix: { value: new THREE.Matrix4() },
    mirrorScale: { value: new THREE.Vector2() },
    clipRange: { value: new THREE.Vector2(this.camera.near, this.camera.far) },
    clockTime: { value: 0 },
    gain: { value: 1 },
    swell: { value: 0 },
    treble: { value: 0 },
    warmth: { value: 0 },
    night: { value: new THREE.Color() },
    teal: { value: new THREE.Color() },
    gold: { value: new THREE.Color() },
    pearl: { value: new THREE.Color() },
  };
  private disposed = false;

  public constructor(
    private readonly canvas: HTMLCanvasElement,
    garden: HTMLImageElement,
    preserveDrawingBuffer: boolean
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer,
      powerPreference: 'high-performance',
    });
    try {
      this.uniforms.garden.value.image = garden;
      this.uniforms.garden.value.needsUpdate = true;
      const land = this.addSurface(createGarden(), GARDEN_VERTEX, GARDEN_FRAGMENT);
      land.layers.enable(1);
      this.mirror.layers.set(1);
      this.camera.position.set(0, EYE_HEIGHT, 0);
      this.mirror.position.set(0, -EYE_HEIGHT, 0);
      this.mirror.updateMatrixWorld();
      const pond = this.addSurface(new THREE.PlaneGeometry(160, 110), WATER_VERTEX, WATER_FRAGMENT);
      pond.rotation.x = -Math.PI / 2;
      pond.position.z = -55;
      const rain = this.addSurface(createRain(), RAIN_VERTEX, RAIN_FRAGMENT);
      rain.frustumCulled = false;
      rain.material.transparent = true;
      rain.material.depthWrite = false;
      rain.material.blending = THREE.AdditiveBlending;
      rain.material.forceSinglePass = true;
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  public get isSupported(): boolean {
    return !this.disposed && !this.renderer.getContext().isContextLost();
  }

  private addSurface(geometry: THREE.BufferGeometry, vertexShader: string, fragmentShader: string) {
    const material = new THREE.ShaderMaterial({
      defines: { EAVE_COUNT: EAVES.length },
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    this.scene.add(mesh);
    return mesh;
  }

  /**
   * 水面与雨雾按当前时间取样，两个机位始终固定。仅在画幅改变时更新投影和镜面缓冲区。
   */
  public renderAt(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ): void {
    if (!this.isSupported) return;
    const w = Math.max(2, Math.round(width)),
      h = Math.max(2, Math.round(height));
    const u = this.uniforms;
    if (this.canvas.width !== w || this.canvas.height !== h || this.reflection.width === 1) {
      this.renderer.setSize(w, h, false);
      this.reflection.setSize(Math.ceil(w * 0.82), Math.ceil(h * 0.56));
      setGardenView(this.camera, this.mirror, w / h);
      u.mirrorMatrix.value.multiplyMatrices(this.mirror.projectionMatrix, this.mirror.matrixWorldInverse);
      const lens = this.mirror.projectionMatrix.elements;
      u.mirrorScale.value.set(lens[0] * 0.5, lens[5] * 0.5);
    }
    const t = timeSec * Math.max(0.1, state.speed);
    u.clockTime.value = t;
    u.swell.value = Math.min(1, audio.bass * state.intensity);
    u.treble.value = Math.min(1, audio.high * state.intensity);
    u.warmth.value = Math.min(1, audio.mid * state.intensity);
    u.gain.value = 2 ** (state.exposure * 0.025);
    u.night.value.set(state.palette.bg).convertLinearToSRGB();
    u.teal.value.set(state.palette.c1).convertLinearToSRGB();
    u.gold.value.set(state.palette.c2).convertLinearToSRGB();
    u.pearl.value.set(state.palette.accent).convertLinearToSRGB();
    this.renderer.setRenderTarget(this.reflection);
    this.renderer.render(this.scene, this.mirror);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }

  public captureFrame(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number,
    mime = 'image/jpeg',
    quality = 0.94
  ): string | null {
    if (!this.isSupported) return null;
    const oldWidth = this.canvas.width,
      oldHeight = this.canvas.height;
    try {
      this.renderAt(timeSec, audio, state, width, height);
      return this.canvas.toDataURL(mime, quality);
    } finally {
      if (oldWidth && oldHeight && (width !== oldWidth || height !== oldHeight))
        this.renderAt(timeSec, audio, state, oldWidth, oldHeight);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
    this.scene.clear();
    this.uniforms.garden.value.dispose();
    this.uniforms.field.value.dispose();
    this.reflection.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/**
 * 场景专属的电影后期采样曲线，由统一宿主执行一次。
 */
const POST_FRAGMENT_SHADER = `${POST_FX_HEADER}
vec3 extractHighlight(vec3 col) {
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float mask = smoothstep(0.54, 0.98, luma);
  return col * mask;
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  vec2 px = 1.0 / max(uRes, vec2(1.0));

  float radial = length(uv - 0.5);
  vec3 col = sampleStage(uv);

  if (uBloom > 0.001) {
    vec2 r1 = px * 3.0;
    vec2 r2 = px * 8.2;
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
    col += glow * uBloom * 0.48;
  }

  if (abs(uVignetteExtra) > 0.005) {
    float extraVig = 1.0 - smoothstep(0.26, 0.96, radial * 1.15);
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
