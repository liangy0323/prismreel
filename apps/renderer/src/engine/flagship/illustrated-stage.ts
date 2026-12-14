import * as THREE from 'three';
import { decodeImageUrl } from '@/utils';
import type {
  FlagshipConstructor,
  FlagshipRenderer,
  FlagshipSceneId,
  FlagshipRenderParams,
  RenderAudioFrame,
} from '@/types';

/**
 * 固定镜头共享原画投影。立体物件在高 4.5、宽 8 的取景框内建模，竖屏沿焦点裁切。
 * 纹理解码属于预热的一部分，首帧时原画与前景都已就绪。
 */
export const loadIllustratedStage = async (
  sceneId: FlagshipSceneId,
  url: string,
  focus: number,
  fragment: string,
  populate?: (scene: THREE.Scene) => (time: number, pulse: number, state: FlagshipRenderParams) => void
): Promise<FlagshipConstructor> => {
  const image = await decodeImageUrl(url);
  return class implements FlagshipRenderer {
    readonly sceneId = sceneId;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(
      THREE.MathUtils.radToDeg(2 * Math.atan(2.25 / 8)),
      16 / 9,
      0.1,
      100
    );
    private readonly renderer: THREE.WebGLRenderer;
    private readonly update;
    private readonly uniforms = {
      photo: { value: new THREE.Texture(image) },
      t: { value: 0 },
      pulse: { value: 0 },
      gain: { value: 1 },
      tint: { value: new THREE.Color() },
      crop: { value: new THREE.Vector2() },
    };
    private disposed = false;
    constructor(
      private readonly canvas: HTMLCanvasElement,
      preserveDrawingBuffer = true
    ) {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: Boolean(populate), preserveDrawingBuffer });
      this.camera.position.z = 8;
      try {
        this.uniforms.photo.value.needsUpdate = true;
        const plate = new THREE.Mesh(
          new THREE.PlaneGeometry(2, 2),
          new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            depthTest: false,
            depthWrite: false,
            vertexShader:
              'varying vec2 coord; void main(){ coord=vec2(uv.x,1.-uv.y); gl_Position=vec4(position.xy,1.,1.); }',
            fragmentShader: `
          uniform sampler2D photo;
          uniform float t,pulse,gain;
          uniform vec2 crop;
          uniform vec3 tint;
          varying vec2 coord;
          vec3 sampleArt(vec2 p){return texture2D(photo,vec2(p.x,1.-p.y)).rgb;}
          ${fragment}
          void main(){
            vec2 p=vec2(crop.x+coord.x*crop.y,coord.y);
            gl_FragColor=vec4(paint(p)*gain,1.);
          }`,
          })
        );
        plate.frustumCulled = false;
        plate.renderOrder = -10;
        this.scene.add(plate);
        this.update = populate?.(this.scene);
      } catch (error) {
        this.dispose();
        throw error;
      }
    }
    get isSupported() {
      return !this.disposed && !this.renderer.getContext().isContextLost();
    }
    renderAt(time: number, audio: RenderAudioFrame, state: FlagshipRenderParams, width: number, height: number) {
      if (!this.isSupported) return;
      if (this.canvas.width !== width || this.canvas.height !== height) this.renderer.setSize(width, height, false);
      const span = ((width / height) * 9) / 16;
      const left = THREE.MathUtils.clamp(focus - span / 2, 0, 1 - span);
      this.camera.setViewOffset((height * 16) / 9, height, (left * height * 16) / 9, 0, width, height);
      const u = this.uniforms;
      u.crop.value.set(left, span);
      u.t.value = time * state.speed;
      u.pulse.value = Math.min(1, (audio.bass * 0.55 + audio.mid * 0.3 + audio.high * 0.4) * state.intensity);
      u.gain.value = 2 ** (state.exposure * 0.025);
      u.tint.value.set(state.palette.c2).convertLinearToSRGB();
      this.update?.(u.t.value, u.pulse.value, state);
      this.renderer.render(this.scene, this.camera);
    }
    captureFrame(
      time: number,
      audio: RenderAudioFrame,
      state: FlagshipRenderParams,
      width: number,
      height: number,
      mime = 'image/jpeg',
      quality = 0.94
    ) {
      if (!this.isSupported) return null;
      this.renderAt(time, audio, state, width, height);
      return this.canvas.toDataURL(mime, quality);
    }
    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      const assets = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>([this.uniforms.photo.value]);
      this.scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) {
          assets.add(o.geometry);
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            assets.add(m);
            if (m.map) assets.add(m.map);
          }
          if (o instanceof THREE.InstancedMesh) o.dispose();
        }
      });
      for (const asset of assets) asset.dispose();
      this.scene.clear();
      this.renderer.dispose();
      this.renderer.forceContextLoss();
    }
  };
};
