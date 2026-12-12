import * as THREE from 'three';

import { djConsole, djVertex, djWall } from './dj-lighting';
import type { FlagshipRenderParams, FlagshipRenderer, RenderAudioFrame } from '@/types';

/**
 * 现场舞台采用三层景深，背幕和调音台的灯光共用音频快照，前排观众以实例批次绘制。
 */
export class DjStageRenderer implements FlagshipRenderer {
  public readonly sceneId = 'dj-stage-3d';
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
  private readonly uniforms = {
    clockTime: { value: 0 },
    beat: { value: 0 },
    bass: { value: 0 },
    mid: { value: 0 },
    high: { value: 0 },
    base: { value: new THREE.Color() },
    leftLight: { value: new THREE.Color() },
    rightLight: { value: new THREE.Color() },
  };
  private readonly box = new THREE.BoxGeometry();
  private readonly ball = new THREE.SphereGeometry(1, 20, 14);
  private readonly rod = new THREE.CylinderGeometry(1, 1, 1, 10);
  private readonly black = new THREE.MeshBasicMaterial({ color: 0x070615 });
  private readonly shadow = new THREE.MeshBasicMaterial({ color: 0x111024 });
  private readonly blue = new THREE.MeshBasicMaterial();
  private readonly pink = new THREE.MeshBasicMaterial();
  private readonly artist = new THREE.Group();
  private readonly fans = new THREE.Group();
  private disposed = false;

  public constructor(
    private readonly canvas: HTMLCanvasElement,
    preserveDrawingBuffer = true
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer });
    try {
      this.buildStage();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  public get isSupported(): boolean {
    return !this.disposed && !this.renderer.getContext().isContextLost();
  }

  private mesh(
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number
  ) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }

  private panel(fragmentShader: string) {
    return new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: djVertex, fragmentShader });
  }

  private buildStage(): void {
    const plane = new THREE.PlaneGeometry();
    this.mesh(this.scene, plane, this.panel(djWall), 0, 2.36, -2, 32, 20, 1);
    this.mesh(this.scene, this.box, this.black, 0, -0.31, 0.3, 18, 0.56, 2);
    this.mesh(this.scene, this.box, this.black, 0, 0.52, 0.32, 4.5, 1.1, 1);
    this.mesh(this.scene, plane, this.panel(djConsole), 0, 0.53, 0.83, 4.42, 1.02, 1);
    this.scene.add(this.artist, this.fans);
    this.mesh(this.scene, this.box, this.black, 0, -2.29, 1, 25, 3.45, 4);
    this.artist.position.y = 1.08;
    this.mesh(this.artist, this.ball, this.black, 0, 0.29, 0, 0.38, 0.56, 0.21);
    this.mesh(this.artist, this.rod, this.black, 0, 0.84, 0, 0.108, 0.33, 0.11);
    this.mesh(this.artist, this.ball, this.black, 0, 1.075, 0, 0.207, 0.26, 0.195);
    this.mesh(this.artist, new THREE.TorusGeometry(0.223, 0.024, 8, 32, Math.PI), this.black, 0, 1.11, 0, 1, 1.15, 1);
    const rim = new THREE.TorusGeometry(0.38, 0.013, 6, 48);
    for (const side of [-1, 1]) {
      const light = side < 0 ? this.blue : this.pink;
      this.mesh(this.artist, this.ball, this.black, side * 0.215, 1.06, 0, 0.069, 0.107, 0.12);
      this.mesh(this.artist, this.ball, light, side * 0.23, 1.06, 0.106, 0.019, 0.064, 0.022);
      this.mesh(this.artist, this.ball, this.black, side * 0.23, 0.61, 0, 0.21, 0.149, 0.18);
      // 一只手操作调音台，另一只手在耳机旁监听。
      const shoulder = new THREE.Vector3(side * 0.29, 0.6, 0);
      const joint = new THREE.Vector3(side * 0.61, side < 0 ? 0.61 : 0.21, 0.04);
      const hand = side < 0 ? new THREE.Vector3(-0.265, 1.055, 0.1) : new THREE.Vector3(0.4, 0.045, 0.4);
      for (const [a, b] of [
        [shoulder, joint],
        [joint, hand],
      ] as const) {
        const dir = b.clone().sub(a);
        const limb = this.mesh(this.artist, this.rod, this.black, 0, 0, 0, 0.083, dir.length(), 0.082);
        limb.position.lerpVectors(a, b, 0.5);
        limb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      }
      this.mesh(this.artist, this.ball, this.black, joint.x, joint.y, joint.z, 0.085, 0.085, 0.085);
      this.mesh(this.artist, this.ball, this.black, hand.x, hand.y, hand.z, 0.093, 0.107, 0.094);
      this.mesh(this.scene, this.rod, this.shadow, side, 1.114, 0.43, 0.36, 0.09, 0.36);
      this.mesh(this.scene, rim, light, side, 1.16, 0.43, 1, 1, 1).rotation.x = Math.PI / 2;
      for (let i = 0; i < 9; i++) {
        this.mesh(this.scene, this.box, this.shadow, side * (0.08 + 0.06 * i), 1.13, 0.56, 0.036, 0.12, 0.054);
        this.mesh(this.scene, this.box, light, side * (0.08 + 0.06 * i), 1.19, 0.56, 0.034, 0.012, 0.045);
      }
      for (let col = 0; col < 2; col++) {
        const x = side * (3.85 + col * 1.14);
        const height = 3.56 - col * 0.99;
        this.mesh(this.scene, this.box, this.black, x, height / 2, -0.41, 1.13, height, 0.85);
        this.mesh(this.scene, this.box, light, x + side * 0.52, height / 2, 0.04, 0.017, height, 0.02);
        for (let i = 0; i < 3 - col; i++) {
          const y = 0.57 + i * 1.05;
          this.mesh(this.scene, this.box, this.shadow, x, y - 0.5, 0.02, 1, 0.012, 0.04);
          this.mesh(this.scene, this.rod, this.shadow, x, y, 0.04, 0.462, 0.11, 0.462).rotation.x = Math.PI / 2;
          this.mesh(this.scene, rim, light, x, y, 0.1, 1, 1, 1);
          this.mesh(this.scene, this.ball, this.black, x, y, 0.08, 0.22, 0.22, 0.1);
        }
      }
      for (let i = 0; i < 11; i++) {
        const x = side * (0.34 + i * 0.64);
        this.mesh(this.scene, this.box, this.black, x, 5.16, -1, 0.46, 0.26, 0.42);
        this.mesh(this.scene, this.ball, light, x, 5.04, -0.79, 0.145, 0.054, 0.084);
      }
    }
    this.buildCrowd();
  }

  /**
   * 只在建场时布置观众，固定相位避免拖动播放头时剪影跳变。
   */
  private buildCrowd(): void {
    const batch = new THREE.InstancedMesh(this.ball, this.black, 320);
    const part = new THREE.Object3D();
    let count = 0;
    const add = (x: number, y: number, z: number, w: number, h: number, angle = 0) => {
      part.position.set(x, y, z);
      part.rotation.z = angle;
      part.scale.set(w, h, w);
      part.updateMatrix();
      batch.setMatrixAt(count++, part.matrix);
    };
    for (let i = 0; i < 56; i++) {
      const x = (i - 27.5) * 0.23;
      const y = 0.09 + 0.165 * Math.sin(i * 31.7) + 0.21 * Math.min(1, Math.abs(x) / 3);
      const z = 2.45 + 0.65 * Math.cos(i * 1.7);
      add(x, y, z, 0.14, 0.185);
      add(x, y - 0.36, z, 0.33, 0.265);
      if (i % 4 !== 1 || Math.abs(x) < 1.45) continue;
      const s = Math.sign(x) * (0.65 + 0.6 * Math.sin(i * 4.16));
      add(x + 0.24 * s, y + 0.12, z, 0.08, 0.43, -0.28 * s);
      add(x + 0.29 * s, y + 0.72, z, 0.06, 0.34, 0.22 * s);
      add(x + 0.21 * s, y + 1.065, z, 0.068, 0.13, 0.18 * s);
      for (let j = -2; j <= 2; j++)
        add(x + 0.21 * s + j * 0.032, y + 1.2 - Math.abs(j) * 0.017, z, 0.014, 0.094, -j * 0.13);
    }
    batch.count = count;
    this.fans.add(batch);
  }

  public renderAt(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ): void {
    if (this.disposed) return;
    if (this.canvas.width !== width || this.canvas.height !== height) this.renderer.setSize(width, height, false);
    const t = timeSec * Math.max(0.1, state.speed);
    const u = this.uniforms;
    u.clockTime.value = t;
    for (const band of ['beat', 'bass', 'mid', 'high'] as const) u[band].value = audio[band] * state.intensity;
    this.blue.color.set(state.palette.c1);
    this.pink.color.set(state.palette.c2);
    const gain = 2 ** (state.exposure * 0.025);
    u.leftLight.value.copy(this.blue.color).convertLinearToSRGB().multiplyScalar(gain);
    u.rightLight.value.copy(this.pink.color).convertLinearToSRGB().multiplyScalar(gain);
    u.base.value.set(state.palette.bg).convertLinearToSRGB().multiplyScalar(gain);
    this.artist.rotation.z = 0.058 * Math.sin(t * 3.14);
    this.artist.position.y = 1.08 - 0.052 * u.beat.value;
    this.fans.position.y = 0.052 * Math.sin(t * 6.28) + 0.12 * u.beat.value;
    this.camera.aspect = width / height;
    this.camera.position.set(
      0.68 * Math.sin(t * 0.36),
      2.05 + 0.12 * Math.cos(t * 0.42),
      Math.max(10, 7.35 / this.camera.aspect)
    );
    this.camera.lookAt(0, 1.93, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  public captureFrame(
    time: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number,
    mimeType = 'image/jpeg',
    quality = 0.92
  ): string | null {
    if (!this.isSupported) return null;
    this.renderAt(time, audio, state, width, height);
    return this.canvas.toDataURL(mimeType, quality);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const resources = new Set<THREE.Material | THREE.BufferGeometry>();
    this.scene.traverse((node) => {
      if (node instanceof THREE.InstancedMesh) node.dispose();
      if (node instanceof THREE.Mesh) {
        resources.add(node.geometry);
        resources.add(node.material);
      }
    });
    for (const resource of resources) resource.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
