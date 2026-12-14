import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import lakeUrl from '@/assets/images/stages/piano-lake.webp';
import { decodeImageUrl } from '@/utils';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { buildGrandPiano } from './piano-model';
import { createPianoStudio, pianoFloor, pianoSky } from './piano-lighting';
import { configureFlagshipColorOutput } from './three-output';
import type { FlagshipConstructor, FlagshipRenderParams, FlagshipRenderer, RenderAudioFrame } from '@/types';

/**
 * 以频带能量驱动 88 键三角钢琴。倒影与琴身共享静态网格，琴键按当前帧的频谱和时间更新。
 */
class StarryPianoRenderer implements FlagshipRenderer {
  public readonly sceneId = 'starry-piano-3d';
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.1, 80);
  private readonly piano = new THREE.Group();
  private readonly env: THREE.CanvasTexture;
  private readonly reflection = new THREE.WebGLRenderTarget(1, 1);
  private readonly mirrorCamera = this.camera.clone();
  private readonly keys = new THREE.InstancedMesh(
    new RoundedBoxGeometry(1, 1, 1, 2, 0.037),
    new THREE.MeshStandardMaterial({ roughness: 0.29 }),
    88
  );
  private readonly key = new THREE.Object3D();
  private readonly keyTone = new THREE.Color();
  private readonly warm = new THREE.PointLight(0xffd19b, 25, 15);
  private readonly rim = new THREE.DirectionalLight(0xb9c8ff, 2.55);
  private readonly uniforms = {
    night: { value: new THREE.Color() },
    blue: { value: new THREE.Color() },
    gold: { value: new THREE.Color() },
    spark: { value: new THREE.Color() },
    time: { value: 0 },
    energy: { value: 0 },
    ratio: { value: 1 },
    exposure: { value: 1 },
    angle: { value: 0 },
    lake: { value: new THREE.Texture() },
    reflection: { value: this.reflection.texture },
  };
  private disposed = false;

  public constructor(
    private readonly canvas: HTMLCanvasElement,
    lake: HTMLImageElement,
    preserveDrawingBuffer = true
  ) {
    this.env = createPianoStudio(lake);
    this.uniforms.lake.value.image = lake;
    this.uniforms.lake.value.needsUpdate = true;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer });
    try {
      configureFlagshipColorOutput(this.renderer);
      this.scene.environment = this.env;
      this.scene.environmentIntensity = 1.14;
      this.scene.add(this.piano, this.warm, this.rim, new THREE.HemisphereLight(0xfffaff, 0x405585, 0.89));
      const soundboard = new THREE.PointLight(0xffa13e, 4.7, 3.9);
      soundboard.position.set(0.09, 2.88, 0.31);
      this.scene.add(soundboard);
      this.warm.position.set(-1.74, 3.27, 1.9);
      this.rim.position.set(1, 2.7, -4);
      buildGrandPiano(this.piano);

      this.keys.frustumCulled = false;
      this.piano.add(this.keys);
      this.piano.traverse((part) => {
        if (!(part instanceof Reflector)) part.layers.enable(1);
      });
      this.scene.traverse((part) => {
        if (part instanceof THREE.Light) part.layers.enable(1);
      });
      this.mirrorCamera.layers.set(1);
      this.buildAtmosphere();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  public get isSupported(): boolean {
    return !this.disposed && !this.renderer.getContext().isContextLost();
  }

  private buildAtmosphere(): void {
    const sky = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        depthWrite: false,
        depthTest: false,
        vertexShader: 'varying vec2 tex;void main(){tex=uv;gl_Position=vec4(position.xy,1.,1.);}',
        fragmentShader: pianoSky,
      })
    );
    sky.frustumCulled = false;
    sky.renderOrder = -5;
    this.scene.add(sky);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(44, 44),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: true,
        vertexShader:
          'varying vec3 world;void main(){world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}',
        fragmentShader: pianoFloor,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.renderOrder = -1;
    this.scene.add(floor);
  }

  private updateKeys(t: number, audio: RenderAudioFrame, intensity: number): void {
    const spectrum = audio.spectrum;
    const unit = 2.798 / 52;
    const beat = t * 1.82;
    const melody = [0, 4, 7, 12, 16, 12, 7, 4];
    const step = Math.floor(beat) % melody.length;
    const previewNote = 30 + melody[step]!;
    const previewPress = Math.sin(Math.min(1, (beat % 1) * 1.23) * Math.PI) * 0.74;
    let white = 0;
    for (let i = 0; i < 88; i++) {
      const pitch = (i + 9) % 12;
      const black = pitch === 1 || pitch === 3 || pitch === 6 || pitch === 8 || pitch === 10;
      const x = (white - 26 + (black ? 0 : 0.5)) * unit;
      if (!black) white++;
      const band = spectrum?.length
        ? spectrum[Math.floor((i * spectrum.length) / 88)]!
        : i < 22
          ? audio.bass
          : i < 65
            ? audio.mid
            : audio.high;
      // 每次落键围绕后端转轴旋转。无音轨的预览保留稀疏、轻缓的分解和弦。
      const attack = Math.max(0, Math.sin(t * 4.1 + i * 2.21 + Math.sin(t * 1.7 + i)));
      const press = Math.max(attack ** 5 * Math.min(1, band * intensity * 1.65), i === previewNote ? previewPress : 0);
      const depth = black ? 0.41 : 0.675;
      this.key.scale.set(unit * (black ? 0.54 : 0.865), black ? 0.069 : 0.094, depth);
      this.key.position.set(x, (black ? 1.598 : 1.517) - press * 0.023, 1.159 + depth / 2);
      this.key.rotation.x = (press * 0.046) / depth;
      this.key.updateMatrix();
      this.keys.setMatrixAt(i, this.key.matrix);
      this.keyTone.set(black ? 0x080813 : 0xc4b59a).lerp(this.uniforms.spark.value, press * 0.12);
      this.keys.setColorAt(i, this.keyTone);
    }
    this.keys.instanceMatrix.needsUpdate = true;
    if (this.keys.instanceColor) this.keys.instanceColor.needsUpdate = true;
  }

  public renderAt(
    time: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ): void {
    if (!this.isSupported) return;
    if (this.canvas.width !== width || this.canvas.height !== height || this.reflection.width === 1) {
      this.renderer.setSize(width, height, false);
      this.reflection.setSize(Math.round(width * 0.67), Math.round(height * 0.67));
    }
    const ratio = width / height,
      t = time * state.speed,
      u = this.uniforms;
    const energy = (audio.beat * 0.65 + audio.high * 0.6 + audio.mid * 0.28) * state.intensity;
    const gain = 2 ** (state.exposure * 0.024);
    u.time.value = t;
    u.ratio.value = ratio;
    u.energy.value = energy;
    u.exposure.value = gain;
    u.night.value.set(state.palette.bg).convertLinearToSRGB();
    u.blue.value.set(state.palette.c1).convertLinearToSRGB();
    u.gold.value.set(state.palette.c2).convertLinearToSRGB();
    u.spark.value.set(state.palette.accent);
    this.warm.color.set(state.palette.c2);
    this.rim.color.set(state.palette.c1);
    this.warm.intensity = 8.5 + energy * 1.1;
    this.renderer.toneMappingExposure = gain;
    this.updateKeys(t, audio, state.intensity);
    this.camera.aspect = ratio;
    // 环绕、缓降和微推共用场景时钟。以琴身为轴，保持镜头平稳，倒影继承同帧位姿。
    const orbit = t * (Math.PI / 24);
    const yaw = 0.76 + 0.119 * Math.sin(orbit);
    const distance = Math.max(9.68, 9.35 / ratio) * (1 + 0.013 * Math.cos(orbit));
    u.angle.value = yaw - 0.73;
    this.camera.position.set(
      distance * Math.sin(yaw),
      1.83 + distance * (0.162 + 0.017 * Math.cos(orbit + 0.27)),
      distance * Math.cos(yaw)
    );
    this.camera.lookAt(0, 1.55, ratio < 1 ? 0.51 : 0.18);
    const shift = THREE.MathUtils.smoothstep(ratio, 1, 1.78) * 0.126;
    this.camera.setViewOffset(width, height, -width * shift, 0, width, height);
    // 从水下镜像机位绘制琴身与 88 键，使用同一个模型和同一组逐键矩阵。
    this.mirrorCamera.projectionMatrix.copy(this.camera.projectionMatrix);
    this.mirrorCamera.position.copy(this.camera.position);
    this.mirrorCamera.position.y *= -1;
    this.mirrorCamera.quaternion.copy(this.camera.quaternion);
    this.mirrorCamera.quaternion.x *= -1;
    this.mirrorCamera.quaternion.z *= -1;
    this.renderer.setRenderTarget(this.reflection);
    this.renderer.setClearColor(0, 0);
    this.renderer.render(this.scene, this.mirrorCamera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }

  public captureFrame(
    t: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number,
    mime = 'image/jpeg',
    quality = 0.92
  ): string | null {
    if (!this.isSupported) return null;
    this.renderAt(t, audio, state, width, height);
    return this.canvas.toDataURL(mime, quality);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const assets = new Set<THREE.Material | THREE.BufferGeometry | THREE.Texture>([this.env]);
    this.scene.traverse((node) => {
      if (node instanceof Reflector) {
        node.dispose();
        assets.add(node.geometry);
        return;
      }
      if (node instanceof THREE.Mesh || node instanceof THREE.Points) {
        assets.add(node.geometry);
        assets.add(node.material);
        if (node.material.map) assets.add(node.material.map);
      }
    });
    this.reflection.dispose();
    this.uniforms.lake.value.dispose();
    this.keys.dispose();
    for (const asset of assets) asset.dispose();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/**
 * 首次绘制前完成湖景贴图解码。
 */
export const loadStarryPianoRenderer = async (): Promise<FlagshipConstructor> => {
  const lake = await decodeImageUrl(lakeUrl);
  return class extends StarryPianoRenderer {
    constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = true) {
      super(canvas, lake, preserveDrawingBuffer);
    }
  };
};
