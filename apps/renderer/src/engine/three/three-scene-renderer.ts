import type * as Three from 'three';

import type {
  Custom3DCameraPatch,
  Custom3DEnvPreset,
  Custom3DMaterial,
  Custom3DNode,
  Custom3DSceneSpec,
  MusicVisualScene,
} from '@prismreel/shared';
import { sanitizeCustom3DScene } from '@prismreel/shared';

import type { EngineAudioFrame, ForegroundOverlayContext, ShaderAudioSample, ShaderCompileResult } from '@/types';

import { getThreeTextureCanvas, sampleThreeNoise } from './procedural-textures';

const zero = [0, 0, 0] as const;
const one = [1, 1, 1] as const;
const defaultCameraPosition = [5, 3, 6] as const;
const environmentLights: Record<Custom3DEnvPreset, readonly [string, string, string]> = {
  'warm-vinyl': ['#ffc78d', '#95bafe', '#6e4133'],
  'cool-neon': ['#85dfff', '#b096ff', '#233a78'],
  'obsidian-gold': ['#ffd38c', '#cae1ff', '#5a3d19'],
  'soft-dusk': ['#ffd4c8', '#afbbff', '#473e67'],
};

/**
 * 剔除近乎单色的试绘。以各通道均值为基准，避免单个角落的亮点干扰判断。
 */
export const hasVisibleScene = (pixels: Uint8Array): boolean => {
  const count = pixels.length / 4;
  if (!count) return false;
  let r = 0,
    g = 0,
    b = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    r += pixels[i]!;
    g += pixels[i + 1]!;
    b += pixels[i + 2]!;
  }
  r /= count;
  g /= count;
  b /= count;
  let contrast = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (
      Math.max(Math.abs(pixels[i]! - r), Math.abs(pixels[i + 1]! - g), Math.abs(pixels[i + 2]! - b)) > 8 &&
      ++contrast >= count * 0.002
    )
      return true;
  }
  return false;
};

/**
 * 使用绝对时间循环粒子高度，避免暂停、跳转和离线逐帧时积累误差。
 */
export const sampleParticleHeight = (seed: number, offset: number): number => {
  const height = seed + offset;
  return height - Math.floor(height + 0.5);
};

const quietAudio: ShaderAudioSample = { bass: 0, mid: 0, high: 0, beat: 0, pan: 0 };

/**
 * 从基准姿态重算绝对时间的节点运动，允许跳帧、倒回以及重复取样。
 */
export const applyThreeNodeMotion = (
  object: Pick<Three.Object3D, 'position' | 'rotation' | 'scale'>,
  spec: Custom3DNode,
  timeSec: number,
  audio: ShaderAudioSample,
  intensity: number
): void => {
  const [px, py, pz] = spec.position ?? zero;
  const [rx, ry, rz] = spec.rotation ?? zero;
  const [sx, sy, sz] = spec.scale ?? one;
  object.position.set(px, py, pz);
  object.rotation.set(rx, ry, rz);
  object.scale.set(sx, sy, sz);
  const motion = spec.animate;
  if (!motion) return;
  const rotation = motion.rotateSpeed;
  if (rotation) {
    object.rotation.x += rotation[0] * timeSec;
    object.rotation.y += rotation[1] * timeSec;
    object.rotation.z += rotation[2] * timeSec;
  }
  if (motion.swayDeg) {
    const angle = timeSec * (motion.swayFreq ?? 0.4) * Math.PI * 2 + (motion.swayPhase ?? 0);
    object.rotation[motion.swayAxis ?? 'z'] += (Math.sin(angle) * motion.swayDeg * Math.PI) / 180;
  }
  if (motion.bob) {
    const { axis, freq, amp, phase = 0 } = motion.bob;
    object.position[axis] += Math.sin(timeSec * freq * Math.PI * 2 + phase) * amp;
  }
  if (motion.orbit) {
    const { radius, speed, phase = 0 } = motion.orbit;
    const angle = timeSec * speed + phase;
    object.position.x += Math.cos(angle) * radius;
    object.position.z += Math.sin(angle) * radius;
  }
  if (motion.audioScale) {
    const { axis, source, amount } = motion.audioScale;
    const scale = Math.max(0.02, 1 + audio[source] * amount * intensity);
    if (axis === 'all') object.scale.multiplyScalar(scale);
    else object.scale[axis] *= scale;
  }
  if (motion.audioRotate) {
    const { axis, source, amount } = motion.audioRotate;
    object.rotation[axis] += audio[source] * amount * intensity;
  }
  if (motion.audioOffset) {
    const { axis, source, amount } = motion.audioOffset;
    object.position[axis] += audio[source] * amount * intensity;
  }
};

/**
 * 为单个输出槽位持有独立的 Three.js 画布和 WebGL 上下文。
 * 编译后的节点绑定只依赖帧参数，场景可独立用于预览、转场、缩略图和离线编码。
 */
export class ThreeSceneRenderer {
  private readonly renderer: Three.WebGLRenderer;
  private readonly camera: Three.PerspectiveCamera;
  private readonly pmrem: Three.PMREMGenerator;
  private readonly ambient: Three.AmbientLight;
  private readonly hemisphere: Three.HemisphereLight;
  private readonly textures = new Map<string, Three.CanvasTexture>();
  private readonly updates: ((
    time: number,
    audio: ShaderAudioSample & Partial<Pick<EngineAudioFrame, 'spectrum'>>,
    intensity: number,
    lightGain: number
  ) => void)[] = [];
  private scene: Three.Scene | null = null;
  private environment: Three.WebGLRenderTarget | null = null;
  private environmentPreset: Custom3DEnvPreset | undefined;
  private spec: Custom3DSceneSpec | undefined;
  private validated: Custom3DSceneSpec | null = null;
  private specKey = '';
  private paletteKey = '';
  private trackTitle = '';
  private artist = '';

  public constructor(private readonly three: typeof Three) {
    this.renderer = new three.WebGLRenderer({
      canvas: document.createElement('canvas'),
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = three.SRGBColorSpace;
    this.renderer.toneMapping = three.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = three.PCFShadowMap;
    this.camera = new three.PerspectiveCamera(40, 1, 0.03, 220);
    this.pmrem = new three.PMREMGenerator(this.renderer);
    this.ambient = new three.AmbientLight('#ffffff', 0.4);
    this.hemisphere = new three.HemisphereLight('#f7e5d1', '#201917', 0.6);
  }

  /**
   * 用程序灯箱场景烘焙反射环境，不下载贴图，也不在逐帧阶段生成 PMREM。
   */
  private getEnvironment(preset: Custom3DEnvPreset): Three.Texture {
    if (this.environment && this.environmentPreset === preset) return this.environment.texture;
    const room = new this.three.Scene();
    room.background = new this.three.Color('#262030');
    const geometry = new this.three.PlaneGeometry(1, 1);
    const colors = environmentLights[preset];
    const materials = colors.map(
      (color, index) =>
        new this.three.MeshBasicMaterial({ color: new this.three.Color(color).multiplyScalar(index === 0 ? 7 : 3) })
    );
    try {
      for (const [index, position] of [
        [0, [0, 5, 1]],
        [1, [-4, 2, 0]],
        [2, [2, 1, -5]],
      ] as const) {
        const panel = new this.three.Mesh(geometry, materials[index]!);
        panel.position.set(position[0], position[1], position[2]);
        panel.scale.set(index === 0 ? 5 : 2.5, index === 0 ? 3 : 4, 1);
        panel.lookAt(0, 0, 0);
        room.add(panel);
      }
      const baked = this.pmrem.fromScene(room, 0.04, 0.1, 30);
      this.environment?.dispose();
      this.environment = baked;
      this.environmentPreset = preset;
      return baked.texture;
    } finally {
      geometry.dispose();
      for (const material of materials) material.dispose();
    }
  }

  /**
   * 重用同一舞台的纹理对象，场景卸载时集中释放 GPU 纹理。
   */
  private buildMaterial(spec: Custom3DMaterial | undefined, scene: MusicVisualScene): Three.MeshPhysicalMaterial {
    let map: Three.CanvasTexture | undefined;
    const kind = spec?.texture;
    if (kind && kind !== 'none') {
      const [u, v] = spec.textureRepeat ?? [1, 1];
      const key = kind + ':' + u + ':' + v;
      map = this.textures.get(key);
      if (!map) {
        map = new this.three.CanvasTexture(getThreeTextureCanvas(kind, scene.palette, this.trackTitle, this.artist));
        map.colorSpace = this.three.SRGBColorSpace;
        map.wrapS = map.wrapT = this.three.RepeatWrapping;
        map.repeat.set(u, v);
        map.anisotropy = 4;
        this.textures.set(key, map);
      }
    }
    return new this.three.MeshPhysicalMaterial({
      color: spec?.color ?? (map ? '#ffffff' : scene.palette.c1),
      roughness: spec?.roughness ?? 0.45,
      metalness: spec?.metalness ?? 0.1,
      clearcoat: spec?.clearcoat ?? 0,
      clearcoatRoughness: spec?.clearcoatRoughness ?? 0.3,
      emissive: spec?.emissive ?? '#000000',
      emissiveIntensity: spec?.emissiveIntensity ?? 1,
      opacity: spec?.opacity ?? 1,
      transparent: spec?.transparent ?? (spec?.opacity ?? 1) < 1,
      wireframe: spec?.wireframe ?? false,
      map: map ?? null,
      side: this.three.DoubleSide,
    });
  }

  /**
   * 创建有限细分的本地几何，包围盒尺寸由共享协议校验。
   */
  private geometry(node: Custom3DNode): Three.BufferGeometry {
    const t = this.three;
    const { geometry = {}, kind } = node;
    const size = Array.isArray(geometry.size) ? geometry.size : one;
    const segments = geometry.radialSegments ?? 32;
    switch (kind) {
      case 'box': {
        const bevel = Math.min(geometry.bevel ?? 0, ...size.map((side) => side / 3));
        if (!bevel) return new t.BoxGeometry(...size);
        const [w, h, d] = size.map((value) => value - bevel * 2) as [number, number, number];
        const shape = new t.Shape();
        shape.moveTo(-w / 2, -h / 2);
        shape.lineTo(w / 2, -h / 2);
        shape.lineTo(w / 2, h / 2);
        shape.lineTo(-w / 2, h / 2);
        shape.closePath();
        return new t.ExtrudeGeometry(shape, {
          depth: d,
          bevelSize: bevel,
          bevelThickness: bevel,
          bevelSegments: 3,
        }).center();
      }
      case 'cylinder':
        return new t.CylinderGeometry(
          geometry.radiusTop ?? 0.7,
          geometry.radiusBottom ?? 0.7,
          geometry.height ?? 0.2,
          segments
        );
      case 'sphere':
        return new t.SphereGeometry(geometry.radius ?? 0.7, segments, Math.max(8, segments / 2));
      case 'torus':
        return new t.TorusGeometry(
          geometry.radius ?? 0.8,
          geometry.tube ?? 0.05,
          Math.min(segments, 20),
          geometry.tubularSegments ?? 64
        );
      case 'cone':
        return new t.ConeGeometry(geometry.radius ?? 0.6, geometry.height ?? 1, segments);
      case 'plane':
        return new t.PlaneGeometry(size[0], size[1]);
      case 'ring': {
        const inner = geometry.innerRadius ?? 0.5;
        return new t.RingGeometry(inner, Math.max(inner + 0.005, geometry.outerRadius ?? 0.7), segments);
      }
      case 'icosahedron':
        return new t.IcosahedronGeometry(geometry.radius ?? 0.75);
      case 'octahedron':
        return new t.OctahedronGeometry(geometry.radius ?? 0.75);
      case 'tube': {
        const curve = new t.CatmullRomCurve3((geometry.points ?? []).map((point) => new t.Vector3(...point)));
        return new t.TubeGeometry(
          curve,
          geometry.tubularSegments ?? 36,
          geometry.radius ?? 0.06,
          Math.min(segments, 12),
          false
        );
      }
      default:
        return new t.BoxGeometry(1, 1, 1);
    }
  }

  /**
   * 构建确定性粒子坐标，位置缓冲按绝对时间覆盖，跳转时无需追赶历史帧。
   */
  private buildParticles(node: Custom3DNode): Three.Points {
    const t = this.three;
    const spec = node.geometry ?? {};
    const count = spec.count ?? 120;
    const spread = spec.spread ?? 10;
    const seed = new Float32Array(count * 3);
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < seed.length; i += 1) seed[i] = sampleThreeNoise(i + 1) - 0.5;
    const attribute = new t.BufferAttribute(positions, 3).setUsage(t.DynamicDrawUsage);
    const geometry = new t.BufferGeometry().setAttribute('position', attribute);
    const object = new t.Points(
      geometry,
      new t.PointsMaterial({
        color: spec.color ?? node.material?.color ?? '#fff1d6',
        size: typeof spec.size === 'number' ? spec.size : 0.035,
        transparent: true,
        opacity: node.material?.opacity ?? 0.52,
        depthWrite: false,
      })
    );
    object.frustumCulled = false;
    const drift = spec.drift ?? 0.27;
    const burst = spec.beatBurst ?? 0;
    this.updates.push((time, audio, intensity) => {
      const width = spread + burst * audio.beat * intensity;
      const rise = (time * (spec.riseSpeed ?? 0)) / spread;
      for (let i = 0; i < seed.length; i += 3) {
        positions[i] = seed[i]! * width + Math.sin(time * 0.41 + i) * drift;
        const height = seed[i + 1]!;
        positions[i + 1] =
          (rise ? sampleParticleHeight(height, rise) : height) * width + Math.sin(time * 0.53 + i) * drift;
        positions[i + 2] = seed[i + 2]! * width + Math.cos(time * 0.43 + i) * drift;
      }
      attribute.needsUpdate = true;
    });
    return object;
  }

  /**
   * 频谱柱共享网格和实例缓冲，每帧只覆写变换矩阵。
   */
  private buildAudioBars(node: Custom3DNode, scene: MusicVisualScene): Three.InstancedMesh {
    const t = this.three;
    const spec = node.geometry ?? {};
    const count = spec.count ?? 16;
    const bar = new t.InstancedMesh(new t.BoxGeometry(1, 1, 1), this.buildMaterial(node.material, scene), count);
    bar.instanceMatrix.setUsage(t.DynamicDrawUsage);
    bar.frustumCulled = false;
    const transform = new t.Object3D();
    const width = spec.barWidth ?? 0.08;
    const spacing = spec.spacing ?? 0.16;
    const maxHeight = spec.maxHeight ?? 1.4;
    const radius = spec.radius ?? 2;
    const angleSpan = spec.layout === 'circle' ? Math.PI * 2 : Math.PI;
    this.updates.push((_time, audio, intensity) => {
      for (let index = 0; index < count; index += 1) {
        const bin = Math.floor((index / count) * (audio.spectrum?.length ?? 32));
        const raw = audio.spectrum?.[bin] ?? audio.bass * (1 - (index / count) * 0.8);
        const height = Math.max(width, Math.min(maxHeight, raw * maxHeight * intensity));
        const angle = (index / count - 0.5) * angleSpan;
        if (spec.layout === 'arc' || spec.layout === 'circle') {
          transform.position.set(Math.sin(angle) * radius, height / 2, Math.cos(angle) * radius);
          transform.rotation.y = angle;
        } else {
          transform.position.set((index - (count - 1) / 2) * spacing, height / 2, 0);
        }
        transform.scale.set(width, height, width);
        transform.updateMatrix();
        bar.setMatrixAt(index, transform.matrix);
      }
      bar.instanceMatrix.needsUpdate = true;
    });
    return bar;
  }

  /**
   * 编译场景树并绑定与时间及音频显式关联的动画。
   */
  private addNode(parent: Three.Object3D, spec: Custom3DNode, scene: MusicVisualScene): void {
    let object: Three.Object3D;
    let material: Three.MeshPhysicalMaterial | undefined;
    if (spec.kind === 'group') {
      object = new this.three.Group();
    } else if (spec.kind === 'particles') {
      object = this.buildParticles(spec);
    } else if (spec.kind === 'audio-bars') {
      const bars = this.buildAudioBars(spec, scene);
      object = bars;
      material = bars.material as Three.MeshPhysicalMaterial;
    } else {
      material = this.buildMaterial(spec.material, scene);
      object = new this.three.Mesh(this.geometry(spec), material);
    }
    parent.add(object);
    object.name = spec.id ?? spec.kind;
    object.castShadow = spec.castShadow ?? false;
    object.receiveShadow = spec.receiveShadow ?? false;
    applyThreeNodeMotion(object, spec, 0, quietAudio, 1);
    if (spec.animate) {
      const emissive = spec.animate.audioEmissive;
      const baseEmissive = material?.emissiveIntensity ?? 1;
      this.updates.push((time, audio, intensity) => {
        applyThreeNodeMotion(object, spec, time, audio, intensity);
        if (emissive && material) {
          material.emissiveIntensity = Math.max(0, baseEmissive + audio[emissive.source] * emissive.amount * intensity);
        }
      });
    }
    for (const child of spec.children ?? []) this.addNode(object, child, scene);
  }

  /**
   * 使用真实灯具、阴影及可选的节拍脉冲，而非图像空间假高光。
   */
  private addLights(stage: Three.Scene, spec: Custom3DSceneSpec): void {
    const t = this.three;
    const lights = spec.lights?.length
      ? spec.lights
      : ([
          { type: 'spot', color: '#ffc68c', intensity: 64, position: [2, 6, 3], castShadow: true, penumbra: 0.7 },
          { type: 'point', color: '#96baff', intensity: 21, position: [-3, 2, -3] },
        ] satisfies Custom3DSceneSpec['lights']);
    for (const item of lights) {
      const color = item.color ?? '#fff7ef';
      const base = item.intensity ?? (item.type === 'directional' ? 2 : 40);
      const gain = item.beatPulse ?? 0;
      const speed = item.orbitSpeed ?? 0;
      const light =
        item.type === 'directional'
          ? new t.DirectionalLight(color, base)
          : item.type === 'spot'
            ? new t.SpotLight(color, base, item.distance ?? 0, item.angle ?? 0.65, item.penumbra ?? 0.5)
            : new t.PointLight(color, base, item.distance ?? 0);
      const [x, y, z] = item.position ?? defaultCameraPosition;
      light.position.set(x, y, z);
      light.castShadow = item.castShadow ?? false;
      if (light.castShadow) {
        light.shadow.mapSize.set(512, 512);
        light.shadow.bias = -0.0003;
        light.shadow.normalBias = 0.017;
        light.shadow.camera.far = Math.min(150, Math.max(28, item.distance ?? 0, Math.hypot(x, y, z) + 16));
        light.shadow.camera.updateProjectionMatrix();
      }
      if (light instanceof t.DirectionalLight || light instanceof t.SpotLight) {
        const [targetX, targetY, targetZ] = item.target ?? zero;
        light.target.position.set(targetX, targetY, targetZ);
        stage.add(light.target);
      }
      stage.add(light);
      this.updates.push((time, audio, intensity, lightGain) => {
        light.intensity = base * Math.max(0, 1 + audio.beat * gain * intensity) * lightGain;
        if (speed) {
          const cos = Math.cos(time * speed);
          const sin = Math.sin(time * speed);
          light.position.set(x * cos - z * sin, y, x * sin + z * cos);
        }
      });
    }
  }

  /**
   * 按目标画幅试绘静音和强拍，仅在提交前读取小尺寸像素，播放和导出不执行读回。
   */
  public compileScene(
    scene: MusicVisualScene,
    meta?: Pick<ForegroundOverlayContext, 'trackTitle' | 'artist'>
  ): ShaderCompileResult {
    try {
      const width = scene.aspectRatio === '9:16' ? 180 : 320;
      const height = scene.aspectRatio === '16:9' ? 180 : 320;
      const pixels = new Uint8Array(width * height * 4);
      const gl = this.renderer.getContext();
      for (const time of [0, 1.5]) {
        const audio = time ? { bass: 0.8, mid: 0.6, high: 0.4, beat: 1, pan: 0.3 } : quietAudio;
        this.renderFrameSync(scene, time, audio, width, height, meta);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error('3D 舞台试渲染遇到 WebGL 错误。');
        if (!hasVisibleScene(pixels)) {
          throw new Error(
            scene.aspectRatio +
              (time ? ' 强拍' : ' 静音首帧') +
              '接近纯色。请把 lookAt 对准主体、调整相机距离与主体尺寸，并拉开主光和背景亮度。'
          );
        }
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '3D 舞台无法完成试渲染。' };
    }
  }

  /**
   * 将模型与材质编译成普通 Three 对象。相机覆盖和音频帧不会重建模型。
   */
  private ensureScene(scene: MusicVisualScene, meta?: Pick<ForegroundOverlayContext, 'trackTitle' | 'artist'>): void {
    const spec = scene.custom3dScene;
    if (!spec) throw new Error('3D 舞台缺少有效的场景描述。');
    const title = meta?.trackTitle ?? '';
    const artist = meta?.artist ?? '';
    const paletteKey = JSON.stringify(scene.palette);
    if (
      this.scene &&
      this.paletteKey === paletteKey &&
      this.spec === spec &&
      this.trackTitle === title &&
      this.artist === artist
    )
      return;
    const checked = sanitizeCustom3DScene(spec);
    if (!checked.scene || checked.diagnostics.length)
      throw new Error(checked.diagnostics.join('；') || '3D 模型为空。');
    const key = JSON.stringify(checked.scene) + paletteKey;
    if (this.scene && this.specKey === key && this.trackTitle === title && this.artist === artist) {
      this.spec = spec;
      return;
    }
    this.clearScene();
    this.trackTitle = title;
    this.artist = artist;
    const stage = new this.three.Scene();
    this.scene = stage;
    try {
      const environment = checked.scene.environment;
      stage.background = new this.three.Color(environment?.bgColor ?? scene.palette.bg);
      stage.environment = this.getEnvironment(environment?.envPreset ?? 'warm-vinyl');
      stage.environmentIntensity = 0.65;
      if (environment?.fog) {
        const fog = environment.fog;
        stage.fog =
          'density' in fog
            ? new this.three.FogExp2(fog.color, fog.density)
            : new this.three.Fog(fog.color, fog.near, fog.far);
      }
      if (environment?.hemisphere) {
        this.hemisphere.color.set(environment.hemisphere.skyColor);
        this.hemisphere.groundColor.set(environment.hemisphere.groundColor);
      } else {
        this.hemisphere.color.set('#f7e5d1');
        this.hemisphere.groundColor.set('#201917');
      }
      stage.add(this.ambient, this.hemisphere);
      this.addLights(stage, checked.scene);
      for (const node of checked.scene.nodes) this.addNode(stage, node, scene);
      this.validated = checked.scene;
      this.spec = spec;
      this.specKey = key;
      this.paletteKey = paletteKey;
    } catch (error) {
      this.clearScene();
      throw error;
    }
  }

  /**
   * 由固定时刻计算相机位置和视野。段落覆盖继承基础镜头的未指定参数。
   */
  private updateCamera(
    base: Custom3DCameraPatch | undefined,
    patch: Custom3DCameraPatch | undefined,
    time: number,
    audio: ShaderAudioSample
  ): void {
    const [x, y, z] = patch?.position ?? base?.position ?? defaultCameraPosition;
    const [tx, ty, tz] = patch?.lookAt ?? base?.lookAt ?? zero;
    const motion = patch?.motion;
    const inherited = base?.motion;
    const angle = time * (motion?.orbitSpeed ?? inherited?.orbitSpeed ?? 0);
    const radius = motion?.orbitRadius ?? inherited?.orbitRadius ?? 0;
    const swing =
      Math.sin(time * (motion?.swayFreq ?? inherited?.swayFreq ?? 0.2) * Math.PI * 2) *
      (motion?.swayAmp ?? inherited?.swayAmp ?? 0);
    const dx = x - tx;
    const dz = z - tz;
    const distance = Math.hypot(dx, dz);
    const scale = distance > 0.02 ? 1 + radius / distance : 1;
    const pan = audio.pan * (motion?.panOffset ?? inherited?.panOffset ?? 0);
    const orbitX = (dx * Math.cos(angle) - dz * Math.sin(angle)) * scale;
    const orbitZ = (dx * Math.sin(angle) + dz * Math.cos(angle)) * scale;
    const fov = (patch?.fov ?? base?.fov ?? 40) * (1 - audio.beat * (motion?.beatZoom ?? inherited?.beatZoom ?? 0));
    this.camera.position.set(tx + orbitX + pan, y + swing, tz + (orbitZ || (distance < 0.02 ? 0.02 : 0)));
    this.camera.lookAt(tx, ty, tz);
    if (fov !== this.camera.fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * 用同步 WebGL 绘制提供当前 3D 背景画布，调用方同帧上传至电影后期管线。
   */
  public renderFrameSync(
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample & Partial<Pick<EngineAudioFrame, 'spectrum'>>,
    width: number,
    height: number,
    meta?: Pick<ForegroundOverlayContext, 'trackTitle' | 'artist'>
  ): HTMLCanvasElement {
    this.ensureScene(scene, meta);
    const stage = this.scene!;
    const time = timeSec * scene.speed;
    const cameraBase = this.validated?.camera;
    const cameraPatch = scene.camera3dPatch;
    const gain = cameraPatch?.lightIntensity ?? cameraBase?.lightIntensity ?? 1;
    this.ambient.intensity = (this.validated?.environment?.ambientIntensity ?? 0.45) * gain;
    this.hemisphere.intensity = (this.validated?.environment?.hemisphere?.intensity ?? 0.65) * gain;
    stage.environmentIntensity = 0.65 * gain;
    const canvas = this.renderer.domElement;
    if (canvas.width !== width || canvas.height !== height) this.renderer.setSize(width, height, false);
    if (this.camera.aspect !== width / height) {
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    this.updateCamera(cameraBase, cameraPatch, time, audio);
    for (const update of this.updates) update(time, audio, scene.intensity, gain);
    this.renderer.render(stage, this.camera);
    return canvas;
  }

  /**
   * 逐个释放当前舞台持有的网格、材质、纹理与阴影资源。
   */
  private clearScene(): void {
    this.scene?.traverse((object) => {
      if (object instanceof this.three.Mesh || object instanceof this.three.Points) {
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
      }
      if (object instanceof this.three.InstancedMesh) object.dispose();
      if (
        object instanceof this.three.DirectionalLight ||
        object instanceof this.three.SpotLight ||
        object instanceof this.three.PointLight
      ) {
        object.shadow.dispose();
      }
    });
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
    this.updates.length = 0;
    this.scene = null;
    this.validated = null;
  }

  /**
   * 导出结束或舞台销毁时释放场景缓存与独立 WebGL 上下文。
   */
  public dispose(): void {
    this.clearScene();
    this.environment?.dispose();
    this.environment = null;
    this.pmrem.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
