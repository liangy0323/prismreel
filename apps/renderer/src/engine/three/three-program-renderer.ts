import type * as Three from 'three';

import { CUSTOM_3D_PROGRAM_LIMITS, validateCustom3DGlsl, validateCustom3DProgram } from '@prismreel/shared';
import type {
  Custom3DEnvPreset,
  Custom3DProgramSpec,
  Custom3DTrialDiagnostics,
  MusicVisualScene,
  ThemePalette,
  ThreeSandboxBinaryChunk,
  ThreeSandboxFrameCommands,
  ThreeSandboxFrameInput,
  ThreeSandboxSceneIR,
} from '@prismreel/shared';

import type { ShaderAudioSample } from '@/types';

import { requestThreeSandbox } from './three-sandbox-client';

const ENV_PRESET_COLORS: Record<Custom3DEnvPreset, readonly [string, string, string]> = {
  'warm-vinyl': ['#ffc78d', '#95bafe', '#6e4133'],
  'cool-neon': ['#85dfff', '#b096ff', '#233a78'],
  'obsidian-gold': ['#ffd38c', '#cae1ff', '#5a3d19'],
  'soft-dusk': ['#ffd4c8', '#afbbff', '#473e67'],
};

let nextSessionCounter = 1;

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const isFiniteVec3 = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && isFiniteNumber(v[0]) && isFiniteNumber(v[1]) && isFiniteNumber(v[2]);

const toScalarParams = (program: Custom3DProgramSpec): Record<string, number | string | boolean> => {
  const out: Record<string, number | string | boolean> = {};
  for (const [k, def] of Object.entries(program.parameters)) {
    out[k] = def.value;
  }
  return out;
};

const extractBinaryMap = (binaries?: ThreeSandboxBinaryChunk[]): Map<number, ThreeSandboxBinaryChunk> => {
  const map = new Map<number, ThreeSandboxBinaryChunk>();
  if (!binaries) return map;
  for (const chunk of binaries) {
    map.set(chunk.id, chunk);
  }
  return map;
};

const bytesToFloat32Array = (bytes: Uint8Array): Float32Array => {
  const copy = bytes.slice();
  return new Float32Array(copy.buffer);
};

const bytesToUint32Array = (bytes: Uint8Array): Uint32Array => {
  const copy = bytes.slice();
  return new Uint32Array(copy.buffer);
};

const bytesToUint16Array = (bytes: Uint8Array): Uint16Array => {
  const copy = bytes.slice();
  return new Uint16Array(copy.buffer);
};

const computeFrameMetrics = (pixels: Uint8Array): { meanLuma: number; nonDarkRatio: number } => {
  const count = pixels.length / 4;
  if (count <= 0) return { meanLuma: 0, nonDarkRatio: 0 };
  let lumaSum = 0;
  let nonDark = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const l = 0.2126 * pixels[i]! + 0.7152 * pixels[i + 1]! + 0.0722 * pixels[i + 2]!;
    lumaSum += l;
    if (l > 12) nonDark += 1;
  }
  return {
    meanLuma: Number((lumaSum / count).toFixed(2)),
    nonDarkRatio: Number((nonDark / count).toFixed(4)),
  };
};

const maxPixelChannelDiff = (a: Uint8Array, b: Uint8Array): number => {
  const len = Math.min(a.length, b.length);
  let maxD = 0;
  for (let i = 0; i < len; i += 1) {
    const d = Math.abs(a[i]! - b[i]!);
    if (d > maxD) maxD = d;
  }
  return maxD;
};

/**
 * 程序化开放 3D 舞台的可信 Three.js 宿主渲染器（纯 TS，零 Vue / Pinia / Electron 依赖）。
 *
 * 职责：
 * 1. 通过隔离 QuickJS-NG 沙箱执行 `build(api)` 与逐帧 `update(frame)`；
 * 2. 在上传 GPU 前严格校验 GLSL、独立几何三角形上限、单帧提交三角形上限、Draw Calls 与受控纹理槽；
 * 3. 提供独立的三帧 + 回跳确定性试绘探针（`runTrialProbe`）并输出客观诊断数据。
 */
export class ThreeProgramRenderer {
  private readonly sessionId: string;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: Three.WebGLRenderer;
  private readonly scene: Three.Scene;
  private readonly camera: Three.PerspectiveCamera;
  private readonly pmrem: Three.PMREMGenerator;

  private readonly geometries = new Map<string, Three.BufferGeometry>();
  private readonly materials = new Map<string, Three.Material>();
  private readonly textures = new Map<string, Three.Texture>();
  private readonly nodes = new Map<string, Three.Object3D>();
  private readonly lights = new Map<string, Three.Light>();

  private envTarget: Three.WebGLRenderTarget | null = null;
  private loadedProgram: Custom3DProgramSpec | null = null;
  private loadedDigest = '';
  private loadedSlotKey = '';
  private hasUpdateHook = false;
  private baseCameraPosition: [number, number, number] = [0, 1.5, 5.5];
  private baseCameraLookAt: [number, number, number] = [0, 0, 0];
  private baseCameraFov = 40;
  private uniqueTriangles = 0;
  private lastBuildMs = 0;
  private isDisposed = false;

  public constructor(
    private readonly three: typeof Three,
    sessionPrefix = 'prog'
  ) {
    this.sessionId = `${sessionPrefix}-${nextSessionCounter++}`;
    this.canvas = document.createElement('canvas');
    this.renderer = new three.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = three.SRGBColorSpace;
    this.renderer.toneMapping = three.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = three.PCFShadowMap;
    this.scene = new three.Scene();
    this.camera = new three.PerspectiveCamera(40, 16 / 9, 0.03, 240);
    this.pmrem = new three.PMREMGenerator(this.renderer);
  }

  public get currentDigest(): string {
    return this.loadedDigest;
  }

  private clearSceneResources(): void {
    this.scene.clear();
    this.scene.background = null;
    this.scene.fog = null;
    this.scene.environment = null;
    if (this.envTarget) {
      this.envTarget.dispose();
      this.envTarget = null;
    }
    for (const geo of this.geometries.values()) geo.dispose();
    for (const mat of this.materials.values()) mat.dispose();
    for (const tex of this.textures.values()) tex.dispose();
    this.geometries.clear();
    this.materials.clear();
    this.textures.clear();
    this.nodes.clear();
    this.lights.clear();
    this.uniqueTriangles = 0;
  }

  private buildEnvTarget(preset: Custom3DEnvPreset): Three.WebGLRenderTarget {
    const three = this.three;
    const [top, mid, bot] = ENV_PRESET_COLORS[preset];
    const room = new three.Scene();
    room.background = new three.Color(bot);
    const panelGeo = new three.PlaneGeometry(8, 8);
    const addPanel = (color: string, pos: [number, number, number], look: [number, number, number]) => {
      const m = new three.Mesh(panelGeo, new three.MeshBasicMaterial({ color, side: three.DoubleSide }));
      m.position.set(pos[0], pos[1], pos[2]);
      m.lookAt(look[0], look[1], look[2]);
      room.add(m);
    };
    addPanel(top, [0, 6, 0], [0, 0, 0]);
    addPanel(mid, [6, 2, 4], [0, 0, 0]);
    addPanel(mid, [-6, 2, -4], [0, 0, 0]);
    const target = this.pmrem.fromScene(room, 0.04);
    panelGeo.dispose();
    for (const obj of room.children) {
      if (obj instanceof three.Mesh) {
        (obj.material as Three.Material).dispose();
      }
    }
    return target;
  }

  private parseSide(raw: unknown): Three.Side {
    if (raw === 'back') return this.three.BackSide;
    if (raw === 'double') return this.three.DoubleSide;
    return this.three.FrontSide;
  }

  private parseBlending(raw: unknown): Three.Blending {
    if (raw === 'additive') return this.three.AdditiveBlending;
    if (raw === 'subtractive') return this.three.SubtractiveBlending;
    if (raw === 'multiply') return this.three.MultiplyBlending;
    return this.three.NormalBlending;
  }

  private parseWrap(raw: unknown): Three.Wrapping {
    if (raw === 'clamp') return this.three.ClampToEdgeWrapping;
    if (raw === 'mirror') return this.three.MirroredRepeatWrapping;
    return this.three.RepeatWrapping;
  }

  private assembleSceneFromIR(
    ir: ThreeSandboxSceneIR,
    binaries: ThreeSandboxBinaryChunk[] | undefined,
    program: Custom3DProgramSpec,
    slotImages?: Record<string, TexImageSource | null>
  ): void {
    const three = this.three;
    this.clearSceneResources();
    const binMap = extractBinaryMap(binaries);

    if (ir.geometries.length > CUSTOM_3D_PROGRAM_LIMITS.maxGeometries) {
      throw new Error(`几何体数量 ${ir.geometries.length} 超过上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxGeometries}。`);
    }
    if (ir.materials.length > CUSTOM_3D_PROGRAM_LIMITS.maxMaterials) {
      throw new Error(`材质数量 ${ir.materials.length} 超过上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxMaterials}。`);
    }
    if (ir.nodes.length > CUSTOM_3D_PROGRAM_LIMITS.maxNodes) {
      throw new Error(`场景节点数量 ${ir.nodes.length} 超过上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxNodes}。`);
    }
    if (ir.lights.length > CUSTOM_3D_PROGRAM_LIMITS.maxLights) {
      throw new Error(`灯光数量 ${ir.lights.length} 超过上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxLights}。`);
    }
    if (ir.textures.length > CUSTOM_3D_PROGRAM_LIMITS.maxTextures) {
      throw new Error(`纹理数量 ${ir.textures.length} 超过上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxTextures}。`);
    }

    // 1. 纹理装配（程序化 DataTexture 或受控槽位纹理）
    for (const tSpec of ir.textures) {
      if (tSpec.kind === 'slot') {
        const slot = tSpec.slot ?? '';
        if (!(slot in program.textureSlots)) {
          throw new Error(`纹理槽位「${slot}」未在作品 textureSlots 中登记。`);
        }
        const source = slotImages?.[slot];
        if (!source) {
          throw new Error(`纹理槽位「${slot}」对应的受控素材（${program.textureSlots[slot]}）缺失或未解码。`);
        }
        const tex = new three.Texture(source);
        tex.colorSpace = three.SRGBColorSpace;
        tex.wrapS = three.ClampToEdgeWrapping;
        tex.wrapT = three.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        this.textures.set(tSpec.id, tex);
        continue;
      }

      const w = Math.floor(Number(tSpec.width ?? 0));
      const h = Math.floor(Number(tSpec.height ?? 0));
      if (
        w < 1 ||
        h < 1 ||
        w > CUSTOM_3D_PROGRAM_LIMITS.maxProceduralTextureEdge ||
        h > CUSTOM_3D_PROGRAM_LIMITS.maxProceduralTextureEdge
      ) {
        throw new Error(
          `程序纹理尺寸 ${w}×${h} 超出上限（最长边 ${CUSTOM_3D_PROGRAM_LIMITS.maxProceduralTextureEdge}px）。`
        );
      }
      const chunk = tSpec.binId !== undefined ? binMap.get(tSpec.binId) : undefined;
      if (!chunk) throw new Error(`程序纹理「${tSpec.id}」缺少像素字节缓冲。`);
      const format = tSpec.format === 'red' ? three.RedFormat : three.RGBAFormat;
      const expectedLen = w * h * (tSpec.format === 'red' ? 1 : 4);
      if (chunk.bytes.byteLength !== expectedLen) {
        throw new Error(`程序纹理「${tSpec.id}」字节数不匹配（期望 ${expectedLen}，收到 ${chunk.bytes.byteLength}）。`);
      }
      const dataTex = new three.DataTexture(chunk.bytes.slice(), w, h, format);
      dataTex.wrapS = this.parseWrap(tSpec.wrap);
      dataTex.wrapT = this.parseWrap(tSpec.wrap);
      dataTex.magFilter = tSpec.filter === 'nearest' ? three.NearestFilter : three.LinearFilter;
      dataTex.minFilter = tSpec.filter === 'nearest' ? three.NearestFilter : three.LinearFilter;
      dataTex.needsUpdate = true;
      this.textures.set(tSpec.id, dataTex);
    }

    // 2. 几何体装配与独立三角形存储上限校验
    let totalUniqueTris = 0;
    const countGeoTris = (geo: Three.BufferGeometry): number => {
      if (geo.index) return Math.floor(geo.index.count / 3);
      const pos = geo.getAttribute('position');
      return pos ? Math.floor(pos.count / 3) : 0;
    };

    for (const gSpec of ir.geometries) {
      let geo: Three.BufferGeometry;
      const o = gSpec.opts ?? {};
      const num = (key: string, fallback: number, min: number, max: number): number => {
        const v = o[key];
        return isFiniteNumber(v) ? Math.max(min, Math.min(max, v)) : fallback;
      };

      if (gSpec.kind === 'buffer') {
        geo = new three.BufferGeometry();
        for (const [attrName, attr] of Object.entries(gSpec.attributes ?? {})) {
          const chunk = binMap.get(attr.binId);
          if (!chunk) throw new Error(`几何「${gSpec.id}」缺少属性「${attrName}」缓冲区。`);
          const arr =
            attr.type === 'u32'
              ? bytesToUint32Array(chunk.bytes)
              : attr.type === 'u16'
                ? bytesToUint16Array(chunk.bytes)
                : attr.type === 'u8'
                  ? chunk.bytes.slice()
                  : bytesToFloat32Array(chunk.bytes);
          if (arr instanceof Float32Array) {
            for (let i = 0; i < arr.length; i += 1) {
              if (!Number.isFinite(arr[i]!)) {
                throw new Error(`几何「${gSpec.id}」属性「${attrName}」包含 NaN 或无穷大。`);
              }
            }
          }
          geo.setAttribute(attrName, new three.BufferAttribute(arr, Math.max(1, Math.min(4, attr.itemSize || 3))));
        }
        if (gSpec.index) {
          const chunk = binMap.get(gSpec.index.binId);
          if (!chunk) throw new Error(`几何「${gSpec.id}」缺少索引缓冲区。`);
          const idx = gSpec.index.type === 'u16' ? bytesToUint16Array(chunk.bytes) : bytesToUint32Array(chunk.bytes);
          geo.setIndex(new three.BufferAttribute(idx, 1));
        }
        if (!geo.getAttribute('normal') && geo.getAttribute('position')) {
          geo.computeVertexNormals();
        }
      } else if (gSpec.kind === 'box') {
        geo = new three.BoxGeometry(
          num('width', 1, 0.005, 100),
          num('height', 1, 0.005, 100),
          num('depth', 1, 0.005, 100),
          Math.round(num('widthSegments', 1, 1, 64)),
          Math.round(num('heightSegments', 1, 1, 64)),
          Math.round(num('depthSegments', 1, 1, 64))
        );
      } else if (gSpec.kind === 'sphere') {
        geo = new three.SphereGeometry(
          num('radius', 1, 0.005, 100),
          Math.round(num('widthSegments', 32, 4, 160)),
          Math.round(num('heightSegments', 24, 3, 128))
        );
      } else if (gSpec.kind === 'cylinder') {
        geo = new three.CylinderGeometry(
          num('radiusTop', 1, 0, 100),
          num('radiusBottom', 1, 0, 100),
          num('height', 1, 0.005, 100),
          Math.round(num('radialSegments', 32, 3, 160)),
          Math.round(num('heightSegments', 1, 1, 64)),
          Boolean(o.openEnded)
        );
      } else if (gSpec.kind === 'cone') {
        geo = new three.ConeGeometry(
          num('radius', 1, 0.005, 100),
          num('height', 1, 0.005, 100),
          Math.round(num('radialSegments', 32, 3, 160))
        );
      } else if (gSpec.kind === 'torus') {
        geo = new three.TorusGeometry(
          num('radius', 1, 0.01, 100),
          num('tube', 0.25, 0.005, 50),
          Math.round(num('radialSegments', 16, 3, 96)),
          Math.round(num('tubularSegments', 64, 4, 256))
        );
      } else if (gSpec.kind === 'plane') {
        geo = new three.PlaneGeometry(
          num('width', 2, 0.005, 200),
          num('height', 2, 0.005, 200),
          Math.round(num('widthSegments', 1, 1, 160)),
          Math.round(num('heightSegments', 1, 1, 160))
        );
      } else if (gSpec.kind === 'ring') {
        geo = new three.RingGeometry(
          num('innerRadius', 0.5, 0, 100),
          num('outerRadius', 1, 0.01, 100),
          Math.round(num('thetaSegments', 48, 3, 160))
        );
      } else if (gSpec.kind === 'icosahedron') {
        geo = new three.IcosahedronGeometry(num('radius', 1, 0.005, 100), Math.round(num('detail', 0, 0, 5)));
      } else if (gSpec.kind === 'octahedron') {
        geo = new three.OctahedronGeometry(num('radius', 1, 0.005, 100), Math.round(num('detail', 0, 0, 5)));
      } else if (gSpec.kind === 'lathe') {
        const ptsRaw = Array.isArray(o.points) ? o.points : [];
        const pts = ptsRaw
          .filter((p): p is [number, number] => Array.isArray(p) && isFiniteNumber(p[0]) && isFiniteNumber(p[1]))
          .slice(0, 256)
          .map((p) => new three.Vector2(p[0], p[1]));
        if (pts.length < 2) throw new Error(`LatheGeometry「${gSpec.id}」至少需要 2 个二维轮廓点。`);
        geo = new three.LatheGeometry(
          pts,
          Math.round(num('segments', 32, 4, 160)),
          num('phiStart', 0, 0, Math.PI * 2),
          num('phiLength', Math.PI * 2, 0.05, Math.PI * 2)
        );
      } else if (gSpec.kind === 'tube') {
        const ptsRaw = Array.isArray(o.points) ? o.points : [];
        const pts = ptsRaw
          .filter(isFiniteVec3)
          .slice(0, 256)
          .map((p) => new three.Vector3(p[0], p[1], p[2]));
        if (pts.length < 2) throw new Error(`TubeGeometry「${gSpec.id}」至少需要 2 个三维路径点。`);
        const curve = new three.CatmullRomCurve3(pts, Boolean(o.closed));
        geo = new three.TubeGeometry(
          curve,
          Math.round(num('tubularSegments', 48, 4, 256)),
          num('radius', 0.08, 0.002, 20),
          Math.round(num('radialSegments', 12, 3, 64)),
          Boolean(o.closed)
        );
      } else {
        // extrude
        const ptsRaw = Array.isArray(o.shape) ? o.shape : [];
        const pts = ptsRaw
          .filter((p): p is [number, number] => Array.isArray(p) && isFiniteNumber(p[0]) && isFiniteNumber(p[1]))
          .slice(0, 256)
          .map((p) => new three.Vector2(p[0], p[1]));
        if (pts.length < 3) throw new Error(`ExtrudeGeometry「${gSpec.id}」至少需要 3 个二维轮廓点。`);
        const shape = new three.Shape(pts);
        geo = new three.ExtrudeGeometry(shape, {
          depth: num('depth', 0.4, 0.005, 50),
          bevelEnabled: o.bevelEnabled !== false,
          bevelThickness: num('bevelThickness', 0.04, 0, 10),
          bevelSize: num('bevelSize', 0.03, 0, 10),
          bevelSegments: Math.round(num('bevelSegments', 3, 1, 12)),
        });
      }

      totalUniqueTris += countGeoTris(geo);
      if (totalUniqueTris > CUSTOM_3D_PROGRAM_LIMITS.maxUniqueTriangles) {
        geo.dispose();
        throw new Error(
          `独立几何三角形总数 ${totalUniqueTris} 超过预算上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxUniqueTriangles}。`
        );
      }
      this.geometries.set(gSpec.id, geo);
    }
    this.uniqueTriangles = totalUniqueTris;

    // 3. 材质装配（严格前置校验自定义顶点/片元 GLSL）
    const resolveTex = (id: unknown): Three.Texture | null =>
      typeof id === 'string' ? (this.textures.get(id) ?? null) : null;

    for (const mSpec of ir.materials) {
      const o = mSpec.opts ?? {};
      let mat: Three.Material;
      if (mSpec.kind === 'shader') {
        const vSrc = typeof o.vertexShader === 'string' ? o.vertexShader : '';
        const fSrc = typeof o.fragmentShader === 'string' ? o.fragmentShader : '';
        const vErr = validateCustom3DGlsl(vSrc, 'vertex');
        if (vErr) throw new Error(`材质「${mSpec.id}」顶点着色器被拦截：${vErr}`);
        const fErr = validateCustom3DGlsl(fSrc, 'fragment');
        if (fErr) throw new Error(`材质「${mSpec.id}」片元着色器被拦截：${fErr}`);

        const uniforms: Record<string, Three.IUniform> = {};
        if (o.uniforms && typeof o.uniforms === 'object' && !Array.isArray(o.uniforms)) {
          for (const [uKey, uVal] of Object.entries(o.uniforms as Record<string, unknown>)) {
            if (typeof uVal === 'string' && this.textures.has(uVal)) {
              uniforms[uKey] = { value: this.textures.get(uVal)! };
            } else if (typeof uVal === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(uVal)) {
              uniforms[uKey] = { value: new three.Color(uVal) };
            } else if (Array.isArray(uVal) && uVal.length === 2 && isFiniteNumber(uVal[0]) && isFiniteNumber(uVal[1])) {
              uniforms[uKey] = { value: new three.Vector2(uVal[0], uVal[1]) };
            } else if (isFiniteVec3(uVal)) {
              uniforms[uKey] = { value: new three.Vector3(uVal[0], uVal[1], uVal[2]) };
            } else if (Array.isArray(uVal) && uVal.length === 4 && uVal.every((n) => isFiniteNumber(n))) {
              uniforms[uKey] = { value: new three.Vector4(uVal[0], uVal[1], uVal[2], uVal[3]) };
            } else if (isFiniteNumber(uVal)) {
              uniforms[uKey] = { value: uVal };
            }
          }
        }
        mat = new three.ShaderMaterial({
          vertexShader: vSrc,
          fragmentShader: fSrc,
          uniforms,
          side: this.parseSide(o.side),
          transparent: Boolean(o.transparent),
          depthTest: o.depthTest !== false,
          depthWrite: o.depthWrite !== false,
          blending: this.parseBlending(o.blending),
          wireframe: Boolean(o.wireframe),
        });
      } else if (mSpec.kind === 'physical') {
        mat = new three.MeshPhysicalMaterial({
          color: typeof o.color === 'string' ? o.color : '#ffffff',
          map: resolveTex(o.map),
          roughnessMap: resolveTex(o.roughnessMap),
          normalMap: resolveTex(o.normalMap),
          roughness: isFiniteNumber(o.roughness) ? Math.max(0, Math.min(1, o.roughness)) : 0.25,
          metalness: isFiniteNumber(o.metalness) ? Math.max(0, Math.min(1, o.metalness)) : 0.1,
          transmission: isFiniteNumber(o.transmission) ? Math.max(0, Math.min(1, o.transmission)) : 0,
          thickness: isFiniteNumber(o.thickness) ? Math.max(0, Math.min(10, o.thickness)) : 0.5,
          ior: isFiniteNumber(o.ior) ? Math.max(1, Math.min(2.333, o.ior)) : 1.5,
          clearcoat: isFiniteNumber(o.clearcoat) ? Math.max(0, Math.min(1, o.clearcoat)) : 0,
          clearcoatRoughness: isFiniteNumber(o.clearcoatRoughness)
            ? Math.max(0, Math.min(1, o.clearcoatRoughness))
            : 0.1,
          iridescence: isFiniteNumber(o.iridescence) ? Math.max(0, Math.min(1, o.iridescence)) : 0,
          emissive: typeof o.emissive === 'string' ? o.emissive : '#000000',
          emissiveIntensity: isFiniteNumber(o.emissiveIntensity) ? Math.max(0, Math.min(10, o.emissiveIntensity)) : 0,
          opacity: isFiniteNumber(o.opacity) ? Math.max(0, Math.min(1, o.opacity)) : 1,
          transparent: Boolean(o.transparent),
          depthWrite: o.depthWrite !== false,
          side: this.parseSide(o.side),
          wireframe: Boolean(o.wireframe),
        });
      } else if (mSpec.kind === 'points') {
        mat = new three.PointsMaterial({
          color: typeof o.color === 'string' ? o.color : '#ffffff',
          map: resolveTex(o.map),
          size: isFiniteNumber(o.size) ? Math.max(0.002, Math.min(10, o.size)) : 0.05,
          opacity: isFiniteNumber(o.opacity) ? Math.max(0, Math.min(1, o.opacity)) : 1,
          transparent: o.transparent !== false,
          blending: this.parseBlending(o.blending),
          depthWrite: Boolean(o.depthWrite),
          vertexColors: Boolean(o.vertexColors),
        });
      } else if (mSpec.kind === 'line') {
        mat = new three.LineBasicMaterial({
          color: typeof o.color === 'string' ? o.color : '#ffffff',
          opacity: isFiniteNumber(o.opacity) ? Math.max(0, Math.min(1, o.opacity)) : 1,
          transparent: Boolean(o.transparent),
          blending: this.parseBlending(o.blending),
          vertexColors: Boolean(o.vertexColors),
        });
      } else {
        mat = new three.MeshStandardMaterial({
          color: typeof o.color === 'string' ? o.color : '#ffffff',
          map: resolveTex(o.map),
          roughnessMap: resolveTex(o.roughnessMap),
          normalMap: resolveTex(o.normalMap),
          emissiveMap: resolveTex(o.emissiveMap),
          roughness: isFiniteNumber(o.roughness) ? Math.max(0, Math.min(1, o.roughness)) : 0.45,
          metalness: isFiniteNumber(o.metalness) ? Math.max(0, Math.min(1, o.metalness)) : 0.1,
          emissive: typeof o.emissive === 'string' ? o.emissive : '#000000',
          emissiveIntensity: isFiniteNumber(o.emissiveIntensity) ? Math.max(0, Math.min(10, o.emissiveIntensity)) : 0,
          opacity: isFiniteNumber(o.opacity) ? Math.max(0, Math.min(1, o.opacity)) : 1,
          transparent: Boolean(o.transparent),
          depthWrite: o.depthWrite !== false,
          side: this.parseSide(o.side),
          wireframe: Boolean(o.wireframe),
          vertexColors: Boolean(o.vertexColors),
        });
      }
      this.materials.set(mSpec.id, mat);
    }

    // 4. 场景图节点装配
    for (const nSpec of ir.nodes) {
      let obj: Three.Object3D;
      if (nSpec.kind === 'group') {
        obj = new three.Group();
      } else if (nSpec.kind === 'instanced') {
        const geo = nSpec.geometry ? this.geometries.get(nSpec.geometry) : undefined;
        const mat = nSpec.material ? this.materials.get(nSpec.material) : undefined;
        if (!geo || !mat) throw new Error(`实例节点「${nSpec.id}」缺少有效几何或材质引用。`);
        const count = Math.floor(Number(nSpec.count ?? 0));
        if (count < 1 || count > CUSTOM_3D_PROGRAM_LIMITS.maxInstancesPerMesh) {
          throw new Error(
            `实例节点「${nSpec.id}」数量 ${count} 超出上限（1~${CUSTOM_3D_PROGRAM_LIMITS.maxInstancesPerMesh}）。`
          );
        }
        const inst = new three.InstancedMesh(geo, mat, count);
        inst.castShadow = Boolean(nSpec.castShadow);
        inst.receiveShadow = Boolean(nSpec.receiveShadow);
        obj = inst;
      } else if (nSpec.kind === 'points') {
        const geo = nSpec.geometry ? this.geometries.get(nSpec.geometry) : undefined;
        const mat = nSpec.material ? this.materials.get(nSpec.material) : undefined;
        if (!geo || !mat) throw new Error(`点云节点「${nSpec.id}」缺少有效几何或材质引用。`);
        obj = new three.Points(geo, mat);
      } else if (nSpec.kind === 'line') {
        const geo = nSpec.geometry ? this.geometries.get(nSpec.geometry) : undefined;
        const mat = nSpec.material ? this.materials.get(nSpec.material) : undefined;
        if (!geo || !mat) throw new Error(`线段节点「${nSpec.id}」缺少有效几何或材质引用。`);
        obj = new three.LineSegments(geo, mat);
      } else {
        const geo = nSpec.geometry ? this.geometries.get(nSpec.geometry) : undefined;
        const mat = nSpec.material ? this.materials.get(nSpec.material) : undefined;
        if (!geo || !mat) throw new Error(`网格节点「${nSpec.id}」缺少有效几何或材质引用。`);
        const mesh = new three.Mesh(geo, mat);
        mesh.castShadow = Boolean(nSpec.castShadow);
        mesh.receiveShadow = Boolean(nSpec.receiveShadow);
        obj = mesh;
      }

      if (isFiniteVec3(nSpec.position)) obj.position.set(nSpec.position[0], nSpec.position[1], nSpec.position[2]);
      if (isFiniteVec3(nSpec.rotation)) obj.rotation.set(nSpec.rotation[0], nSpec.rotation[1], nSpec.rotation[2]);
      if (isFiniteVec3(nSpec.scale)) obj.scale.set(nSpec.scale[0], nSpec.scale[1], nSpec.scale[2]);
      if (isFiniteNumber(nSpec.renderOrder)) obj.renderOrder = nSpec.renderOrder;
      if (nSpec.visible === false) obj.visible = false;
      obj.frustumCulled = false;
      this.nodes.set(nSpec.id, obj);
    }

    for (const nSpec of ir.nodes) {
      const obj = this.nodes.get(nSpec.id);
      if (!obj) continue;
      const parent = nSpec.parent && nSpec.parent !== nSpec.id ? this.nodes.get(nSpec.parent) : undefined;
      (parent ?? this.scene).add(obj);
    }

    // 5. 灯光装配（最多 2 盏投影）
    let shadowCount = 0;
    for (const lSpec of ir.lights) {
      let light: Three.Light;
      const color = typeof lSpec.color === 'string' ? lSpec.color : '#ffffff';
      const intensity = isFiniteNumber(lSpec.intensity) ? Math.max(0, Math.min(40, lSpec.intensity)) : 1;
      if (lSpec.type === 'ambient') {
        light = new three.AmbientLight(color, intensity);
      } else if (lSpec.type === 'hemisphere') {
        light = new three.HemisphereLight(
          color,
          typeof lSpec.groundColor === 'string' ? lSpec.groundColor : '#1a1a24',
          intensity
        );
      } else if (lSpec.type === 'point') {
        light = new three.PointLight(
          color,
          intensity,
          isFiniteNumber(lSpec.distance) ? Math.max(0, Math.min(200, lSpec.distance)) : 30
        );
      } else if (lSpec.type === 'spot') {
        const spot = new three.SpotLight(
          color,
          intensity,
          isFiniteNumber(lSpec.distance) ? Math.max(0, Math.min(200, lSpec.distance)) : 40,
          isFiniteNumber(lSpec.angle) ? Math.max(0.05, Math.min(Math.PI / 2, lSpec.angle)) : Math.PI / 4,
          isFiniteNumber(lSpec.penumbra) ? Math.max(0, Math.min(1, lSpec.penumbra)) : 0.4
        );
        if (isFiniteVec3(lSpec.target)) {
          spot.target.position.set(lSpec.target[0], lSpec.target[1], lSpec.target[2]);
          this.scene.add(spot.target);
        }
        light = spot;
      } else {
        const dir = new three.DirectionalLight(color, intensity);
        if (isFiniteVec3(lSpec.target)) {
          dir.target.position.set(lSpec.target[0], lSpec.target[1], lSpec.target[2]);
          this.scene.add(dir.target);
        }
        light = dir;
      }
      if (isFiniteVec3(lSpec.position)) light.position.set(lSpec.position[0], lSpec.position[1], lSpec.position[2]);
      if (lSpec.castShadow && shadowCount < 2 && 'castShadow' in light) {
        light.castShadow = true;
        shadowCount += 1;
      }
      this.lights.set(lSpec.id, light);
      this.scene.add(light);
    }

    // 6. 背景、雾效、反射环境与基础相机
    if (typeof ir.environment?.background === 'string') {
      this.scene.background = new three.Color(ir.environment.background);
    }
    if (ir.environment?.envPreset && ir.environment.envPreset in ENV_PRESET_COLORS) {
      this.envTarget = this.buildEnvTarget(ir.environment.envPreset);
      this.scene.environment = this.envTarget.texture;
    }
    if (typeof ir.environment?.fogColor === 'string') {
      if (isFiniteNumber(ir.environment.fogDensity) && ir.environment.fogDensity > 0) {
        this.scene.fog = new three.FogExp2(ir.environment.fogColor, Math.min(1, ir.environment.fogDensity));
      } else {
        const near = isFiniteNumber(ir.environment.fogNear) ? ir.environment.fogNear : 4;
        const far = isFiniteNumber(ir.environment.fogFar) ? Math.max(near + 0.5, ir.environment.fogFar) : 28;
        this.scene.fog = new three.Fog(ir.environment.fogColor, near, far);
      }
    }

    this.baseCameraPosition = isFiniteVec3(ir.camera?.position) ? [...ir.camera.position] : [0, 1.5, 5.5];
    this.baseCameraLookAt = isFiniteVec3(ir.camera?.lookAt) ? [...ir.camera.lookAt] : [0, 0, 0];
    this.baseCameraFov = isFiniteNumber(ir.camera?.fov) ? Math.max(12, Math.min(100, ir.camera.fov)) : 40;
    this.camera.near = isFiniteNumber(ir.camera?.near) ? Math.max(0.01, ir.camera.near) : 0.03;
    this.camera.far = isFiniteNumber(ir.camera?.far) ? Math.max(this.camera.near + 1, ir.camera.far) : 240;
    this.camera.fov = this.baseCameraFov;
    this.camera.position.set(this.baseCameraPosition[0], this.baseCameraPosition[1], this.baseCameraPosition[2]);
    this.camera.lookAt(this.baseCameraLookAt[0], this.baseCameraLookAt[1], this.baseCameraLookAt[2]);
    this.camera.updateProjectionMatrix();
  }

  /**
   * 准备（或在内容变化时重建）程序化 3D 作品的隔离沙箱会话与可信 Three.js 场景。
   */
  public async prepareProgram(
    program: Custom3DProgramSpec,
    palette: ThemePalette,
    slotImages?: Record<string, TexImageSource | null>
  ): Promise<void> {
    if (this.isDisposed) throw new Error('3D 渲染宿主已释放。');
    const validated = validateCustom3DProgram(program);
    if (!validated.program) {
      throw new Error(`程序化 3D 作品校验失败：${validated.diagnostics.join('；')}`);
    }
    const safeProgram = validated.program;
    const slotKey = Object.entries(safeProgram.textureSlots)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([slot, assetId]) => `${slot}:${assetId}:${slotImages?.[slot] ? 'ok' : 'none'}`)
      .join('|');

    if (this.loadedDigest === safeProgram.digest && this.loadedSlotKey === slotKey) {
      return;
    }

    const t0 = performance.now();
    const res = await requestThreeSandbox(
      {
        type: 'build',
        sessionId: this.sessionId,
        code: safeProgram.code,
        seed: safeProgram.seed,
        params: toScalarParams(safeProgram),
        allowedTextureSlots: Object.keys(safeProgram.textureSlots),
        palette,
      },
      CUSTOM_3D_PROGRAM_LIMITS.buildTimeoutMs + 2_500
    );
    if (this.isDisposed) return;
    if (!res.ok || !res.sceneIR) {
      throw new Error(res.error ?? '隔离沙箱未能返回有效的 3D 场景结构。');
    }

    try {
      this.assembleSceneFromIR(res.sceneIR, res.binaries, safeProgram, slotImages);
    } catch (error) {
      this.clearSceneResources();
      this.loadedProgram = null;
      this.loadedDigest = '';
      this.loadedSlotKey = '';
      throw error;
    }

    this.loadedProgram = safeProgram;
    this.loadedDigest = safeProgram.digest;
    this.loadedSlotKey = slotKey;
    this.hasUpdateHook = Boolean(res.hasUpdate);
    this.lastBuildMs = Number((performance.now() - t0).toFixed(2));
  }

  private applyFrameCommands(
    commands: ThreeSandboxFrameCommands,
    binaries: ThreeSandboxBinaryChunk[] | undefined,
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample
  ): void {
    const three = this.three;
    const binMap = extractBinaryMap(binaries);

    for (const [id, patch] of Object.entries(commands.transforms ?? {})) {
      const obj = this.nodes.get(id);
      if (!obj || !patch) continue;
      if (patch.position !== undefined) {
        if (!isFiniteVec3(patch.position)) throw new Error(`节点「${id}」位置包含非有限数值。`);
        obj.position.set(patch.position[0], patch.position[1], patch.position[2]);
      }
      if (patch.rotation !== undefined) {
        if (!isFiniteVec3(patch.rotation)) throw new Error(`节点「${id}」旋转包含非有限数值。`);
        obj.rotation.set(patch.rotation[0], patch.rotation[1], patch.rotation[2]);
      }
      if (patch.scale !== undefined) {
        if (!isFiniteVec3(patch.scale)) throw new Error(`节点「${id}」缩放包含非有限数值。`);
        obj.scale.set(patch.scale[0], patch.scale[1], patch.scale[2]);
      }
      if (typeof patch.visible === 'boolean') obj.visible = patch.visible;
    }

    for (const [matId, uPatch] of Object.entries(commands.uniforms ?? {})) {
      const mat = this.materials.get(matId);
      if (!(mat instanceof three.ShaderMaterial) || !uPatch) continue;
      for (const [uKey, uVal] of Object.entries(uPatch)) {
        const uniform = mat.uniforms[uKey];
        if (!uniform) continue;
        if (isFiniteNumber(uVal)) {
          uniform.value = uVal;
        } else if (
          uniform.value instanceof three.Vector2 &&
          Array.isArray(uVal) &&
          uVal.length === 2 &&
          isFiniteNumber(uVal[0]) &&
          isFiniteNumber(uVal[1])
        ) {
          uniform.value.set(uVal[0], uVal[1]);
        } else if (uniform.value instanceof three.Vector3 && isFiniteVec3(uVal)) {
          uniform.value.set(uVal[0], uVal[1], uVal[2]);
        } else if (uniform.value instanceof three.Color && typeof uVal === 'string') {
          uniform.value.set(uVal);
        } else if (
          uniform.value instanceof three.Vector4 &&
          Array.isArray(uVal) &&
          uVal.length === 4 &&
          uVal.every(isFiniteNumber)
        ) {
          uniform.value.set(uVal[0], uVal[1], uVal[2], uVal[3]);
        }
      }
    }

    for (const [matId, mPatch] of Object.entries(commands.materials ?? {})) {
      const mat = this.materials.get(matId);
      if (!mat || !mPatch) continue;
      if ('emissiveIntensity' in mat && isFiniteNumber(mPatch.emissiveIntensity)) {
        (mat as Three.MeshStandardMaterial).emissiveIntensity = Math.max(0, Math.min(10, mPatch.emissiveIntensity));
      }
      if ('opacity' in mat && isFiniteNumber(mPatch.opacity)) {
        mat.opacity = Math.max(0, Math.min(1, mPatch.opacity));
      }
      if ('color' in mat && typeof mPatch.color === 'string') {
        (mat as Three.MeshStandardMaterial).color.set(mPatch.color);
      }
      if ('emissive' in mat && typeof mPatch.emissive === 'string') {
        (mat as Three.MeshStandardMaterial).emissive.set(mPatch.emissive);
      }
    }

    for (const [lId, lPatch] of Object.entries(commands.lights ?? {})) {
      const light = this.lights.get(lId);
      if (!light || !lPatch) continue;
      if (isFiniteNumber(lPatch.intensity)) light.intensity = Math.max(0, Math.min(40, lPatch.intensity));
      if (typeof lPatch.color === 'string') light.color.set(lPatch.color);
      if (isFiniteVec3(lPatch.position)) light.position.set(lPatch.position[0], lPatch.position[1], lPatch.position[2]);
    }

    for (const [id, instRef] of Object.entries(commands.instances ?? {})) {
      const obj = this.nodes.get(id);
      const chunk = binMap.get(instRef.binId);
      if (!(obj instanceof three.InstancedMesh) || !chunk) continue;
      const f32 = bytesToFloat32Array(chunk.bytes);
      const copyLen = Math.min(f32.length, obj.instanceMatrix.array.length);
      for (let i = 0; i < copyLen; i += 1) {
        if (!Number.isFinite(f32[i]!)) throw new Error(`实例节点「${id}」变换矩阵含非有限值。`);
      }
      obj.instanceMatrix.array.set(f32.subarray(0, copyLen));
      obj.instanceMatrix.needsUpdate = true;
    }

    for (const [id, colRef] of Object.entries(commands.instanceColors ?? {})) {
      const obj = this.nodes.get(id);
      const chunk = binMap.get(colRef.binId);
      if (!(obj instanceof three.InstancedMesh) || !chunk) continue;
      const f32 = bytesToFloat32Array(chunk.bytes);
      const count = Math.min(obj.count, Math.floor(f32.length / 3));
      const tmp = new three.Color();
      for (let i = 0; i < count; i += 1) {
        tmp.setRGB(f32[i * 3]!, f32[i * 3 + 1]!, f32[i * 3 + 2]!);
        obj.setColorAt(i, tmp);
      }
      if (obj.instanceColor) obj.instanceColor.needsUpdate = true;
    }

    for (const upd of commands.geometryAttributes ?? []) {
      const geo = this.geometries.get(upd.geometryId);
      const chunk = binMap.get(upd.binId);
      if (!geo || !chunk) continue;
      const attr = geo.getAttribute(upd.attribute);
      if (!(attr instanceof three.BufferAttribute)) continue;
      const f32 = bytesToFloat32Array(chunk.bytes);
      const copyLen = Math.min(f32.length, attr.array.length);
      for (let i = 0; i < copyLen; i += 1) {
        if (!Number.isFinite(f32[i]!)) throw new Error(`几何「${upd.geometryId}」动态属性含非有限值。`);
      }
      (attr.array as Float32Array).set(f32.subarray(0, copyLen));
      attr.needsUpdate = true;
    }

    // 相机应用：script 模式由脚本逐帧驱动，host 模式在基础相机上应用宿主 camera3dPatch
    const cameraControl = this.loadedProgram?.cameraControl ?? 'host';
    let pos: [number, number, number] = [...this.baseCameraPosition];
    let look: [number, number, number] = [...this.baseCameraLookAt];
    let fov = this.baseCameraFov;

    if (cameraControl === 'script' && commands.camera) {
      if (isFiniteVec3(commands.camera.position)) pos = [...commands.camera.position];
      if (isFiniteVec3(commands.camera.lookAt)) look = [...commands.camera.lookAt];
      if (isFiniteNumber(commands.camera.fov)) fov = Math.max(12, Math.min(100, commands.camera.fov));
    } else if (cameraControl === 'host') {
      if (commands.camera) {
        if (isFiniteVec3(commands.camera.position)) pos = [...commands.camera.position];
        if (isFiniteVec3(commands.camera.lookAt)) look = [...commands.camera.lookAt];
        if (isFiniteNumber(commands.camera.fov)) fov = Math.max(12, Math.min(100, commands.camera.fov));
      }
      const patch = scene.camera3dPatch;
      if (patch) {
        if (isFiniteVec3(patch.position)) pos = [...patch.position];
        if (isFiniteVec3(patch.lookAt)) look = [...patch.lookAt];
        if (isFiniteNumber(patch.fov)) fov = Math.max(12, Math.min(100, patch.fov));
        const m = patch.motion;
        if (m) {
          const speedTime = timeSec * Math.max(0.1, scene.speed);
          if (m.orbitSpeed) {
            const dx = pos[0] - look[0];
            const dz = pos[2] - look[2];
            const radius = Math.hypot(dx, dz) + (m.orbitRadius ?? 0);
            const ang = Math.atan2(dz, dx) + speedTime * m.orbitSpeed;
            pos[0] = look[0] + Math.cos(ang) * radius;
            pos[2] = look[2] + Math.sin(ang) * radius;
          }
          if (m.swayAmp) {
            pos[1] += Math.sin(speedTime * (m.swayFreq ?? 0.35) * Math.PI * 2) * m.swayAmp;
          }
          if (m.panOffset) {
            pos[0] += audio.pan * m.panOffset;
          }
          if (m.beatZoom) {
            fov = Math.max(12, fov * (1 - audio.beat * m.beatZoom * Math.max(0.2, scene.intensity)));
          }
        }
      }
    }

    this.camera.fov = fov;
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.camera.lookAt(look[0], look[1], look[2]);
    this.camera.updateProjectionMatrix();
  }

  /**
   * 异步在隔离 QuickJS-NG 沙箱内求值当帧姿态与 Uniform，并将结果同步至可信 Three.js 场景。
   */
  public async prepareFrame(
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number
  ): Promise<void> {
    if (this.isDisposed || !this.loadedProgram) return;
    const speed = Math.max(0.1, scene.speed);
    const frameInput: ThreeSandboxFrameInput = {
      time: timeSec * speed,
      rawTime: timeSec,
      width: Math.max(1, width),
      height: Math.max(1, height),
      aspect: Math.max(0.1, width / Math.max(1, height)),
      speed,
      intensity: Math.max(0.1, scene.intensity),
      seed: this.loadedProgram.seed,
      palette: scene.palette,
      audio: {
        bass: audio.bass,
        mid: audio.mid,
        high: audio.high,
        beat: audio.beat,
        pan: audio.pan,
        spectrum: audio.spectrum ? Array.from(audio.spectrum) : new Array<number>(32).fill(0),
      },
      params: toScalarParams(this.loadedProgram),
    };

    if (!this.hasUpdateHook) {
      this.applyFrameCommands(
        {
          transforms: {},
          uniforms: {},
          materials: {},
          lights: {},
          instances: {},
          instanceColors: {},
          geometryAttributes: [],
          camera: null,
        },
        undefined,
        scene,
        timeSec,
        audio
      );
      return;
    }

    const res = await requestThreeSandbox(
      {
        type: 'update',
        sessionId: this.sessionId,
        frame: frameInput,
      },
      CUSTOM_3D_PROGRAM_LIMITS.frameTimeoutMs + 1_500
    );
    if (this.isDisposed) return;
    if (!res.ok || !res.commands) {
      throw new Error(res.error ?? '程序化 3D 单帧 update 执行失败。');
    }
    this.applyFrameCommands(res.commands, res.binaries, scene, timeSec, audio);
  }

  /**
   * 同步执行已准备好的 Three.js 场景 GPU 渲染，返回结果画布并核验单帧提交三角形与 Draw Calls 上限。
   */
  public renderPreparedSync(width: number, height: number): HTMLCanvasElement {
    if (this.isDisposed || !this.loadedProgram) {
      throw new Error('程序化 3D 场景尚未准备就绪。');
    }
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    if (this.canvas.width !== safeW || this.canvas.height !== safeH) {
      this.renderer.setSize(safeW, safeH, false);
    }
    const aspect = safeW / safeH;
    if (Math.abs(this.camera.aspect - aspect) > 1e-4) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
    const gl = this.renderer.getContext();
    if (gl.isContextLost()) {
      throw new Error('3D WebGL 上下文已丢失。');
    }
    if (this.renderer.info.render.triangles > CUSTOM_3D_PROGRAM_LIMITS.maxSubmittedTriangles) {
      throw new Error(
        `单帧提交三角形数 ${this.renderer.info.render.triangles} 超过预算上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxSubmittedTriangles}。`
      );
    }
    if (this.renderer.info.render.calls > CUSTOM_3D_PROGRAM_LIMITS.maxDrawCalls) {
      throw new Error(
        `单帧 Draw Calls（${this.renderer.info.render.calls}）超过预算上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxDrawCalls}。`
      );
    }
    return this.canvas;
  }

  /**
   * 执行三帧 + 回跳（`0.5s -> 2.5s -> 0.5s`，按有效片段限幅）与乱序确定性试绘探针：
   * - 硬拒绝：契约错误、未授权纹理、GLSL 拦截或编译失败、预算超限、非有限矩阵、可重复状态漂移（回跳差 > 2）；
   * - 客观提示：全暗/极暗/静态帧不自动判死刑，而是补采并把真实亮度/非暗占比/变化量汇报给模型。
   */
  public async runTrialProbe(
    scene: MusicVisualScene,
    slotImages?: Record<string, TexImageSource | null>,
    clipDurationSec = 10
  ): Promise<{ ok: boolean; diagnostics: Custom3DTrialDiagnostics; error?: string }> {
    const emptyDiag = (error: string): Custom3DTrialDiagnostics => ({
      status: 'failed',
      sampledTimesSec: [],
      backJumpMaxDiff: 0,
      motionDelta: 0,
      meanLuma: 0,
      nonDarkRatio: 0,
      uniqueTriangles: this.uniqueTriangles,
      submittedTriangles: 0,
      drawCalls: 0,
      buildMs: this.lastBuildMs,
      avgFrameMs: 0,
      notices: [],
      error,
    });

    if (!scene.custom3dProgram) {
      return { ok: false, diagnostics: emptyDiag('缺少 custom3dProgram 载荷。'), error: '缺少 custom3dProgram 载荷。' };
    }

    try {
      await this.prepareProgram(scene.custom3dProgram, scene.palette, slotImages);
      const safeDur = Math.max(0.2, Number.isFinite(clipDurationSec) ? clipDurationSec : 10);
      const tA = Math.min(0.5, safeDur * 0.15);
      const tB = Math.min(2.5, safeDur * 0.65);
      const tC = Math.min(4.5, safeDur * 0.9);
      const probeAudio: ShaderAudioSample = { bass: 0.35, mid: 0.25, high: 0.2, beat: 0.2, pan: 0 };
      const probeW = 240;
      const probeH = 135;

      const sampleAt = async (t: number): Promise<{ pixels: Uint8Array; ms: number; tris: number; calls: number }> => {
        const s0 = performance.now();
        await this.prepareFrame(scene, t, probeAudio, probeW, probeH);
        this.renderPreparedSync(probeW, probeH);
        const gl = this.renderer.getContext();
        const glErr = gl.getError();
        if (glErr !== gl.NO_ERROR) {
          throw new Error(`WebGL 试绘返回错误码 0x${glErr.toString(16)}。`);
        }
        const pixels = new Uint8Array(probeW * probeH * 4);
        gl.readPixels(0, 0, probeW, probeH, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return {
          pixels,
          ms: performance.now() - s0,
          tris: this.renderer.info.render.triangles,
          calls: this.renderer.info.render.calls,
        };
      };

      // 0.5s -> 2.5s -> 0.5s 回跳对照
      const fA1 = await sampleAt(tA);
      const fB = await sampleAt(tB);
      const fA2 = await sampleAt(tA);
      const backJumpMaxDiff = maxPixelChannelDiff(fA1.pixels, fA2.pixels);
      if (backJumpMaxDiff > 2) {
        const err = `检测到不可复现的状态累积漂移：回跳至 ${tA.toFixed(2)}s 时像素最大通道差为 ${backJumpMaxDiff}（请仅根据 frame.time 确定性计算姿态，禁止逐帧累加状态）。`;
        return { ok: false, diagnostics: emptyDiag(err), error: err };
      }

      const motionDelta = maxPixelChannelDiff(fA1.pixels, fB.pixels);
      let repMetrics = computeFrameMetrics(fB.pixels);
      const sampledTimesSec = [Number(tA.toFixed(2)), Number(tB.toFixed(2)), Number(tA.toFixed(2))];
      const notices: string[] = [];

      // 若代表帧极暗则补采第三时刻，输出客观数据而非一刀切拦截刻意暗场开篇
      if (repMetrics.nonDarkRatio < 0.005 && tC > tB + 0.1) {
        const fC = await sampleAt(tC);
        sampledTimesSec.push(Number(tC.toFixed(2)));
        const mC = computeFrameMetrics(fC.pixels);
        if (mC.nonDarkRatio > repMetrics.nonDarkRatio) {
          repMetrics = mC;
        }
        if (repMetrics.nonDarkRatio < 0.005) {
          notices.push(
            `提示：采样帧平均亮度 ${repMetrics.meanLuma}、可见非暗区占比 ${(repMetrics.nonDarkRatio * 100).toFixed(2)}%，若非刻意暗场请检查镜头位置与光照强度。`
          );
        }
      }
      if (this.hasUpdateHook && motionDelta === 0 && Math.abs(tB - tA) > 0.05) {
        notices.push(
          `提示：${tA.toFixed(2)}s 与 ${tB.toFixed(2)}s 两帧画面完全静止（变化量 0），若期望动态动画请检查 update(frame) 绑定。`
        );
      }

      const avgFrameMs = Number(((fA1.ms + fB.ms + fA2.ms) / 3).toFixed(2));
      return {
        ok: true,
        diagnostics: {
          status: 'passed',
          sampledTimesSec,
          backJumpMaxDiff,
          motionDelta,
          meanLuma: repMetrics.meanLuma,
          nonDarkRatio: repMetrics.nonDarkRatio,
          uniqueTriangles: this.uniqueTriangles,
          submittedTriangles: fB.tris,
          drawCalls: fB.calls,
          buildMs: this.lastBuildMs,
          avgFrameMs,
          notices,
        },
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : '程序化 3D 试绘失败。';
      return { ok: false, diagnostics: emptyDiag(msg), error: msg };
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.clearSceneResources();
    this.pmrem.dispose();
    this.renderer.dispose();
    void requestThreeSandbox({ type: 'dispose', sessionId: this.sessionId }, 1_000).catch(() => {});
  }
}
