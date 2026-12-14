import * as THREE from 'three';
import portrait from '@/assets/images/stages/ragdoll-portrait.webp';
import studio from '@/assets/images/stages/ragdoll-room.webp';
import type { FlagshipConstructor, FlagshipRenderParams, FlagshipRenderer, RenderAudioFrame } from '@/types';

/** 模型坐标使用原画像素，以便从正面投影毛色、瞳孔和耳机细节。 */
const width = 1344,
  height = 756;
const neck = new THREE.Vector3(681, -432, 70);

/**
 * 依照头骨、口鼻、耳廓与耳机的正面轮廓建立可见曲面。投影坐标在建模时确定，
 * 转头只进行关节的刚体变换，避免五官各自漂移。固定镜头不会看到背面。
 */
const sculpt = (head: boolean) => {
  const surface = new THREE.PlaneGeometry(width, height, 224, 126);
  const position = surface.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) + width / 2,
      y = height / 2 - position.getY(i);
    const dome = (cx: number, cy: number, rx: number, ry: number) =>
      Math.sqrt(Math.max(0, 1 - ((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2));
    const skull = 205 * dome(678, 306, 268, 218);
    const snout = 48 * dome(706, 365, 98, 93);
    const sockets = 11 * (dome(601, 321, 53, 41) + dome(765, 263, 49, 40));
    const cups = Math.max(138 * dome(430, 402, 99, 151), 136 * dome(931, 284, 85, 142));
    const band = 38 * dome(649, 240, 318, 247);
    const chest = 99 * dome(648, 650, 483, 316);
    const paws = Math.max(dome(395, 620, 103, 99), dome(895, 614, 119, 100));
    const z = head ? Math.max(skull + snout - sockets, cups, band) + 44 : Math.max(chest, 165 * paws);
    position.setXYZ(i, x, -y, z);
  }
  if (head) surface.translate(-neck.x, -neck.y, -neck.z);
  surface.computeVertexNormals();
  return surface;
};

/** 轮廓只决定网格可见范围。头带与耳朵之间的空隙透出单独的窗景。 */
const silhouette = (head: boolean) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.filter = head ? 'blur(1.3px)' : 'blur(4px)';
  const path = head
    ? 'M 354 332 Q 347 226 386 162 Q 356 116 384 121 L 413 128 Q 529 -29 788 8 Q 817 -8 831 27 Q 912 78 949 176 Q 978 185 988 231 Q 1023 348 963 405 L 906 428 Q 823 501 674 509 Q 569 516 513 492 Q 464 532 417 508 Q 339 457 350 358 Z M 486 149 Q 569 62 750 63 L 725 102 Q 631 93 529 163 Z'
    : 'M 142 656 C 251 574 286 461 373 419 Q 457 543 566 451 Q 731 525 905 374 Q 982 318 1037 423 C 1087 511 1072 543 1126 655 L 1344 650 L 1344 756 L 0 756 L 0 661 Z';
  ctx.fill(new Path2D(path), 'evenodd');
  if (!head) ctx.fillRect(0, 651, 1344, 105);
  return new THREE.CanvasTexture(canvas);
};

export const loadRagdollRenderer = async (): Promise<FlagshipConstructor> => {
  const decode = async (url: string) => {
    const photo = new Image();
    photo.src = url;
    await photo.decode();
    return photo;
  };
  const [subject, room] = await Promise.all([decode(portrait), decode(studio)]);
  return class implements FlagshipRenderer {
    readonly sceneId = 'ragdoll-piano';
    private readonly camera = new THREE.OrthographicCamera(0, width, 0, -height, 1, 3000);
    private readonly scene = new THREE.Scene();
    private readonly renderer: THREE.WebGLRenderer;
    private readonly head = new THREE.Group();
    private readonly uniforms = {
      photo: { value: new THREE.Texture(subject) },
      backdrop: { value: new THREE.Texture(room) },
      gain: { value: 1 },
      warmth: { value: new THREE.Color() },
      air: { value: 0 },
      light: { value: 0 },
    };
    private readonly headMask = silhouette(true);
    private readonly bodyMask = silhouette(false);
    private disposed = false;
    private framed = false;
    constructor(
      private readonly canvas: HTMLCanvasElement,
      preserveDrawingBuffer = true
    ) {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer });
      this.camera.position.z = 1500;
      this.uniforms.photo.value.needsUpdate = true;
      this.uniforms.backdrop.value.needsUpdate = true;
      this.head.position.copy(neck);
      this.scene.add(this.head);
      const wall = new THREE.Mesh(
        new THREE.PlaneGeometry(width, 2100),
        new THREE.ShaderMaterial({
          uniforms: this.uniforms,
          vertexShader:
            'varying vec2 point;void main(){point=vec2(position.x+672.,378.-position.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
          fragmentShader: `
          uniform sampler2D backdrop;
          uniform vec3 warmth;
          uniform float air,gain,light;
          varying vec2 point;
          void main(){
            vec2 uv=vec2(point.x/1344.,(point.y+air)/(650.+air)*.86);
            vec3 col=texture2D(backdrop,vec2(uv.x,1.-uv.y)).rgb;
            if(point.y>=749.)col=vec3(.24,.16,.13)*exp(-.014*(point.y-749.));
            col+=light*vec3(.95,.53,.24)*exp(-length((uv-vec2(.09,.46))*vec2(1.8,1.))*6.);
            gl_FragColor=vec4(gain*col*warmth,1.);
          }`,
        })
      );
      wall.position.set(672, -378, -180);
      this.scene.add(wall);
      for (const moving of [false, true]) {
        const model = new THREE.Mesh(
          sculpt(moving),
          new THREE.ShaderMaterial({
            uniforms: { ...this.uniforms, mask: { value: moving ? this.headMask : this.bodyMask } },
            transparent: true,
            depthWrite: false,
            vertexShader: `
            varying vec2 coord;
            varying vec3 n;
            void main(){
              coord=uv;n=normalMatrix*normal;
              gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }`,
            fragmentShader: `
            varying vec2 coord;
            varying vec3 n;
            uniform sampler2D photo,mask;
            uniform float gain,light;
            uniform vec3 warmth;
            vec3 photoAt(vec2 p){return texture2D(photo,vec2(p.x/1344.,1.-p.y/756.)).rgb;}
            void main(){
              vec2 p=vec2(coord.x,1.-coord.y)*vec2(1344.,756.);
              float a=texture2D(mask,coord).a;
              if(a<.001)discard;
              vec3 col=photoAt(p);
              ${
                moving
                  ? `
                col+=vec3(.91,.57,.28)*max(0.,-n.x)*light*.38;
              `
                  : `
                if(p.y<505. && p.x>350. && p.x<990.)col=mix(photoAt(vec2(p.x,510.+(505.-p.y)*.33)),col,smoothstep(475.,505.,p.y));
              `
              }
              gl_FragColor=vec4(col*gain*warmth,a);
            }`,
          })
        );
        model.renderOrder = moving ? 2 : 1;
        (moving ? this.head : this.scene).add(model);
      }
    }
    get isSupported() {
      return !this.disposed && !this.renderer.getContext().isContextLost();
    }
    renderAt(time: number, audio: RenderAudioFrame, state: FlagshipRenderParams, w: number, h: number) {
      if (!this.isSupported) return;
      const u = this.uniforms;
      if (w !== this.canvas.width || h !== this.canvas.height || !this.framed) {
        this.renderer.setSize(w, h, false);
        const span = Math.max(698, (height * w) / h);
        const air = (span * h) / w - height;
        this.camera.left = 672 - span / 2;
        this.camera.right = 672 + span / 2;
        this.camera.top = air * 0.83 + 9;
        this.camera.bottom = -height - air * 0.17 + 9;
        u.air.value = this.camera.top;
        this.camera.updateProjectionMatrix();
        this.framed = true;
      }
      const t = time * state.speed,
        pulse = Math.min(1, (audio.mid * 0.55 + audio.bass * 0.75) * state.intensity);
      const nod = 0.5 - 0.5 * Math.cos(t * 1.51);
      this.head.rotation.set(
        0.029 * nod + 0.023 * pulse,
        0.035 * Math.sin(t * 0.72),
        0.056 * Math.sin(t * 0.94) + 0.023 * Math.sin(t * 1.67)
      );
      this.head.position.y = neck.y - 3.8 * nod - 2.5 * pulse;
      u.gain.value = 2 ** (state.exposure * 0.025);
      u.warmth.value.set(state.palette.c2).convertLinearToSRGB().multiplyScalar(0.21).addScalar(0.82);
      u.light.value = 0.048 + 0.042 * Math.sin(t * 0.91) + pulse * 0.08;
      this.renderer.render(this.scene, this.camera);
    }
    captureFrame(
      time: number,
      audio: RenderAudioFrame,
      state: FlagshipRenderParams,
      w: number,
      h: number,
      mime = 'image/jpeg',
      quality = 0.94
    ) {
      if (!this.isSupported) return null;
      this.renderAt(time, audio, state, w, h);
      return this.canvas.toDataURL(mime, quality);
    }
    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      this.scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          object.material.dispose();
        }
      });
      this.uniforms.photo.value.dispose();
      this.uniforms.backdrop.value.dispose();
      this.headMask.dispose();
      this.bodyMask.dispose();
      this.scene.clear();
      this.renderer.dispose();
      this.renderer.forceContextLoss();
    }
  };
};
