import { tintFlagshipColor } from './flagship-color';
import { configureFlagshipColorOutput } from './three-output';
import { POST_FX_HEADER } from '../webgl/post-fx';
import { MUSIC_VISUAL_FLAGSHIPS } from '@prismreel/shared';

import * as THREE from 'three';

import { hexToRgb01 } from '../webgl/color';
import type { FlagshipSceneId, FlagshipRenderer, RenderAudioFrame, FlagshipRenderParams } from './types';
import {
  createCassetteTableTexture,
  createCopperCoilMaps,
  createKnurledMetalBumpMap,
  createLinearBrushedMetalMaps,
  createSpunAluminumMaps,
  createWoundTapeMaps,
} from './cassette-textures';

const VFD_SEGMENTS = 14;

/**
 * 确定性创建真实 3D 渐开线风格直齿正齿轮几何体（含齿顶倒角与中心镂空孔）
 */
const createSpurGearGeometry = (
  teeth: number,
  pitchR: number,
  thickness: number,
  holeR: number,
  lighteningHoles = 0
): THREE.ExtrudeGeometry => {
  const addendum = (pitchR * 2 * Math.PI) / (teeth * 3.8);
  const dedendum = addendum * 1.15;
  const outerR = pitchR + addendum;
  const rootR = Math.max(holeR + 0.02, pitchR - dedendum);

  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i += 1) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.62;
    const a4 = a0 + step * 0.74;

    const p0x = Math.cos(a0) * rootR;
    const p0y = Math.sin(a0) * rootR;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);

    shape.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
    shape.lineTo(Math.cos(a4) * rootR, Math.sin(a4) * rootR);
  }
  shape.closePath();

  const centerHole = new THREE.Path();
  centerHole.absarc(0, 0, holeR, 0, Math.PI * 2, true);
  shape.holes.push(centerHole);

  if (lighteningHoles > 0 && rootR > holeR + 0.08) {
    const orbitR = (rootR + holeR) * 0.52;
    const holeRadius = Math.min((rootR - holeR) * 0.24, (Math.PI * orbitR) / (lighteningHoles * 2.1));
    for (let h = 0; h < lighteningHoles; h += 1) {
      const ha = (h / lighteningHoles) * Math.PI * 2;
      const lp = new THREE.Path();
      lp.absarc(Math.cos(ha) * orbitR, Math.sin(ha) * orbitR, holeRadius, 0, Math.PI * 2, true);
      shape.holes.push(lp);
    }
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.center();
  return geo;
};

/**
 * 确定性创建带 3 个经典扇窗镂空的 CNC 拉丝铝卷盘前盘片（透过镂空窗可清晰看到内部氧化铁磁带卷）
 */
const createAluminumReelFlangeGeometry = (outerR: number, hubR: number, thickness: number): THREE.ExtrudeGeometry => {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);

  const centerHole = new THREE.Path();
  centerHole.absarc(0, 0, hubR, 0, Math.PI * 2, true);
  shape.holes.push(centerHole);

  const winInner = hubR + 0.072;
  const winOuter = outerR - 0.062;
  const halfSpan = 0.36;
  for (let i = 0; i < 3; i += 1) {
    const baseAngle = (i * Math.PI * 2) / 3 + Math.PI / 6;
    const aStart = baseAngle - halfSpan;
    const aEnd = baseAngle + halfSpan;
    const hole = new THREE.Path();
    hole.moveTo(Math.cos(aStart) * winInner, Math.sin(aStart) * winInner);
    hole.absarc(0, 0, winInner, aStart, aEnd, false);
    hole.lineTo(Math.cos(aEnd) * winOuter, Math.sin(aEnd) * winOuter);
    hole.absarc(0, 0, winOuter, aEnd, aStart, true);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 48,
  });
  geo.center();

  const posAttr = geo.attributes.position;
  const uvAttr = geo.attributes.uv;
  if (posAttr && uvAttr) {
    const invSpan = 1 / (outerR * 2);
    for (let i = 0; i < posAttr.count; i += 1) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      uvAttr.setXY(i, px * invSpan + 0.5, py * invSpan + 0.5);
    }
    uvAttr.needsUpdate = true;
  }
  return geo;
};

/**
 * 确定性创建真实 3D 螺旋钢丝拉簧几何体
 */
const createHelicalSpringGeometry = (
  length: number,
  coilRadius: number,
  wireRadius: number,
  turns: number
): THREE.TubeGeometry => {
  const pts: THREE.Vector3[] = [];
  const totalSteps = turns * 16;
  for (let i = 0; i <= totalSteps; i += 1) {
    const t = i / totalSteps;
    const angle = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3((t - 0.5) * length, Math.cos(angle) * coilRadius, Math.sin(angle) * coilRadius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, totalSteps, wireRadius, 8, false);
};

/**
 * 创建经典斜角精铣金属播控琴键（修长利落的 Nakamichi / Sony 工业设计比例）
 */
const createPianoKeyGeometry = (width: number): THREE.ExtrudeGeometry => {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(0.34, 0.015);
  s.lineTo(0.36, 0.075);
  s.lineTo(0.3, 0.108);
  s.lineTo(0.02, 0.135);
  s.lineTo(0, 0.115);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.007,
    bevelSegments: 2,
  });
  geo.center();
  geo.rotateY(-Math.PI * 0.5);
  return geo;
};

/**
 * 创建暗房接触投影贴图
 */
const createContactShadowTexture = (): THREE.CanvasTexture => {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);
  const g1 = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.16, w * 0.5, h * 0.5, w * 0.49);
  g1.addColorStop(0, 'rgba(0, 0, 0, 0.88)');
  g1.addColorStop(0.58, 'rgba(0, 0, 0, 0.44)');
  g1.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
};

/**
 * 创建右上带暖香槟棚拍柔光渐变、左下柔和哑光石墨的明亮高级摄影棚背景幕布贴图
 */
const createStudioBackdropTexture = (): THREE.CanvasTexture => {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const baseGrad = ctx.createLinearGradient(0, h, w, 0);
  baseGrad.addColorStop(0, '#272c36');
  baseGrad.addColorStop(0.52, '#323742');
  baseGrad.addColorStop(1, '#4c443a');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // 右上方棚拍暖香槟散景晕光（通透明亮，呼应参考图的顶级硬件产品棚拍感）
  const warmGlow = ctx.createRadialGradient(w * 0.88, h * 0.08, 12, w * 0.85, h * 0.12, w * 0.56);
  warmGlow.addColorStop(0, 'rgba(198, 160, 112, 0.54)');
  warmGlow.addColorStop(0.45, 'rgba(114, 98, 80, 0.25)');
  warmGlow.addColorStop(1, 'rgba(38, 43, 54, 0)');
  ctx.fillStyle = warmGlow;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
};

/**
 * 构建 360° 商业微距硬件摄影柔光棚 HDR 环境贴图
 *
 * 按精确物理反射向量布光（相机位于 (-3.8, 2.2, 6.9)）：
 * - 面向 +Z 的双拉丝铝卷盘、黄铜齿轮与磁头反射向量指向 (+5.4, -0.6, +10.5) → 柔和银白柔光幕（不过曝）；
 * - 面向 +Y 的烟熏亚克力顶盖反射向量指向 (+6.4, +4.4, -10.2) → 暖香槟斜角柔光箱；
 * - 面向 -X 的左透视铝飞轮与紫铜绕组反射向量指向 (-11.0, +2.6, -1.8) → 柔和冷白侧柔光板。
 */
const buildStudioSoftboxEnvMap = (renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget => {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x363b47);

  const addPanel = (
    w: number,
    h: number,
    colorHex: number,
    intensity: number,
    pos: [number, number, number],
    lookAt: [number, number, number]
  ): void => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  };

  // 1. 面向 +Z 卷盘/黄铜齿轮/镀铬磁头的精确镜面反射柔光幕（润泽饱满绝不爆白！）
  addPanel(19, 12, 0xe8edf5, 1.72, [5.4, -0.6, 10.5], [0, 1.0, 0]);
  // 2. 烟熏亚克力顶盖精确反射向量的香槟暖光大片柔光箱
  addPanel(10, 9.5, 0xffe2be, 3.25, [6.4, 4.4, -10.2], [0, 1.0, 0]);
  // 3. 正上方柔和过渡漫射顶棚
  addPanel(14, 7, 0xdbe3ee, 1.35, [-1.5, 11.5, 2.0], [0, 0.8, 0]);
  // 4. 左侧与左后方大幅柔光板
  addPanel(16, 11, 0xe0eaf6, 1.95, [-11.0, 2.6, -1.8], [0, 1.0, 0]);
  addPanel(12, 9, 0xffe4c4, 1.55, [-10.5, 3.4, 5.5], [0, 1.0, 0]);
  // 5. 右前方暖银补光板（均匀点亮滚花铝旋钮与右侧深钛面板）
  addPanel(12, 9, 0xf2e8dc, 1.65, [10.5, 2.4, 7.6], [0.8, 1.0, 0.5]);
  // 6. 克制的窄黑色遮光旗条（拉出金属拉丝质感反差）
  addPanel(2.4, 14, 0x10131a, 1.0, [-1.8, 2.5, 9.5], [0, 1.0, 0]);
  addPanel(16, 1.8, 0x10131a, 1.0, [2.0, 5.8, 8.8], [0, 1.0, 0]);
  // 7. 柔和中灰地板漫反射，保证暗部通透
  addPanel(28, 28, 0x525868, 0.95, [0, -6.5, 0], [0, 0, 0]);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTarget = pmrem.fromScene(envScene, 0.04);

  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (obj.material instanceof THREE.Material) {
        obj.material.dispose();
      }
    }
  });
  pmrem.dispose();

  return envTarget;
};

interface RotatingPart {
  object: THREE.Object3D;
  axis: 'x' | 'z';
  ratio: number;
  phaseOffset: number;
}

/**
 * 3D 透明复古磁带机 — 纯 TS Three.js 工业级微距 PBR 实时舞台渲染器（零外部资产、严格确定性 renderAt(t)）
 *
 * 完整还原烟熏透明亚克力 CNC 外壳、镀铬六角螺柱、双精车三孔拉丝铝卷盘、
 * 啮合黄铜/精钢齿轮组、双紫铜漆包线电机绕组、精车铝飞轮、螺旋钢丝拉簧、
 * 氧化铁磁带走带与精钢磁头、冰青双排 VFD 立体声电平表、滚花旋钮阵列及五联银色机械琴键。
 */
export class CassetteDeckSceneRenderer implements FlagshipRenderer {
  public readonly postFragmentShader = POST_FRAGMENT_SHADER;
  public readonly sceneId: FlagshipSceneId = 'cassette-deck-3d';
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer | null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.1, 60);
  private readonly deckRoot = new THREE.Group();

  private readonly rotatingParts: RotatingPart[] = [];
  private readonly vfdLeftMats: THREE.MeshStandardMaterial[] = [];
  private readonly vfdRightMats: THREE.MeshStandardMaterial[] = [];
  private readonly vfdIndicatorMats: THREE.MeshStandardMaterial[] = [];
  private playKeyPivot: THREE.Group | null = null;

  private keyLight: THREE.DirectionalLight | null = null;
  private fillColorKey = '';
  private readonly originalFill = new THREE.Color(0xf0f4fb);
  private readonly defaultFill = new THREE.Color(MUSIC_VISUAL_FLAGSHIPS['cassette-deck-3d'].palette.c1);
  private frontFillLight: THREE.DirectionalLight | null = null;
  private leftSideLight: THREE.PointLight | null = null;
  private bayCyanLight: THREE.PointLight | null = null;
  private baySideCyanLight: THREE.PointLight | null = null;
  private vfdCyanLight: THREE.PointLight | null = null;
  private acrylicWallMat: THREE.MeshPhysicalMaterial | null = null;
  private acrylicEdgeMat: THREE.MeshStandardMaterial | null = null;

  private readonly disposables: { dispose: () => void }[] = [];
  private readonly tmpColorA = new THREE.Color();
  private readonly tmpColorB = new THREE.Color();
  private readonly tmpColorC = new THREE.Color();
  private readonly tmpVfdOff = new THREE.Color(0x1e2b32);
  private readonly tmpVfdHot = new THREE.Color(0xf7b24a);
  private readonly tmpTarget = new THREE.Vector3(0.0, 0.92, 0.0);

  private currentW = 0;
  private currentH = 0;
  private isDisposed = false;

  public constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = true) {
    this.canvas = canvas;
    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer,
      });
    } catch (error) {
      console.error('[PrismReel Engine] 3D 磁带机 WebGLRenderer 初始化失败:', error);
    }

    this.renderer = renderer;
    if (renderer) {
      renderer.setPixelRatio(1);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      try {
        this.initScene(renderer);
      } catch (error) {
        this.dispose();
        throw error;
      }
    }
  }

  public get isSupported(): boolean {
    return this.renderer !== null && !this.isDisposed;
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private initScene(renderer: THREE.WebGLRenderer): void {
    const backdropTex = this.track(createStudioBackdropTexture());
    this.scene.background = backdropTex;
    this.scene.fog = new THREE.FogExp2(0x1a1c22, 0.022);

    const envTarget = this.track(buildStudioSoftboxEnvMap(renderer));
    this.scene.environment = envTarget.texture;

    // 1. 构建全套程序化 PBR 贴图
    const spunAlum = createSpunAluminumMaps();
    const brushedLight = createLinearBrushedMetalMaps('#a4aeb8', 0.075);
    const brushedDark = createLinearBrushedMetalMaps('#4c525e', 0.055);
    const knurlBump = createKnurledMetalBumpMap();
    const copperCoil = createCopperCoilMaps();
    const woundTape = createWoundTapeMaps();
    const tableTex = createCassetteTableTexture();
    const shadowTex = createContactShadowTexture();

    this.track(spunAlum.map);
    this.track(spunAlum.roughnessMap);
    this.track(spunAlum.bumpMap);
    this.track(brushedLight.map);
    this.track(brushedLight.roughnessMap);
    this.track(brushedLight.bumpMap);
    this.track(brushedDark.map);
    this.track(brushedDark.roughnessMap);
    this.track(brushedDark.bumpMap);
    this.track(knurlBump);
    this.track(copperCoil.map);
    this.track(copperCoil.roughnessMap);
    this.track(copperCoil.bumpMap);
    this.track(woundTape.map);
    this.track(woundTape.roughnessMap);
    this.track(woundTape.bumpMap);
    this.track(tableTex);
    this.track(shadowTex);

    // 2. 高反差微距棚拍 PBR 材质库（避免 color × map 双重压黑，兼顾暗部通透与高光不爆白）
    const matSpunAluminum = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xd6dce4,
        map: spunAlum.map,
        roughnessMap: spunAlum.roughnessMap,
        bumpMap: spunAlum.bumpMap,
        bumpScale: 0.004,
        metalness: 0.84,
        roughness: 0.25,
        envMapIntensity: 1.38,
      })
    );

    const matBrushedSilver = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xb2bac5,
        map: brushedLight.map,
        roughnessMap: brushedLight.roughnessMap,
        bumpMap: brushedLight.bumpMap,
        bumpScale: 0.003,
        metalness: 0.8,
        roughness: 0.34,
        envMapIntensity: 1.18,
      })
    );

    const matChrome = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xdce2ec,
        metalness: 0.92,
        roughness: 0.14,
        envMapIntensity: 1.4,
      })
    );

    const matKnurledAluminum = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xc4cbd5,
        bumpMap: knurlBump,
        bumpScale: 0.018,
        metalness: 0.82,
        roughness: 0.3,
        envMapIntensity: 1.32,
      })
    );

    const matDarkGunmetal = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x9aa2b0,
        map: brushedDark.map,
        roughnessMap: brushedDark.roughnessMap,
        bumpMap: brushedDark.bumpMap,
        bumpScale: 0.002,
        metalness: 0.56,
        roughness: 0.42,
        envMapIntensity: 1.15,
      })
    );

    const matMatteBlackSteel = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x2a2f3a,
        metalness: 0.42,
        roughness: 0.52,
        envMapIntensity: 0.9,
      })
    );

    const matBrass = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xe6b658,
        map: spunAlum.map,
        roughnessMap: spunAlum.roughnessMap,
        metalness: 0.82,
        roughness: 0.25,
        envMapIntensity: 1.48,
      })
    );

    const matCopperCoil = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xd48454,
        map: copperCoil.map,
        roughnessMap: copperCoil.roughnessMap,
        bumpMap: copperCoil.bumpMap,
        bumpScale: 0.018,
        metalness: 0.85,
        roughness: 0.27,
        envMapIntensity: 1.45,
      })
    );

    const matWoundTape = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x7a4c34,
        map: woundTape.map,
        roughnessMap: woundTape.roughnessMap,
        bumpMap: woundTape.bumpMap,
        bumpScale: 0.008,
        metalness: 0.32,
        roughness: 0.34,
        envMapIntensity: 1.05,
      })
    );

    const matTapeRibbon = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x4b2b1c,
        metalness: 0.42,
        roughness: 0.2,
        side: THREE.DoubleSide,
        envMapIntensity: 1.25,
      })
    );

    const matRubber = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x17181c,
        metalness: 0.06,
        roughness: 0.84,
      })
    );

    const matRedWire = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xd4362a,
        metalness: 0.15,
        roughness: 0.42,
      })
    );

    // 烟熏透明亚克力 CNC 厚板：高光泽反射顶部暖香槟柔光斑，同时零阻挡呈现内部精密机械
    this.acrylicWallMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0x3b3128,
        transparent: true,
        opacity: 0.27,
        roughness: 0.028,
        metalness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        ior: 1.52,
        reflectivity: 1.0,
        envMapIntensity: 2.35,
        depthWrite: false,
      })
    );

    // 纤细锐利的 45° CNC 精抛玻璃棱边高光条
    this.acrylicEdgeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xecf2fa,
        emissive: 0x545d6c,
        emissiveIntensity: 0.26,
        metalness: 0.84,
        roughness: 0.08,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
      })
    );

    // 3. 无限无影暗房摄影棚台面（外缘径向透明度羽化，彻底消除硬地平线接缝！）
    const tableAlphaCanvas = document.createElement('canvas');
    tableAlphaCanvas.width = 256;
    tableAlphaCanvas.height = 256;
    const taCtx = tableAlphaCanvas.getContext('2d')!;
    const taGrad = taCtx.createRadialGradient(128, 128, 22, 128, 128, 126);
    taGrad.addColorStop(0, '#ffffff');
    taGrad.addColorStop(0.55, '#d8d8d8');
    taGrad.addColorStop(1, '#000000');
    taCtx.fillStyle = taGrad;
    taCtx.fillRect(0, 0, 256, 256);
    const tableAlphaMap = this.track(new THREE.CanvasTexture(tableAlphaCanvas));
    tableAlphaMap.needsUpdate = true;

    const tableGeo = this.track(new THREE.PlaneGeometry(28, 28));
    const tableMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x888f9e,
        map: tableTex,
        alphaMap: tableAlphaMap,
        transparent: true,
        roughness: 0.74,
        metalness: 0.14,
        envMapIntensity: 0.68,
      })
    );
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.rotation.x = -Math.PI * 0.5;
    table.receiveShadow = true;
    this.scene.add(table);

    const shadowGeo = this.track(new THREE.PlaneGeometry(6.8, 4.1));
    const shadowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })
    );
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.rotation.x = -Math.PI * 0.5;
    contactShadow.position.set(0.04, 0.004, 0.05);
    this.scene.add(contactShadow);

    // 4. 整机主装配组
    this.scene.add(this.deckRoot);

    this.buildFeetAndChassis(matBrushedSilver, matDarkGunmetal, matMatteBlackSteel, matChrome, matRubber);
    this.buildLeftInternalMechanics(
      matSpunAluminum,
      matBrushedSilver,
      matChrome,
      matDarkGunmetal,
      matMatteBlackSteel,
      matCopperCoil,
      matBrass,
      matRubber
    );
    this.buildFrontTapeTransportBay(
      matSpunAluminum,
      matBrushedSilver,
      matChrome,
      matDarkGunmetal,
      matMatteBlackSteel,
      matBrass,
      matWoundTape,
      matTapeRibbon,
      matRubber,
      matRedWire
    );
    this.buildRightControlPanel(
      matSpunAluminum,
      matBrushedSilver,
      matKnurledAluminum,
      matDarkGunmetal,
      matMatteBlackSteel
    );
    this.buildSmokedAcrylicHousing(matChrome, matBrushedSilver);
    this.initLighting();
  }

  private buildFeetAndChassis(
    matBrushedSilver: THREE.MeshStandardMaterial,
    matDarkGunmetal: THREE.MeshStandardMaterial,
    matMatteBlackSteel: THREE.MeshStandardMaterial,
    matChrome: THREE.MeshStandardMaterial,
    matRubber: THREE.MeshStandardMaterial
  ): void {
    const footRubberGeo = this.track(new THREE.CylinderGeometry(0.19, 0.21, 0.065, 28));
    const footRingGeo = this.track(new THREE.CylinderGeometry(0.205, 0.205, 0.032, 28));
    for (const fx of [-1.96, 1.96]) {
      for (const fz of [-0.9, 0.9]) {
        const foot = new THREE.Mesh(footRubberGeo, matRubber);
        foot.position.set(fx, 0.032, fz);
        foot.castShadow = true;
        this.deckRoot.add(foot);

        const ring = new THREE.Mesh(footRingGeo, matDarkGunmetal);
        ring.position.set(fx, 0.072, fz);
        this.deckRoot.add(ring);
      }
    }

    // 底部内部金属主板托盘
    const basePlate = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.42, 0.06, 2.08)), matMatteBlackSteel);
    basePlate.position.set(0, 0.19, 0);
    basePlate.receiveShadow = true;
    this.deckRoot.add(basePlate);

    const leftRail = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.58, 0.05, 1.9)), matBrushedSilver);
    leftRail.position.set(-0.92, 0.23, 0.02);
    this.deckRoot.add(leftRail);

    // 右后方音频放大/电源屏蔽金属盒
    const rearBox = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.94, 1.56, 1.48)), matDarkGunmetal);
    rearBox.position.set(1.22, 1.04, -0.24);
    rearBox.receiveShadow = true;
    this.deckRoot.add(rearBox);

    const finGeo = this.track(new THREE.BoxGeometry(1.72, 0.03, 0.065));
    for (let i = 0; i < 6; i += 1) {
      const fin = new THREE.Mesh(finGeo, matMatteBlackSteel);
      fin.position.set(1.22, 1.83, -0.78 + i * 0.21);
      this.deckRoot.add(fin);
    }

    // 中部垂直金属隔板
    const divider = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.06, 1.66, 2.02)), matDarkGunmetal);
    divider.position.set(0.46, 1.05, 0);
    this.deckRoot.add(divider);

    // 左侧贯通前后的镀铬机械骨架拉杆（精确止于机芯内框，绝不穿出透明窗）
    const rodGeo = this.track(new THREE.CylinderGeometry(0.026, 0.026, 2.02, 16));
    rodGeo.rotateX(Math.PI * 0.5);
    for (const [rx, ry] of [
      [-2.14, 0.34],
      [-2.14, 1.84],
    ] as const) {
      const rod = new THREE.Mesh(rodGeo, matChrome);
      rod.position.set(rx, ry, 0);
      this.deckRoot.add(rod);
    }
  }

  private buildLeftInternalMechanics(
    matSpunAluminum: THREE.MeshStandardMaterial,
    matBrushedSilver: THREE.MeshStandardMaterial,
    matChrome: THREE.MeshStandardMaterial,
    matDarkGunmetal: THREE.MeshStandardMaterial,
    matMatteBlackSteel: THREE.MeshStandardMaterial,
    matCopperCoil: THREE.MeshStandardMaterial,
    matBrass: THREE.MeshStandardMaterial,
    matRubber: THREE.MeshStandardMaterial
  ): void {
    // 1. 左透视舱大尺寸精车旋压铝飞轮（贴近左透明亚克力板，从 3/4 视角与左侧透视清晰夺目！）
    const flywheelGroup = new THREE.Group();
    flywheelGroup.position.set(-2.0, 1.32, 0.04);

    const fwMain = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.47, 0.47, 0.14, 48)), matSpunAluminum);
    fwMain.rotation.z = Math.PI * 0.5;
    flywheelGroup.add(fwMain);

    const fwRim = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.455, 0.022, 12, 48)), matChrome);
    fwRim.rotation.y = Math.PI * 0.5;
    fwRim.position.x = -0.068;
    flywheelGroup.add(fwRim);

    const fwStep = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.24, 0.28, 0.2, 32)), matBrushedSilver);
    fwStep.rotation.z = Math.PI * 0.5;
    flywheelGroup.add(fwStep);

    const fwAxle = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.068, 0.068, 0.36, 20)), matChrome);
    fwAxle.rotation.z = Math.PI * 0.5;
    flywheelGroup.add(fwAxle);

    const microScrewGeo = this.track(new THREE.CylinderGeometry(0.024, 0.024, 0.04, 12));
    microScrewGeo.rotateZ(Math.PI * 0.5);
    for (let i = 0; i < 3; i += 1) {
      const a = (i * Math.PI * 2) / 3;
      const screw = new THREE.Mesh(microScrewGeo, matDarkGunmetal);
      screw.position.set(-0.08, Math.cos(a) * 0.34, Math.sin(a) * 0.34);
      flywheelGroup.add(screw);
    }

    this.deckRoot.add(flywheelGroup);
    this.rotatingParts.push({ object: flywheelGroup, axis: 'x', ratio: 1.35, phaseOffset: 0 });

    // 后方副传动轮与黑色橡胶传动皮带
    const rearPulley = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.26, 0.26, 0.1, 32)), matBrushedSilver);
    rearPulley.rotation.z = Math.PI * 0.5;
    rearPulley.position.set(-1.94, 1.4, -0.72);
    this.deckRoot.add(rearPulley);
    this.rotatingParts.push({ object: rearPulley, axis: 'x', ratio: 2.2, phaseOffset: 0.4 });

    const beltTop = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.06, 0.022, 0.92)), matRubber);
    beltTop.position.set(-1.97, 1.72, -0.34);
    beltTop.rotation.x = 0.14;
    this.deckRoot.add(beltTop);

    const beltBot = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.06, 0.022, 0.96)), matRubber);
    beltBot.position.set(-1.97, 0.98, -0.34);
    beltBot.rotation.x = -0.3;
    this.deckRoot.add(beltBot);

    // 2. 开放式 U 型硅钢支架 + 饱满外露紫铜漆包线电机绕组（四面清晰可见一丝丝高光紫铜漆包线！）
    const buildCopperCoilAssembly = (x: number, y: number, z: number, rotY: number, scale = 1): void => {
      const grp = new THREE.Group();
      grp.position.set(x, y, z);
      grp.rotation.y = rotY;
      grp.scale.setScalar(scale);

      // 左右两侧独立硅钢片端板 + 底部托桥（中间完全敞开，绝不遮挡紫铜漆包线主体！）
      const endPlateGeo = this.track(new THREE.BoxGeometry(0.065, 0.42, 0.44));
      const plateL = new THREE.Mesh(endPlateGeo, matDarkGunmetal);
      plateL.position.set(-0.31, 0, 0);
      const plateR = new THREE.Mesh(endPlateGeo, matDarkGunmetal);
      plateR.position.set(0.31, 0, 0);
      const bottomBar = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.68, 0.055, 0.44)), matDarkGunmetal);
      bottomBar.position.set(0, -0.21, 0);
      grp.add(plateL, plateR, bottomBar);

      // 两侧薄黄铜线轴挡圈
      const flangeGeo = this.track(new THREE.CylinderGeometry(0.225, 0.225, 0.028, 32));
      flangeGeo.rotateZ(Math.PI * 0.5);
      const fLeft = new THREE.Mesh(flangeGeo, matBrass);
      fLeft.position.set(-0.255, 0, 0);
      const fRight = new THREE.Mesh(flangeGeo, matBrass);
      fRight.position.set(0.255, 0, 0);
      grp.add(fLeft, fRight);

      // 饱满外露的精密紫铜漆包线圆柱绕组主体（直径 0.42，每一匝紫铜线在棚拍光下熠熠生辉！）
      const coilGeo = this.track(new THREE.CylinderGeometry(0.21, 0.21, 0.49, 36));
      coilGeo.rotateZ(Math.PI * 0.5);
      const coil = new THREE.Mesh(coilGeo, matCopperCoil);
      grp.add(coil);

      // 贯通中心镀铬转轴
      const capGeo = this.track(new THREE.CylinderGeometry(0.055, 0.055, 0.78, 16));
      capGeo.rotateZ(Math.PI * 0.5);
      grp.add(new THREE.Mesh(capGeo, matChrome));

      this.deckRoot.add(grp);
    };

    // 左上方水平紫铜绕组（透过烟熏顶盖与左侧亚克力一眼耀眼！）
    buildCopperCoilAssembly(-1.46, 1.78, -0.34, 0.0, 1.04);
    // 左下方主驱动电机紫铜绕组（紧贴左侧透明板，紫铜绕线丝丝清晰！）
    buildCopperCoilAssembly(-1.96, 0.56, 0.18, Math.PI * 0.5, 1.0);

    // 3. 顶部与左侧清晰可见的 3D 精密螺旋钢丝拉簧
    const topSpringGeo = this.track(createHelicalSpringGeometry(0.76, 0.062, 0.013, 14));
    const topSpring = new THREE.Mesh(topSpringGeo, matChrome);
    topSpring.position.set(-0.34, 1.82, -0.44);
    this.deckRoot.add(topSpring);

    const sideSpringGeo = this.track(createHelicalSpringGeometry(0.54, 0.046, 0.011, 11));
    const sideSpring = new THREE.Mesh(sideSpringGeo, matChrome);
    sideSpring.position.set(-1.82, 0.92, -0.28);
    sideSpring.rotation.y = Math.PI * 0.5;
    this.deckRoot.add(sideSpring);

    const rearWheel = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.32, 0.32, 0.12, 32)), matMatteBlackSteel);
    rearWheel.rotation.z = Math.PI * 0.5;
    rearWheel.position.set(-0.96, 1.54, -0.64);
    this.deckRoot.add(rearWheel);
  }

  private buildFrontTapeTransportBay(
    matSpunAluminum: THREE.MeshStandardMaterial,
    matBrushedSilver: THREE.MeshStandardMaterial,
    matChrome: THREE.MeshStandardMaterial,
    matDarkGunmetal: THREE.MeshStandardMaterial,
    matMatteBlackSteel: THREE.MeshStandardMaterial,
    matBrass: THREE.MeshStandardMaterial,
    matWoundTape: THREE.MeshStandardMaterial,
    matTapeRibbon: THREE.MeshStandardMaterial,
    matRubber: THREE.MeshStandardMaterial,
    matRedWire: THREE.MeshStandardMaterial
  ): void {
    // 1. 机械机芯拉丝铝合金背板（左侧略微收窄留出左侧铝飞轮与铜线圈的通透纵深！）
    const backplate = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.34, 1.58, 0.075)), matBrushedSilver);
    backplate.position.set(-0.74, 1.06, 0.44);
    backplate.receiveShadow = true;
    this.deckRoot.add(backplate);

    // 机芯背板装饰性 CNC 铣槽与 6 枚微螺钉
    const plateScrewGeo = this.track(new THREE.CylinderGeometry(0.024, 0.024, 0.02, 12));
    plateScrewGeo.rotateX(Math.PI * 0.5);
    for (const [psx, psy] of [
      [-1.76, 1.72],
      [-0.74, 1.74],
      [0.26, 1.72],
      [-1.76, 0.4],
      [0.26, 0.4],
    ] as const) {
      const ps = new THREE.Mesh(plateScrewGeo, matChrome);
      ps.position.set(psx, psy, 0.485);
      this.deckRoot.add(ps);
    }

    // 2. 双旗舰 CNC 三孔拉丝铝卷盘（左供带盘 & 右收带盘，内置深褐氧化铁磁带卷）
    const flangeFrontGeo = this.track(createAluminumReelFlangeGeometry(0.485, 0.145, 0.026));
    const flangeRearGeo = this.track(new THREE.CylinderGeometry(0.485, 0.485, 0.022, 48));
    flangeRearGeo.rotateX(Math.PI * 0.5);
    const outerChamferGeo = this.track(new THREE.TorusGeometry(0.482, 0.012, 10, 48));
    const hubCoreGeo = this.track(new THREE.CylinderGeometry(0.155, 0.155, 0.17, 24));
    hubCoreGeo.rotateX(Math.PI * 0.5);
    const spindlePinGeo = this.track(new THREE.CylinderGeometry(0.055, 0.055, 0.24, 20));
    spindlePinGeo.rotateX(Math.PI * 0.5);
    const hubToothGeo = this.track(new THREE.BoxGeometry(0.028, 0.056, 0.06));
    const flangeScrewGeo = this.track(new THREE.CylinderGeometry(0.018, 0.018, 0.025, 10));
    flangeScrewGeo.rotateX(Math.PI * 0.5);

    const buildAluminumReel = (x: number, y: number, tapeRadius: number, speedRatio: number, phase: number): void => {
      const reelGroup = new THREE.Group();
      reelGroup.position.set(x, y, 0.84);

      const rearDisc = new THREE.Mesh(flangeRearGeo, matBrushedSilver);
      rearDisc.position.z = -0.095;
      reelGroup.add(rearDisc);

      const tapeGeo = this.track(new THREE.CylinderGeometry(tapeRadius, tapeRadius, 0.145, 44));
      tapeGeo.rotateX(Math.PI * 0.5);
      const tapePack = new THREE.Mesh(tapeGeo, matWoundTape);
      tapePack.position.z = -0.012;
      reelGroup.add(tapePack);

      const frontFlange = new THREE.Mesh(flangeFrontGeo, matSpunAluminum);
      frontFlange.position.z = 0.072;
      frontFlange.receiveShadow = true;
      reelGroup.add(frontFlange);

      // 精抛镀铬外倒角亮环（极大增强三孔铝卷盘在暗房中的高级轮廓反光）
      const rim = new THREE.Mesh(outerChamferGeo, matChrome);
      rim.position.z = 0.084;
      reelGroup.add(rim);

      for (let i = 0; i < 3; i += 1) {
        const a = (i * Math.PI * 2) / 3 - Math.PI / 6;
        const sc = new THREE.Mesh(flangeScrewGeo, matDarkGunmetal);
        sc.position.set(Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0.086);
        reelGroup.add(sc);
      }

      const hub = new THREE.Mesh(hubCoreGeo, matMatteBlackSteel);
      hub.position.z = 0.02;
      reelGroup.add(hub);

      for (let t = 0; t < 6; t += 1) {
        const ta = (t * Math.PI * 2) / 6;
        const tooth = new THREE.Mesh(hubToothGeo, matChrome);
        tooth.position.set(Math.cos(ta) * 0.095, Math.sin(ta) * 0.095, 0.086);
        tooth.rotation.z = ta;
        reelGroup.add(tooth);
      }

      const pin = new THREE.Mesh(spindlePinGeo, matChrome);
      pin.position.z = 0.032;
      reelGroup.add(pin);

      this.deckRoot.add(reelGroup);
      this.rotatingParts.push({ object: reelGroup, axis: 'z', ratio: speedRatio, phaseOffset: phase });
    };

    buildAluminumReel(-1.26, 1.18, 0.4, -0.78, 0.22);
    buildAluminumReel(-0.18, 1.18, 0.34, -0.94, 0.85);

    // 3. 啮合黄铜与精钢精密齿轮组（清晰前置 z=0.68..0.78，暖金黄铜色泽耀眼迷人！）
    const gearAxleGeo = this.track(new THREE.CylinderGeometry(0.044, 0.044, 0.18, 16));
    gearAxleGeo.rotateX(Math.PI * 0.5);

    const addGear = (
      x: number,
      y: number,
      z: number,
      teeth: number,
      pitchR: number,
      thickness: number,
      mat: THREE.MeshStandardMaterial,
      ratio: number,
      phase: number,
      holes: number
    ): void => {
      const grp = new THREE.Group();
      grp.position.set(x, y, z);

      const gearGeo = this.track(createSpurGearGeometry(teeth, pitchR, thickness, 0.048, holes));
      const mesh = new THREE.Mesh(gearGeo, mat);
      grp.add(mesh);

      const axle = new THREE.Mesh(gearAxleGeo, matChrome);
      axle.position.z = 0.022;
      grp.add(axle);

      this.deckRoot.add(grp);
      this.rotatingParts.push({ object: grp, axis: 'z', ratio, phaseOffset: phase });
    };

    // 主中央大黄铜齿轮（24 齿）
    addGear(-0.58, 0.72, 0.69, 24, 0.255, 0.08, matBrass, 0.62, 0.0, 5);
    // 左上啮合副黄铜齿轮（14 齿，中心距 0.404）
    addGear(-0.93, 0.92, 0.7, 14, 0.149, 0.072, matBrass, (-0.62 * 24) / 14, 0.22, 0);
    // 左下啮合精钢惰轮（18 齿，中心距 0.447）
    addGear(-0.98, 0.52, 0.68, 18, 0.191, 0.07, matBrushedSilver, (-0.62 * 24) / 18, 0.15, 4);
    // 前置小黄铜压带驱动轮 + 精车黄铜阶梯轴套
    addGear(-1.38, 0.47, 0.8, 12, 0.118, 0.085, matBrass, 1.35, 0.4, 0);

    const brassBoss = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.085, 0.095, 0.16, 24)), matBrass);
    brassBoss.rotation.x = Math.PI * 0.5;
    brassBoss.position.set(-1.38, 0.47, 0.87);
    this.deckRoot.add(brassBoss);

    const microSpring = new THREE.Mesh(this.track(createHelicalSpringGeometry(0.32, 0.036, 0.0085, 9)), matChrome);
    microSpring.position.set(-1.08, 0.42, 0.81);
    microSpring.rotation.z = -0.34;
    this.deckRoot.add(microSpring);

    // 4. 磁带导带轮、高光镀铬磁头组、橡胶压带轮与红黑微细引线
    const rollerHubGeo = this.track(new THREE.CylinderGeometry(0.082, 0.082, 0.14, 24));
    rollerHubGeo.rotateX(Math.PI * 0.5);
    const rollerFlangeGeo = this.track(new THREE.CylinderGeometry(0.112, 0.112, 0.018, 24));
    rollerFlangeGeo.rotateX(Math.PI * 0.5);

    const addGuideRoller = (x: number, y: number, z: number, rubberized = false): void => {
      const grp = new THREE.Group();
      grp.position.set(x, y, z);

      const core = new THREE.Mesh(rollerHubGeo, rubberized ? matRubber : matBrushedSilver);
      grp.add(core);
      const fFront = new THREE.Mesh(rollerFlangeGeo, matBrushedSilver);
      fFront.position.z = 0.068;
      const fBack = new THREE.Mesh(rollerFlangeGeo, matBrushedSilver);
      fBack.position.z = -0.068;
      const pin = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.036, 0.036, 0.2, 16)), matDarkGunmetal);
      pin.rotation.x = Math.PI * 0.5;
      grp.add(fFront, fBack, pin);

      this.deckRoot.add(grp);
      this.rotatingParts.push({ object: grp, axis: 'z', ratio: 2.6, phaseOffset: x * 3 });
    };

    addGuideRoller(-1.72, 0.48, 0.82, false);
    addGuideRoller(0.24, 0.58, 0.82, false);
    addGuideRoller(-0.98, 0.37, 0.84, true);

    const buildTapeHead = (x: number, y: number, w: number, h: number): void => {
      const headGrp = new THREE.Group();
      headGrp.position.set(x, y, 0.84);

      const body = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, 0.18)), matBrushedSilver);
      headGrp.add(body);

      const topArch = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(w * 0.5, w * 0.5, 0.18, 20)),
        matBrushedSilver
      );
      topArch.rotation.x = Math.PI * 0.5;
      topArch.position.y = h * 0.5;
      headGrp.add(topArch);

      const slit = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.012, h * 0.55, 0.19)), matMatteBlackSteel);
      slit.position.y = h * 0.25;
      headGrp.add(slit);

      const bracket = new THREE.Mesh(this.track(new THREE.BoxGeometry(w + 0.08, 0.055, 0.22)), matDarkGunmetal);
      bracket.position.y = -h * 0.5 - 0.025;
      headGrp.add(bracket);

      this.deckRoot.add(headGrp);
    };

    buildTapeHead(-0.7, 0.44, 0.22, 0.22);
    buildTapeHead(-0.22, 0.48, 0.16, 0.18);

    const redWireCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.22, 0.37, 0.86),
      new THREE.Vector3(-0.16, 0.31, 0.9),
      new THREE.Vector3(-0.02, 0.33, 0.87),
      new THREE.Vector3(0.16, 0.44, 0.74),
    ]);
    this.deckRoot.add(
      new THREE.Mesh(this.track(new THREE.TubeGeometry(redWireCurve, 20, 0.009, 6, false)), matRedWire)
    );

    const blackWireCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.27, 0.37, 0.84),
      new THREE.Vector3(-0.2, 0.29, 0.88),
      new THREE.Vector3(-0.06, 0.31, 0.84),
      new THREE.Vector3(0.12, 0.41, 0.72),
    ]);
    this.deckRoot.add(
      new THREE.Mesh(this.track(new THREE.TubeGeometry(blackWireCurve, 20, 0.0085, 6, false)), matMatteBlackSteel)
    );

    // 5. 连续穿梭的深褐氧化铁磁带缎带
    const addTapeSpan = (x0: number, y0: number, x1: number, y1: number): void => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      const ribbon = new THREE.Mesh(this.track(new THREE.BoxGeometry(len, 0.012, 0.11)), matTapeRibbon);
      ribbon.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0.82);
      ribbon.rotation.z = Math.atan2(dy, dx);
      this.deckRoot.add(ribbon);
    };

    addTapeSpan(-1.66, 1.18, -1.8, 0.48);
    addTapeSpan(-1.72, 0.39, -0.98, 0.32);
    addTapeSpan(-0.98, 0.32, -0.7, 0.32);
    addTapeSpan(-0.7, 0.32, -0.22, 0.37);
    addTapeSpan(-0.22, 0.37, 0.24, 0.49);
    addTapeSpan(0.32, 0.58, 0.16, 1.18);
    addTapeSpan(-1.26, 1.58, -0.18, 1.52);

    // 6. 固定磁带舱透明前窗的 4 枚精车拉丝滚花凸柱螺钉（带深色内六角凹孔，杜绝平面发白）
    const standoffGeo = this.track(new THREE.CylinderGeometry(0.052, 0.052, 0.68, 20));
    standoffGeo.rotateX(Math.PI * 0.5);
    const capNutGeo = this.track(new THREE.CylinderGeometry(0.068, 0.068, 0.06, 20));
    capNutGeo.rotateX(Math.PI * 0.5);
    const socketGeo = this.track(new THREE.CylinderGeometry(0.028, 0.028, 0.014, 6));
    socketGeo.rotateX(Math.PI * 0.5);

    for (const [sx, sy] of [
      [-1.88, 1.74],
      [0.32, 1.74],
      [-1.88, 0.35],
      [0.32, 0.35],
    ] as const) {
      const post = new THREE.Mesh(standoffGeo, matBrushedSilver);
      post.position.set(sx, sy, 0.82);
      this.deckRoot.add(post);

      const cap = new THREE.Mesh(capNutGeo, matSpunAluminum);
      cap.position.set(sx, sy, 1.17);
      this.deckRoot.add(cap);

      const socket = new THREE.Mesh(socketGeo, matMatteBlackSteel);
      socket.position.set(sx, sy, 1.202);
      this.deckRoot.add(socket);
    }
  }

  private buildRightControlPanel(
    matSpunAluminum: THREE.MeshStandardMaterial,
    matBrushedSilver: THREE.MeshStandardMaterial,
    matKnurledAluminum: THREE.MeshStandardMaterial,
    matDarkGunmetal: THREE.MeshStandardMaterial,
    matMatteBlackSteel: THREE.MeshStandardMaterial
  ): void {
    const panel = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.74, 1.66, 0.1)), matDarkGunmetal);
    panel.position.set(1.38, 1.05, 0.96);
    panel.receiveShadow = true;
    this.deckRoot.add(panel);

    const grooveGeo = this.track(new THREE.BoxGeometry(1.68, 0.016, 0.02));
    const groove1 = new THREE.Mesh(grooveGeo, matMatteBlackSteel);
    groove1.position.set(1.38, 1.36, 1.012);
    const groove2 = new THREE.Mesh(grooveGeo, matMatteBlackSteel);
    groove2.position.set(1.38, 0.76, 1.012);
    this.deckRoot.add(groove1, groove2);

    // 2. 双排冰青 VFD 立体声荧光电平表
    const vfdBezel = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.96, 0.34, 0.04)), matMatteBlackSteel);
    vfdBezel.position.set(1.32, 1.62, 1.005);
    this.deckRoot.add(vfdBezel);

    const smallBtnGeo = this.track(new THREE.BoxGeometry(0.13, 0.052, 0.08));
    for (const by of [1.69, 1.55]) {
      const btn = new THREE.Mesh(smallBtnGeo, matBrushedSilver);
      btn.position.set(0.7, by, 1.03);
      this.deckRoot.add(btn);
    }

    const indGeo = this.track(new THREE.BoxGeometry(0.055, 0.032, 0.018));
    for (const iy of [1.68, 1.56]) {
      const mat = this.track(
        new THREE.MeshStandardMaterial({
          color: 0x70f8ff,
          emissive: 0x38eaff,
          emissiveIntensity: 2.3,
          roughness: 0.2,
          metalness: 0.1,
        })
      );
      this.vfdIndicatorMats.push(mat);
      const ind = new THREE.Mesh(indGeo, mat);
      ind.position.set(0.92, iy, 1.028);
      this.deckRoot.add(ind);
    }

    const barGeo = this.track(new THREE.BoxGeometry(0.036, 0.084, 0.018));
    for (let i = 0; i < VFD_SEGMENTS; i += 1) {
      const bx = 1.01 + i * 0.054;
      const matL = this.track(
        new THREE.MeshStandardMaterial({
          color: 0x1e2b32,
          emissive: 0x3ef0ff,
          emissiveIntensity: 0,
          roughness: 0.25,
          metalness: 0.1,
        })
      );
      const matR = this.track(
        new THREE.MeshStandardMaterial({
          color: 0x1e2b32,
          emissive: 0x3ef0ff,
          emissiveIntensity: 0,
          roughness: 0.25,
          metalness: 0.1,
        })
      );
      this.vfdLeftMats.push(matL);
      this.vfdRightMats.push(matR);

      const barL = new THREE.Mesh(barGeo, matL);
      barL.position.set(bx, 1.68, 1.028);
      const barR = new THREE.Mesh(barGeo, matR);
      barR.position.set(bx, 1.56, 1.028);
      this.deckRoot.add(barL, barR);
    }

    // 3. 精车滚花铝旋钮阵列
    const addKnurledKnob = (x: number, y: number, radius: number, length: number, angle: number): void => {
      const grp = new THREE.Group();
      grp.position.set(x, y, 1.01);

      const collar = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(radius * 1.12, radius * 1.16, 0.045, 32)),
        matMatteBlackSteel
      );
      collar.rotation.x = Math.PI * 0.5;
      collar.position.z = 0.02;
      grp.add(collar);

      const barrelGeo = this.track(new THREE.CylinderGeometry(radius * 0.94, radius, length, 36, 1, true));
      barrelGeo.rotateX(Math.PI * 0.5);
      const barrel = new THREE.Mesh(barrelGeo, matKnurledAluminum);
      barrel.position.z = length * 0.5 + 0.02;
      grp.add(barrel);

      const capRim = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(radius * 0.84, radius * 0.94, 0.028, 36)),
        matBrushedSilver
      );
      capRim.rotation.x = Math.PI * 0.5;
      capRim.position.z = length + 0.032;
      grp.add(capRim);

      const capFace = new THREE.Mesh(this.track(new THREE.CircleGeometry(radius * 0.84, 36)), matSpunAluminum);
      capFace.position.z = length + 0.047;
      capFace.rotation.z = angle;
      grp.add(capFace);

      const marker = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(Math.max(0.012, radius * 0.09), radius * 0.42, 0.008)),
        matMatteBlackSteel
      );
      marker.position.set(-Math.sin(angle) * radius * 0.44, Math.cos(angle) * radius * 0.44, length + 0.05);
      marker.rotation.z = angle;
      grp.add(marker);

      this.deckRoot.add(grp);
    };

    addKnurledKnob(2.02, 1.62, 0.175, 0.21, -0.55);
    addKnurledKnob(1.24, 1.06, 0.118, 0.175, 0.35);
    addKnurledKnob(1.62, 1.06, 0.118, 0.175, -0.2);
    addKnurledKnob(2.0, 1.06, 0.118, 0.175, 0.72);
    addKnurledKnob(0.7, 1.02, 0.066, 0.135, -0.4);
    addKnurledKnob(0.95, 1.02, 0.066, 0.135, 0.28);

    // 4. 下排五联复古银色机械琴键播控钮（采用克制缎面拉丝银，消除顶面过曝，凸显雕刻斜边）
    const matPianoKey = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xa6aeb8,
        map: matBrushedSilver.map,
        roughnessMap: matBrushedSilver.roughnessMap,
        bumpMap: matBrushedSilver.bumpMap,
        bumpScale: 0.003,
        metalness: 0.82,
        roughness: 0.35,
        envMapIntensity: 1.15,
      })
    );
    const keyWell = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.56, 0.34, 0.14)), matMatteBlackSteel);
    keyWell.position.set(1.38, 0.48, 0.99);
    this.deckRoot.add(keyWell);

    const keyGeo = this.track(createPianoKeyGeometry(0.232));
    for (let k = 0; k < 5; k += 1) {
      const kx = 0.78 + k * 0.3;
      const pivot = new THREE.Group();
      pivot.position.set(kx, 0.51, 0.98);

      const keyMesh = new THREE.Mesh(keyGeo, matPianoKey);
      keyMesh.position.set(0, 0, 0.17);
      pivot.add(keyMesh);

      const stem = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.2, 0.15, 0.14)), matDarkGunmetal);
      stem.position.set(0, -0.09, 0.08);
      pivot.add(stem);

      if (k === 1) {
        this.playKeyPivot = pivot;
      }

      this.deckRoot.add(pivot);
    }
  }

  private buildSmokedAcrylicHousing(
    matChrome: THREE.MeshStandardMaterial,
    matBrushedSilver: THREE.MeshStandardMaterial
  ): void {
    if (!this.acrylicWallMat || !this.acrylicEdgeMat) return;

    const W = 4.72;
    const H = 2.02;
    const D = 2.36;
    const cy = 1.1;
    const T = 0.072;

    const addAcrylicPlate = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
      const mesh = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, d)), this.acrylicWallMat!);
      mesh.position.set(x, y, z);
      mesh.renderOrder = 20;
      this.deckRoot.add(mesh);
    };

    addAcrylicPlate(W, T, D, 0, cy + H * 0.5, 0);
    addAcrylicPlate(W, T, D, 0, cy - H * 0.5, 0);
    addAcrylicPlate(T, H - T, D - T, -W * 0.5, cy, 0);
    addAcrylicPlate(T, H - T, D - T, W * 0.5, cy, 0);
    addAcrylicPlate(W - T, H - T, T, 0, cy, -D * 0.5);
    addAcrylicPlate(2.44, 1.64, 0.056, -0.78, 1.06, D * 0.5 - 0.02);

    const addEdgeRail = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
      const rail = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, d)), this.acrylicEdgeMat!);
      rail.position.set(x, y, z);
      rail.renderOrder = 21;
      this.deckRoot.add(rail);
    };

    const e = 0.018;
    const hw = W * 0.5;
    const hh = H * 0.5;
    const hd = D * 0.5;

    addEdgeRail(W, e, e, 0, cy + hh, hd);
    addEdgeRail(W, e, e, 0, cy - hh, hd);
    addEdgeRail(W, e, e, 0, cy + hh, -hd);
    addEdgeRail(W, e, e, 0, cy - hh, -hd);
    addEdgeRail(e, e, D, -hw, cy + hh, 0);
    addEdgeRail(e, e, D, -hw, cy - hh, 0);
    addEdgeRail(e, e, D, hw, cy + hh, 0);
    addEdgeRail(e, e, D, hw, cy - hh, 0);
    addEdgeRail(e, H, e, -hw, cy, hd);
    addEdgeRail(e, H, e, hw, cy, hd);
    addEdgeRail(e, H, e, -hw, cy, -hd);
    addEdgeRail(e, H, e, hw, cy, -hd);

    const dw = 2.44;
    const dh = 1.64;
    const dcx = -0.78;
    const dcy = 1.06;
    const dz = hd + 0.01;
    addEdgeRail(dw, 0.016, 0.016, dcx, dcy + dh * 0.5, dz);
    addEdgeRail(dw, 0.016, 0.016, dcx, dcy - dh * 0.5, dz);
    addEdgeRail(0.016, dh, 0.016, dcx - dw * 0.5, dcy, dz);
    addEdgeRail(0.016, dh, 0.016, dcx + dw * 0.5, dcy, dz);

    const hexHeadGeo = this.track(new THREE.CylinderGeometry(0.044, 0.044, 0.028, 6));
    const washerGeo = this.track(new THREE.CylinderGeometry(0.062, 0.062, 0.014, 18));

    const addCornerScrew = (x: number, y: number, z: number, axis: 'x' | 'y' | 'z'): void => {
      const grp = new THREE.Group();
      grp.position.set(x, y, z);
      if (axis === 'x') grp.rotation.z = Math.PI * 0.5;
      if (axis === 'z') grp.rotation.x = Math.PI * 0.5;
      grp.add(new THREE.Mesh(washerGeo, matBrushedSilver));
      const head = new THREE.Mesh(hexHeadGeo, matChrome);
      head.position.y = 0.014;
      grp.add(head);
      this.deckRoot.add(grp);
    };

    for (const sx of [-2.18, 2.18]) {
      for (const sz of [-1.02, 1.02]) {
        addCornerScrew(sx, cy + hh + 0.036, sz, 'y');
      }
    }
    for (const sy of [0.28, 1.92]) {
      for (const sz of [-1.02, 1.02]) {
        addCornerScrew(-hw - 0.036, sy, sz, 'x');
      }
    }
    for (const sx of [-2.22, 2.22]) {
      for (const sy of [0.24, 1.96]) {
        addCornerScrew(sx, sy, hd + 0.014, 'z');
      }
    }
  }

  private initLighting(): void {
    const hemi = new THREE.HemisphereLight(0xe4ecf8, 0x383d4a, 1.15);
    this.scene.add(hemi);

    // 1. 棚拍右上方香槟暖光主灯（通透温暖且不令任何高光过曝）
    const key = new THREE.DirectionalLight(0xffe5c6, 1.85);
    key.position.set(4.6, 7.6, 5.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 22;
    key.shadow.camera.left = -4.2;
    key.shadow.camera.right = 4.2;
    key.shadow.camera.top = 4.2;
    key.shadow.camera.bottom = -4.2;
    key.shadow.bias = -0.0005;
    this.scene.add(key);
    this.keyLight = key;

    // 2. 前方广角柔和棚拍补光灯（均匀照亮右侧深钛面板、银色琴键、铝卷盘与黄铜齿轮，不刺白）
    const frontFill = new THREE.DirectionalLight(this.originalFill, 1.48);
    frontFill.position.set(-1.6, 2.0, 8.6);
    this.scene.add(frontFill);
    this.frontFillLight = frontFill;

    // 3. 左侧舱内专享暖银补光（充分点亮左透视铝飞轮与外露紫铜漆包线电机绕组）
    const leftSide = new THREE.PointLight(0xffe4c4, 5.2, 7.2, 1.4);
    leftSide.position.set(-3.3, 1.42, 0.55);
    this.scene.add(leftSide);
    this.leftSideLight = leftSide;

    // 4. 磁带舱内标志性隐藏式冰青柔漫背光
    const bayCyan = new THREE.PointLight(0x36e4ff, 2.4, 3.2, 1.8);
    bayCyan.position.set(-0.76, 1.62, 0.72);
    this.scene.add(bayCyan);
    this.bayCyanLight = bayCyan;

    const baySideCyan = new THREE.PointLight(0x32deff, 2.0, 2.8, 1.8);
    baySideCyan.position.set(0.32, 1.24, 0.76);
    this.scene.add(baySideCyan);
    this.baySideCyanLight = baySideCyan;

    // 5. 右侧 VFD 电平表冰青微弱漫射溢光
    const vfdCyan = new THREE.PointLight(0x36e2ff, 1.25, 2.4, 1.8);
    vfdCyan.position.set(1.34, 1.62, 1.38);
    this.scene.add(vfdCyan);
    this.vfdCyanLight = vfdCyan;
  }

  private updatePaletteAndLights(state: FlagshipRenderParams, audio: RenderAudioFrame): void {
    const bgRgb = hexToRgb01(state.palette.bg, [0.075, 0.075, 0.09]);
    const c2Rgb = hexToRgb01(state.palette.c2, [0.85, 0.61, 0.26]);
    const accRgb = hexToRgb01(state.palette.accent, [0.18, 0.83, 0.75]);

    this.tmpColorA.setRGB(bgRgb[0] * 0.55 + 0.055, bgRgb[1] * 0.55 + 0.06, bgRgb[2] * 0.58 + 0.072);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.tmpColorA);
    }

    if (this.keyLight) {
      this.tmpColorB.setRGB(
        0.95 * 0.68 + c2Rgb[0] * 0.32,
        0.87 * 0.68 + c2Rgb[1] * 0.32,
        0.74 * 0.68 + c2Rgb[2] * 0.32
      );
      this.keyLight.color.copy(this.tmpColorB);
      this.keyLight.intensity = 1.85 + audio.beat * 0.18 * state.intensity;
    }

    if (this.frontFillLight) {
      if (this.fillColorKey !== state.palette.c1) {
        this.fillColorKey = state.palette.c1;
        tintFlagshipColor(this.frontFillLight.color.set(state.palette.c1), this.originalFill, this.defaultFill);
      }
      this.frontFillLight.intensity = 1.48 + audio.mid * 0.15 * state.intensity;
    }
    if (this.leftSideLight) {
      this.leftSideLight.intensity = 5.2 + audio.bass * 0.45 * state.intensity;
    }

    // 更纯净清澈的电光冰青色，在 ACES 色调映射下绝不发白
    this.tmpColorC.setRGB(0.14 * 0.7 + accRgb[0] * 0.3, 0.86 * 0.7 + accRgb[1] * 0.3, 0.98 * 0.7 + accRgb[2] * 0.3);
    const cyanPulse = 0.92 + audio.bass * 0.28 * state.intensity + audio.beat * 0.22 * state.intensity;

    if (this.bayCyanLight) {
      this.bayCyanLight.color.copy(this.tmpColorC);
      this.bayCyanLight.intensity = 2.55 * cyanPulse;
    }
    if (this.baySideCyanLight) {
      this.baySideCyanLight.color.copy(this.tmpColorC);
      this.baySideCyanLight.intensity = 2.0 * cyanPulse;
    }
    if (this.vfdCyanLight) {
      this.vfdCyanLight.color.copy(this.tmpColorC);
      this.vfdCyanLight.intensity = 1.15 + audio.mid * 0.65 * state.intensity;
    }
    for (let i = 0; i < this.vfdIndicatorMats.length; i += 1) {
      const m = this.vfdIndicatorMats[i]!;
      m.color.copy(this.tmpColorC);
      m.emissive.copy(this.tmpColorC);
      m.emissiveIntensity = 2.1 + audio.beat * 0.45;
    }
  }

  private updateVfdMeters(timeSec: number, audio: RenderAudioFrame, intensity: number): void {
    const scaled = Math.max(0.25, intensity);
    const stereoBias = audio.pan * 0.16;
    const flutterL = 0.08 * Math.sin(timeSec * 9.3 + 0.7) + 0.05 * Math.cos(timeSec * 15.1);
    const flutterR = 0.08 * Math.cos(timeSec * 8.7 + 1.9) + 0.05 * Math.sin(timeSec * 14.3);

    const levelL = Math.min(
      1,
      Math.max(0.18, (audio.bass * 0.52 + audio.mid * 0.36 + audio.beat * 0.26) * scaled - stereoBias + flutterL + 0.16)
    );
    const levelR = Math.min(
      1,
      Math.max(0.18, (audio.bass * 0.48 + audio.mid * 0.4 + audio.high * 0.24) * scaled + stereoBias + flutterR + 0.16)
    );

    const litCountL = levelL * VFD_SEGMENTS;
    const litCountR = levelR * VFD_SEGMENTS;
    const peakL = Math.min(VFD_SEGMENTS - 1, Math.floor(litCountL + 1.35 + Math.sin(timeSec * 3.2) * 0.45));
    const peakR = Math.min(VFD_SEGMENTS - 1, Math.floor(litCountR + 1.15 + Math.cos(timeSec * 2.9) * 0.45));

    for (let i = 0; i < VFD_SEGMENTS; i += 1) {
      const isPeakZone = i >= VFD_SEGMENTS - 2;
      const barColor = isPeakZone ? this.tmpVfdHot : this.tmpColorC;

      const matL = this.vfdLeftMats[i]!;
      const litL = i < litCountL || i === peakL;
      if (litL) {
        const edgeFade = i === peakL && i >= litCountL ? 0.78 : 1.0;
        matL.color.copy(barColor);
        matL.emissive.copy(barColor);
        matL.emissiveIntensity = (1.55 + audio.beat * 0.38) * edgeFade;
      } else {
        matL.color.copy(this.tmpVfdOff);
        matL.emissive.copy(this.tmpVfdOff);
        matL.emissiveIntensity = 0.08;
      }

      const matR = this.vfdRightMats[i]!;
      const litR = i < litCountR || i === peakR;
      if (litR) {
        const edgeFade = i === peakR && i >= litCountR ? 0.78 : 1.0;
        matR.color.copy(barColor);
        matR.emissive.copy(barColor);
        matR.emissiveIntensity = (1.55 + audio.beat * 0.38) * edgeFade;
      } else {
        matR.color.copy(this.tmpVfdOff);
        matR.emissive.copy(this.tmpVfdOff);
        matR.emissiveIntensity = 0.08;
      }
    }
  }

  public renderAt(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ): void {
    const renderer = this.renderer;
    if (!renderer || this.isDisposed) return;

    const targetW = Math.max(2, Math.round(width));
    const targetH = Math.max(2, Math.round(height));
    if (this.currentW !== targetW || this.currentH !== targetH) {
      this.currentW = targetW;
      this.currentH = targetH;
      renderer.setSize(targetW, targetH, false);
      this.camera.aspect = targetW / targetH;
      this.camera.updateProjectionMatrix();
    }

    const speed = Math.max(0.1, state.speed);
    const t = timeSec * speed;
    const scaledIntensity = Math.max(0.2, state.intensity);

    for (let i = 0; i < this.rotatingParts.length; i += 1) {
      const part = this.rotatingParts[i]!;
      const angle = t * part.ratio + part.phaseOffset;
      if (part.axis === 'z') {
        part.object.rotation.z = angle;
      } else {
        part.object.rotation.x = angle;
      }
    }

    if (this.playKeyPivot) {
      this.playKeyPivot.rotation.x = 0.14 + audio.beat * 0.015 * scaledIntensity;
    }

    this.updatePaletteAndLights(state, audio);
    this.updateVfdMeters(timeSec, audio, scaledIntensity);

    // 黄金 3/4 商业微距机位（四周留出充裕高级暗房画幅呼吸空间，底部从容托举白色歌词）
    const aspect = targetW / targetH;
    const baseDist = aspect < 1 ? 16.5 : aspect < 1.35 ? 11.5 : 8.15;
    const camPunch = state.postFx.enabled ? state.postFx.cameraPunch : 0;
    const dist = baseDist - (audio.beat * 0.13 + audio.bass * 0.07) * camPunch * scaledIntensity;

    const orbitAzimuth = -0.5 + audio.pan * 0.08 + Math.sin(timeSec * 0.28) * 0.025;
    const elevation = 0.28 + Math.cos(timeSec * 0.22) * 0.014;

    this.camera.position.set(
      Math.sin(orbitAzimuth) * Math.cos(elevation) * dist,
      Math.sin(elevation) * dist + 0.94,
      Math.cos(orbitAzimuth) * Math.cos(elevation) * dist
    );
    this.tmpTarget.set(0.0, 0.92, 0.02);
    this.camera.lookAt(this.tmpTarget);

    configureFlagshipColorOutput(renderer);
    renderer.toneMappingExposure = 1.18 * Math.pow(2, state.exposure * 0.025);

    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }

  public captureFrame(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number,
    mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
    quality = 0.94
  ): string | null {
    if (!this.isSupported || !this.renderer) return null;
    const prevW = this.currentW;
    const prevH = this.currentH;
    try {
      this.renderAt(timeSec, audio, state, width, height);
      this.renderer.getContext().finish();
      return this.canvas.toDataURL(mimeType, quality);
    } finally {
      if (prevW > 0 && prevH > 0 && (prevW !== width || prevH !== height)) {
        this.renderAt(timeSec, audio, state, prevW, prevH);
      }
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    for (let i = 0; i < this.disposables.length; i += 1) {
      this.disposables[i]!.dispose();
    }
    this.disposables.length = 0;
    this.rotatingParts.length = 0;
    this.vfdLeftMats.length = 0;
    this.vfdRightMats.length = 0;
    this.vfdIndicatorMats.length = 0;
    this.scene.traverse((object) => {
      if (object instanceof THREE.Light && 'shadow' in object) {
        const light = object as THREE.DirectionalLight | THREE.SpotLight | THREE.PointLight;
        light.shadow.dispose();
      }
    });
    this.scene.clear();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
  }
}

/** 场景专属的电影后期采样曲线，由统一宿主执行一次。 */
const POST_FRAGMENT_SHADER = `${POST_FX_HEADER}
vec3 extractHighlight(vec3 col) {
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float cyanWeight = max(0.0, col.b * 0.72 + col.g * 0.52 - col.r * 0.85);
  float mask = smoothstep(0.64, 0.99, luma + cyanWeight * 0.42);
  return col * mask;
}

void main() {
  vec2 uv = (gl_FragCoord.xy / max(uRes, vec2(1.0)) - 0.5) / (1.0 + uTransZoom) + 0.5;
  vec2 px = 1.0 / max(uRes, vec2(1.0));
  vec2 centered = uv - 0.5;
  float radial = length(centered);
  float beatClamped = clamp(uBeat, 0.0, 1.2);
  float bassClamped = clamp(uBass, 0.0, 1.2);

  float caAmt = (0.0004 + pow(clamp(uBeat, 0.0, 1.0), 1.65) * 0.005) * uChromatic;
  vec3 col;
  if (caAmt > 0.00012) {
    vec2 dir = centered * (radial * 1.45) * caAmt;
    float r = sampleStage(uv + dir).r;
    float g = sampleStage(uv).g;
    float b = sampleStage(uv - dir).b;
    col = vec3(r, g, b);
  } else {
    col = sampleStage(uv);
  }

  if (uBloom > 0.001) {
    vec2 r1 = px * 2.8;
    vec2 r2 = px * 7.8;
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
    col += glow * uBloom * (0.30 + beatClamped * 0.14);
  }

  float fxPresence = clamp(uBloom * 0.5 + uGrain * 0.5 + uCameraPunch * 0.4, 0.0, 1.0);
  if (fxPresence > 0.001) {
    float vig = smoothstep(1.08, 0.28, radial * (1.10 - bassClamped * 0.04));
    col *= mix(1.0, 0.87 + 0.13 * vig, fxPresence);
  }
  if (abs(uVignetteExtra) > 0.005) {
    float extraVig = smoothstep(0.98, 0.26, radial * 1.15);
    col *= clamp(mix(1.0, 0.44 + 0.56 * extraVig, uVignetteExtra), 0.25, 1.2);
  }

  if (uGrain > 0.001) {
    float filmFrame = floor(uTime * 24.0);
    vec2 seed = gl_FragCoord.xy + vec2(filmFrame * 17.13, filmFrame * 31.71);
    float noise = fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float midShadowWeight = 1.0 - smoothstep(0.6, 1.0, luma) * 0.55;
    col += vec3(noise * uGrain * 0.038 * midShadowWeight);
  }

  col += vec3(0.95, 0.94, 1.0) * uTransFlash;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
