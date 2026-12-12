import * as THREE from 'three';
import { buildGrandPiano } from './piano-model';
import { createPianoStudio, pianoFloor, pianoSky } from './piano-lighting';
import { configureFlagshipColorOutput } from './three-output';
import type { FlagshipRenderParams, FlagshipRenderer, RenderAudioFrame } from '@/types';

/**
 * 以频带能量驱动 88 键三角钢琴。倒影与琴身共享静态网格，琴键按当前帧的频谱和时间更新。
 */
export class StarryPianoRenderer implements FlagshipRenderer {
  public readonly sceneId = 'starry-piano-3d';
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.1, 80);
  private readonly piano = new THREE.Group();
  private readonly env = createPianoStudio();
  private readonly keys = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.26 }),
    88
  );
  private readonly key = new THREE.Object3D();
  private readonly keyTone = new THREE.Color();
  private readonly warm = new THREE.PointLight(0xffd19b, 25, 15);
  private readonly rim = new THREE.DirectionalLight(0x98b4ff, 3.4);
  private readonly uniforms = {
    night: { value: new THREE.Color() },
    blue: { value: new THREE.Color() },
    gold: { value: new THREE.Color() },
    spark: { value: new THREE.Color() },
    time: { value: 0 },
    energy: { value: 0 },
    ratio: { value: 1 },
  };
  private disposed = false;

  public constructor(
    private readonly canvas: HTMLCanvasElement,
    preserveDrawingBuffer = true
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer });
    try {
      configureFlagshipColorOutput(this.renderer);
      this.scene.environment = this.env;
      this.scene.environmentIntensity = 2.1;
      this.scene.add(this.piano, this.warm, this.rim, new THREE.HemisphereLight(0xfffaff, 0x405585, 1.42));
      this.warm.position.set(-1.8, 4.5, 2.55);
      this.rim.position.set(1, 2.7, -4);
      buildGrandPiano(this.piano);
      const mirror = this.piano.clone();
      mirror.scale.y = -1;
      this.scene.add(mirror);
      this.keys.frustumCulled = false;
      this.piano.add(this.keys);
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
    const seeds = new Float32Array(840 * 3);
    let seed = 0x654fc;
    for (let i = 0; i < seeds.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      seeds[i] = seed / 4294967296;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    const dust = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `uniform float time,energy;
    varying float glow;
    void main(){
      vec3 p=position;
      float k=p.z*65.+time*.54;
      p.x=10.*(p.x-.5)+.21*sin(k);
      p.y=6.*fract(p.y+time*(.018+.018*p.z));
      p.z=(p.z-.5)*10.;
      vec4 eye=modelViewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*eye;
      float bokeh=abs(eye.z+9.);
      glow=(.43+.32*sin(k*2.)+.26*energy)*smoothstep(0.,.6,p.y)*(1.-smoothstep(5.,6.,p.y));
      gl_PointSize=clamp((14.+1.3*bokeh*bokeh)/max(1.,-eye.z),2.,32.);
    }`,
        fragmentShader: `uniform vec3 spark;varying float glow;
    void main(){float d=length(gl_PointCoord-.5);
    gl_FragColor=vec4(spark,(.16*(1.-smoothstep(.29,.5,d))+exp(-35.*d*d))*glow);}`,
      })
    );
    dust.frustumCulled = false;
    this.scene.add(dust);
  }

  private updateKeys(t: number, audio: RenderAudioFrame, intensity: number): void {
    const spectrum = audio.spectrum;
    const unit = 2.798 / 52;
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
      const attack =
        Math.max(0, Math.sin(t * 5.4 + i * 2.21 + Math.sin(t * 2 + i))) * Math.min(1, band * intensity * 2.8);
      const press = attack ** 3;
      const depth = black ? 0.41 : 0.675;
      this.key.scale.set(unit * (black ? 0.54 : 0.902), black ? 0.069 : 0.094, depth);
      this.key.position.set(x, (black ? 1.598 : 1.517) - press * 0.023, 1.159 + depth / 2);
      this.key.rotation.x = (press * 0.046) / depth;
      this.key.updateMatrix();
      this.keys.setMatrixAt(i, this.key.matrix);
      this.keyTone.set(black ? 0x070813 : 0xb7b6b4).lerp(this.uniforms.spark.value, press * 0.93);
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
    if (this.canvas.width !== width || this.canvas.height !== height) this.renderer.setSize(width, height, false);
    const ratio = width / height,
      t = time * state.speed,
      u = this.uniforms;
    const energy = (audio.beat * 0.65 + audio.high * 0.6 + audio.mid * 0.28) * state.intensity;
    const gain = 2 ** (state.exposure * 0.024);
    u.time.value = t;
    u.ratio.value = ratio;
    u.energy.value = energy;
    u.night.value.set(state.palette.bg).convertLinearToSRGB().multiplyScalar(gain);
    u.blue.value.set(state.palette.c1).convertLinearToSRGB().multiplyScalar(gain);
    u.gold.value.set(state.palette.c2).convertLinearToSRGB().multiplyScalar(gain);
    u.spark.value.set(state.palette.accent);
    this.warm.color.set(state.palette.c2);
    this.rim.color.set(state.palette.c1);
    this.warm.intensity = 20 + energy * 7;
    this.renderer.toneMappingExposure = gain;
    this.updateKeys(t, audio, state.intensity);
    this.camera.aspect = ratio;
    const yaw = 0.644 + 0.184 * Math.sin(t * 0.138);
    const dist = Math.max(8.82, 8.46 / ratio);
    this.camera.position.set(
      dist * Math.sin(yaw),
      1.55 + dist * (0.287 + 0.048 * Math.cos(0.17 * t)),
      dist * Math.cos(yaw)
    );
    this.camera.lookAt(0, 1.58, ratio < 1 ? 0.42 : 0.28);
    this.camera.updateProjectionMatrix();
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
      if (node instanceof THREE.Mesh || node instanceof THREE.Points) {
        assets.add(node.geometry);
        assets.add(node.material);
        if (node.material.map) assets.add(node.material.map);
      }
    });
    this.keys.dispose();
    for (const asset of assets) asset.dispose();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
