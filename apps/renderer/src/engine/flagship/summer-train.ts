import * as THREE from 'three';
import { MUSIC_VISUAL_FLAGSHIPS } from '@prismreel/shared';
import cabinUrl from '@/assets/images/stages/train-cabin.webp';
import valleyUrl from '@/assets/images/stages/train-valley.webp';
import treeUrl from '@/assets/images/stages/train-camphor.webp';
import type { FlagshipConstructor, FlagshipRenderer, FlagshipRenderParams, RenderAudioFrame } from '@/types';
import {
  createFlock,
  createVerge,
  setTrainView,
  GROVE_LENGTH,
  trackOffset,
  createTelegraph,
  nearestCanopy,
  ROADSIDE,
  TRAIN_SPEED,
  POLE_GAP,
} from './train-landscape';
import {
  FRAME_VERTEX,
  VALLEY_FRAGMENT,
  PADDY_VERTEX,
  PADDY_FRAGMENT,
  FLOCK_VERTEX,
  FLOCK_FRAGMENT,
  VERGE_VERTEX,
  VERGE_FRAGMENT,
  CAMPHOR_VERTEX,
  CAMPHOR_FRAGMENT,
} from './train-exterior';
import {
  createCurtain,
  createDust,
  CABIN_FRAGMENT,
  CURTAIN_FRAGMENT,
  CURTAIN_VERTEX,
  DUST_FRAGMENT,
  DUST_VERTEX,
} from './train-cabin';

/**
 * 等待车厢、远景与透明树冠解码后再交给宿主，首帧和导出共用相同素材。
 */
export const loadSummerTrainRenderer = async (): Promise<FlagshipConstructor> => {
  const load = async (url: string) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  };
  const [cabin, valley, tree] = await Promise.all([load(cabinUrl), load(valleyUrl), load(treeUrl)]);
  return class extends SummerTrainRenderer {
    public constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = true) {
      super(canvas, cabin, valley, tree, preserveDrawingBuffer);
    }
  };
};

const defaults = MUSIC_VISUAL_FLAGSHIPS['summer-train'].palette;
// 保留负向色差，Three.js 的 Color.sub 会把负分量截断为零。
const negativeReference = {
  bg: new THREE.Color(defaults.bg).convertLinearToSRGB().multiplyScalar(-1),
  c1: new THREE.Color(defaults.c1).convertLinearToSRGB().multiplyScalar(-1),
  c2: new THREE.Color(defaults.c2).convertLinearToSRGB().multiplyScalar(-1),
  accent: new THREE.Color(defaults.accent).convertLinearToSRGB().multiplyScalar(-1),
};

/**
 * 车内固定机位。所有景物共用同一里程，地面和轨旁实物经过透视投影，车厢在最前方遮挡窗外。
 */
class SummerTrainRenderer implements FlagshipRenderer {
  public readonly sceneId = 'summer-train';
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.15, 290);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly poles = new THREE.Mesh(
    createTelegraph(),
    new THREE.ShaderMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      forceSinglePass: true,
      vertexShader: `varying vec3 shade;
    void main(){
      shade=color;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
      fragmentShader: `varying vec3 shade;
    uniform float gain;
    void main(){
      float n=fract(sin(dot(floor(gl_FragCoord.xy),vec2(.63,.94)))*831.32);
      gl_FragColor=vec4((shade*(.92+.11*n)+vec3(.04,.057,.059))*gain,.94);
    }`,
      uniforms: { gain: { value: 1 } },
    })
  );
  private readonly trees: THREE.Group[] = [];
  private readonly uniforms = {
    cabin: { value: new THREE.Texture() },
    valley: { value: new THREE.Texture() },
    tree: { value: new THREE.Texture() },
    seconds: { value: 0 },
    travel: { value: 0 },
    speed: { value: 1 },
    gain: { value: 1 },
    crop: { value: new THREE.Vector2() },
    canopy: { value: new THREE.Vector3() },
    shadows: { value: ROADSIDE.map(() => new THREE.Vector4()) },
    pointScale: { value: 1 },
    atmosphere: { value: 1 },
    sunTint: { value: new THREE.Color() },
    shadowTint: { value: new THREE.Color() },
    skyTint: { value: new THREE.Color() },
    leafTint: { value: new THREE.Color() },
  };
  private disposed = false;

  public constructor(
    private readonly canvas: HTMLCanvasElement,
    cabin: HTMLImageElement,
    valley: HTMLImageElement,
    tree: HTMLImageElement,
    preserveDrawingBuffer: boolean
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      preserveDrawingBuffer,
      antialias: true,
      powerPreference: 'high-performance',
    });
    try {
      const u = this.uniforms;
      for (const [key, image] of [
        ['cabin', cabin],
        ['valley', valley],
        ['tree', tree],
      ] as const) {
        const tex = u[key].value;
        tex.image = image;
        tex.flipY = false;
        tex.needsUpdate = true;
      }
      this.addLayer(new THREE.PlaneGeometry(2, 2), FRAME_VERTEX, VALLEY_FRAGMENT, -1);
      this.addLayer(createFlock(), FLOCK_VERTEX, FLOCK_FRAGMENT, 0);
      const paddy = this.addLayer(new THREE.PlaneGeometry(340, 190), PADDY_VERTEX, PADDY_FRAGMENT, 1);
      paddy.rotation.x = -Math.PI / 2;
      paddy.position.set(0, 0.9, -96);
      for (const [index, [, distance, height, width]] of ROADSIDE.entries()) {
        const group = new THREE.Group();
        const order = 2 + (120 - distance) * 0.01;
        const plant = (w: number, h: number, offset: number, bush: boolean, flip: boolean) => {
          const treeMesh = this.addLayer(
            new THREE.PlaneGeometry(w, h),
            CAMPHOR_VERTEX,
            CAMPHOR_FRAGMENT,
            order + (bush ? 0.001 : 0)
          );
          treeMesh.material.uniforms.span = { value: TRAIN_SPEED / (104 * w * 6) };
          treeMesh.material.uniforms.haze = { value: 0.035 + distance * 0.0013 };
          treeMesh.material.uniforms.bush = { value: bush ? 1 : 0 };
          treeMesh.position.set(offset, h * 0.5 + 0.7, bush ? 0.19 : 0);
          treeMesh.frustumCulled = true;
          if (flip) treeMesh.scale.x = -1;
          group.add(treeMesh);
        };
        plant(width, height, 0, false, index % 3 === 1);
        plant(width * 0.54, height * 0.18, -width * 0.14, true, false);
        plant(width * 0.42, height * 0.14, width * 0.19, true, true);
        group.position.z = -distance;
        this.trees.push(group);
        this.scene.add(group);
      }
      this.poles.material.uniforms.gain = u.gain;
      this.poles.position.z = -14.6;
      this.poles.renderOrder = 2 + (120 - 14.6) * 0.01;
      this.scene.add(this.poles);
      this.addLayer(createVerge(), VERGE_VERTEX, VERGE_FRAGMENT, 4);
      this.addLayer(new THREE.PlaneGeometry(2, 2), FRAME_VERTEX, CABIN_FRAGMENT, 5);
      for (const right of [false, true]) this.addLayer(createCurtain(right), CURTAIN_VERTEX, CURTAIN_FRAGMENT, 6);
      const dust = new THREE.Points(
        createDust(),
        new THREE.ShaderMaterial({
          uniforms: u,
          vertexShader: DUST_VERTEX,
          fragmentShader: DUST_FRAGMENT,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      dust.frustumCulled = false;
      dust.renderOrder = 7;
      this.scene.add(dust);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  public get isSupported(): boolean {
    return !this.disposed && !this.renderer.getContext().isContextLost();
  }

  private addLayer(geometry: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, order: number) {
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: { ...this.uniforms },
        vertexShader,
        fragmentShader,
        transparent: true,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        depthTest: false,
        depthWrite: false,
      })
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    this.scene.add(mesh);
    return mesh;
  }

  /**
   * 由绝对播放时间计算位置，音乐不干预机位、车速和室内光照。
   */
  public renderAt(
    timeSec: number,
    _audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ): void {
    if (!this.isSupported) return;
    const w = Math.max(2, Math.round(width)),
      h = Math.max(2, Math.round(height));
    const u = this.uniforms;
    const firstFrame = u.crop.value.x === 0;
    if (this.canvas.width !== w || this.canvas.height !== h || firstFrame) {
      this.renderer.setSize(w, h, false);
      setTrainView(this.camera, u.crop.value, w / h);
      u.pointScale.value = h / 580;
    }
    const t = timeSec * state.speed;
    const distance = t * TRAIN_SPEED;
    u.seconds.value = t;
    u.travel.value = distance;
    u.speed.value = state.speed;
    u.atmosphere.value = Math.min(1.5, state.intensity);
    u.gain.value = 2 ** (state.exposure * 0.024) * (state.postFxEnabled ? 0.964 : 1);
    u.skyTint.value.set(state.palette.c1).convertLinearToSRGB().add(negativeReference.c1);
    u.leafTint.value.set(state.palette.c2).convertLinearToSRGB().add(negativeReference.c2);
    u.sunTint.value.set(state.palette.accent).convertLinearToSRGB().add(negativeReference.accent);
    u.shadowTint.value.set(state.palette.bg).convertLinearToSRGB().add(negativeReference.bg);
    nearestCanopy(distance, u.canopy.value);
    this.poles.position.x = trackOffset(distance, POLE_GAP, 14);
    this.trees.forEach((tree, i) => {
      const [start, z, height, width] = ROADSIDE[i]!;
      tree.position.x = trackOffset(distance, GROVE_LENGTH, start);
      u.shadows.value[i]!.set(tree.position.x + height * 0.39, z - height * 0.22, width * 0.63, height * 0.48);
    });
    // 首次预热多重采样缓冲，避免首帧与回跳时的亚像素舍入差异。
    if (firstFrame) this.renderer.render(this.scene, this.camera);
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
    const { width: w, height: h } = this.canvas;
    try {
      this.renderAt(timeSec, audio, state, width, height);
      return this.canvas.toDataURL(mime, quality);
    } finally {
      if (w && h && (w !== width || h !== height)) this.renderAt(timeSec, audio, state, w, h);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        obj.material.dispose();
      }
    });
    this.scene.clear();
    this.trees.length = 0;
    this.uniforms.cabin.value.dispose();
    this.uniforms.valley.value.dispose();
    this.uniforms.tree.value.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
