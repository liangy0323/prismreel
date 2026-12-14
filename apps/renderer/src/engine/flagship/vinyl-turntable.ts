import { createRoomMaterial } from './vinyl-room';
import roomUrl from '@/assets/images/stages/vinyl-room.webp';
import { decodeImageUrl } from '@/utils';
import { tintFlagshipColor } from './flagship-color';
import { configureFlagshipColorOutput } from './three-output';
import { POST_FX_HEADER } from '../webgl/post-fx';
import { MUSIC_VISUAL_FLAGSHIPS } from '@prismreel/shared';

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

import { hexToRgb01 } from '../webgl/color';

import {
  createBrushedAluminumMaps,
  createCounterweightDialTexture,
  createDustSpriteTexture,
  createVinylGrooveMaps,
  createVinylLabelTexture,
  createWalnutWoodMaps,
} from './vinyl-textures';
import type {
  DustSeed,
  EnginePalette,
  FlagshipRenderParams,
  FlagshipConstructor,
  FlagshipRenderer,
  FlagshipSceneId,
  RenderAudioFrame,
} from '@/types';

/**
 * 房间和唱机一起就绪后才允许首帧渲染，避免切入时先闪过黑色背景。
 */
export const loadVinylRenderer = async (): Promise<FlagshipConstructor> => {
  const room = await decodeImageUrl(roomUrl);
  return class extends VinylTurntableSceneRenderer {
    public constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = true) {
      super(canvas, room, preserveDrawingBuffer);
    }
  };
};

/**
 * 刻纹的局部坐标随唱片旋转，灯窗倒影则由盘心到片元的世界方向决定。
 * 根据像素覆盖范围衰减高频刻纹，避免远端细纹闪烁。
 */
const addGrooveReflections = (material: THREE.MeshPhysicalMaterial, sweep: THREE.IUniform<number>): void => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sweep = sweep;
    shader.vertexShader =
      'varying vec2 vRadius;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      vRadius = (mat3(modelMatrix) * position).xz;`
      );
    shader.fragmentShader =
      `
      varying vec2 vRadius;
      uniform float sweep;
      float gleam(float d) {
        return exp(-d*d * 35.0) * 0.23 + exp(-d*d * 240.0) + 0.84 * exp(-d*d * 1250.0);
      }
    ` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      float r = length(vRadius) / 1.535;
      vec2 axis = vRadius / max(length(vRadius),0.001);
      // 纹路细节按像素足迹限频，低分辨率下保留分轨与槽壁的连续光带。
      float pitch = r * 106.0 + 0.14*sin(121.0*r);
      float rings = sin(6.28318*pitch);
      float detail = 1.0-smoothstep(.26,.60,fwidth(pitch));
      float etched = .83 + .13*sin(182.0*r) + detail*.48*rings;
      float scratch = sampledDiffuseColor.r;
      etched *= clamp(scratch * 185.0,0.24,1.65);
      // 小半径退刀槽与分轨间隙的高光更弱。
      float tracks = smoothstep(0.38,0.45,r) * (1.0-smoothstep(0.97,0.993,r));
      vec3 amber = vec3(1.0,0.37,0.056);
      vec3 blue = vec3(0.078,0.39,0.84);
      // 随光源变化的是入射方向，唱片转动只改变局部切线细节。
      float left = gleam(axis.x + .635 - (.046 + sweep)*axis.y);
      float right = gleam(axis.x - .38 + .04*axis.y);
      vec2 tangent = vec2(-axis.y,axis.x);
      vec2 lightAxis = normalize(vec2(-.64 + sweep,.77));
      float glint = dot(lightAxis,tangent) + .008*rings*detail;
      float grazing = exp(-950.*glint*glint) * (.28+.11*sin(261.*r));
      vec3 reflection = amber * left * (1.1 + 0.18 * axis.y)
        + mix(blue * 0.38, amber * 0.8, smoothstep(-0.1,0.1,axis.y)) * right;
      reflection += mix(vec3(.12,.24,.42),vec3(1.,.65,.29),smoothstep(-.1,.1,axis.y))*grazing;
      outgoingLight *= .07;
      outgoingLight += reflection * etched * tracks * smoothstep(0.36, 0.99, r);
      #include <opaque_fragment>
    `
      );
  };
};

const DUST_COUNT = 108;
const PLATTER_X = -0.56;
const PLATTER_Z = 0.08;
const DECK_TOP_Y = 0.74;
const PIVOT_X = 1.59;
const PIVOT_Z = -1.15;

/**
 * 确定性双路独立伪随机函数（彻底消除微尘排成斜线的相关伪影）
 */
const seededHash = (index: number, channel: number): number => {
  let h = Math.imul(index + 1, 374761393) ^ Math.imul(channel + 17, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 0xffffffff;
};

/**
 * 创建带精细圆角与顶部倒角的实木矩形轮廓
 */
const createRoundedRectShape = (width: number, depth: number, radius: number): THREE.Shape => {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const r = Math.min(radius, hw, hd);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  return shape;
};

/**
 * 机身金属反射环境。左侧台灯和右后方窗格的方位与房间底景一致。
 */
const buildStudioEnvironment = (renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget => {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060505);

  const addLightPanel = (
    w: number,
    h: number,
    colorHex: number,
    intensity: number,
    pos: [number, number, number],
    lookAt: [number, number, number]
  ): void => {
    const geom = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  };

  // 让窄灯条在车削铝侧面形成明暗分明的竖向高光。
  const center: [number, number, number] = [0, 0.9, 0];
  addLightPanel(5, 2, 0xffbf80, 1.5, [0, 7, 0], center);
  addLightPanel(2.4, 3.4, 0xff881f, 6, [-5, 2, -3], center);
  addLightPanel(0.6, 3.2, 0xffcd78, 12, [-4, 1.6, 3], center);
  addLightPanel(3.8, 1.5, 0xe6834c, 1.6, [-2, 1.7, 6], center);
  addLightPanel(0.38, 3, 0xffae52, 9, [3, 1.8, 5], center);
  addLightPanel(1.5, 3, 0xfaa571, 1.7, [6, 1.5, 1], center);
  addLightPanel(1.2, 2.6, 0x56adff, 3.4, [5, 2, -4], center);
  addLightPanel(2.6, 2, 0x468ed4, 2.2, [1.4, 2.7, -6], center);
  addLightPanel(12, 12, 0x6f3824, 0.58, [0, -4, 0], center);

  const envTarget = pmrem.fromScene(envScene, 0.04);

  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
  pmrem.dispose();

  return envTarget;
};

/**
 * 午夜黑胶。固定机位拍摄三维唱机，背景使用去除唱机后的雨夜房间底图。
 */
class VinylTurntableSceneRenderer implements FlagshipRenderer {
  public readonly postFragmentShader = POST_FRAGMENT_SHADER;
  public readonly sceneId: FlagshipSceneId = 'vinyl-turntable-3d';
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer | null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(25.5, 16 / 9, 0.1, 40);

  private envTarget: THREE.WebGLRenderTarget | null = null;

  private readonly turntableRoot = new THREE.Group();
  private readonly rotatingPlatterGroup = new THREE.Group();
  private readonly tonearmPivotGroup = new THREE.Group();

  private keySpotLight: THREE.SpotLight | null = null;
  private readonly sweep = { value: 0 };
  private readonly room = new THREE.Texture();
  private readonly roomMaterial = createRoomMaterial(this.room);
  private rimLight: THREE.DirectionalLight | null = null;
  private warmBounceLight: THREE.PointLight | null = null;
  private labelMaterial: THREE.MeshStandardMaterial | null = null;
  private backdropKey = '';
  private readonly originalBackdrop = new THREE.Color(0x11100e);
  private readonly defaultBackdrop = new THREE.Color(MUSIC_VISUAL_FLAGSHIPS['vinyl-turntable-3d'].palette.bg);
  private labelPaletteKey = '';

  private dustGeometry: THREE.BufferGeometry | null = null;
  private dustMaterial: THREE.PointsMaterial | null = null;
  private readonly dustSeeds: DustSeed[] = [];
  private dustPositions: Float32Array | null = null;

  private readonly disposableTextures: THREE.Texture[] = [];
  private readonly disposableGeometries: THREE.BufferGeometry[] = [];
  private readonly disposableMaterials: THREE.Material[] = [];

  private isDisposed = false;

  public constructor(canvas: HTMLCanvasElement, room: HTMLImageElement, preserveDrawingBuffer = true) {
    this.room.image = room;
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
      console.error('[PrismReel Engine] Three.js WebGLRenderer 初始化失败:', error);
    }

    this.renderer = renderer;
    if (renderer) {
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

  private trackGeometry<T extends THREE.BufferGeometry>(geom: T): T {
    this.disposableGeometries.push(geom);
    return geom;
  }

  private trackMaterial<T extends THREE.Material>(mat: T): T {
    this.disposableMaterials.push(mat);
    return mat;
  }

  private trackTexture<T extends THREE.Texture>(tex: T): T {
    this.disposableTextures.push(tex);
    return tex;
  }

  private initScene(renderer: THREE.WebGLRenderer): void {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    this.trackTexture(this.room);
    this.room.colorSpace = THREE.SRGBColorSpace;
    this.room.needsUpdate = true;
    const roomPlane = new THREE.Mesh(
      this.trackGeometry(new THREE.PlaneGeometry(2, 2)),
      this.trackMaterial(this.roomMaterial)
    );
    roomPlane.frustumCulled = false;
    roomPlane.renderOrder = 1;
    this.scene.add(roomPlane);
    this.scene.fog = new THREE.FogExp2(this.originalBackdrop, 0.018);

    this.envTarget = buildStudioEnvironment(renderer);
    this.scene.environment = this.envTarget.texture;

    this.buildTurntableModel();
    this.buildLightingAndAtmosphere();
  }

  private buildTurntableModel(): void {
    this.turntableRoot.rotation.y = 0.035;
    // 以主轴为世界原点，盘面反光和相机都以此为基准。
    this.turntableRoot.position.set(-PLATTER_X, 0, -PLATTER_Z).applyQuaternion(this.turntableRoot.quaternion);
    this.scene.add(this.turntableRoot);

    const walnut = createWalnutWoodMaps();
    walnut.map.repeat.set(0.32, 0.34);
    walnut.roughnessMap.repeat.set(0.32, 0.34);
    walnut.bumpMap.repeat.set(0.32, 0.34);
    this.trackTexture(walnut.map);
    this.trackTexture(walnut.roughnessMap);
    this.trackTexture(walnut.bumpMap);

    const aluminum = createBrushedAluminumMaps();
    this.trackTexture(aluminum.map);
    this.trackTexture(aluminum.roughnessMap);
    this.trackTexture(aluminum.bumpMap);

    const vinylMaps = createVinylGrooveMaps();
    this.trackTexture(vinylMaps.map);
    this.trackTexture(vinylMaps.roughnessMap);
    this.trackTexture(vinylMaps.bumpMap);
    this.trackTexture(vinylMaps.anisotropyMap);

    const dialTex = this.trackTexture(createCounterweightDialTexture());

    // 胡桃木漆面、拉丝金属与唱臂共用同一组环境光。
    const walnutMat = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        map: walnut.map,
        roughnessMap: walnut.roughnessMap,
        bumpMap: walnut.bumpMap,
        bumpScale: 0.019,
        color: new THREE.Color(0xd4996e),
        roughness: 0.91,
        metalness: 0.02,
        clearcoat: 0.18,
        clearcoatRoughness: 0.36,
        envMapIntensity: 0.85,
      })
    );

    // 漆面与台面共用窗灯的颜色，仍保留木纹法线、阴影和机身倒角。
    walnutMat.onBeforeCompile = (shader) => {
      shader.uniforms.room = { value: this.room };
      shader.vertexShader =
        'varying vec3 deckPos;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n deckPos = position;');
      shader.fragmentShader =
        'uniform sampler2D room; varying vec3 deckPos;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          vec2 deck = deckPos.xz;
          vec2 tableUv = vec2(0.09 + (deck.x + 2.73) * 0.165, 0.25 - deck.y * 0.1 + (0.526-deckPos.y) * 0.23);
          vec3 lacquer = texture2D(room, tableUv).rgb;
          float edge = distance(deck,vec2(${PLATTER_X},${PLATTER_Z}));
          float shade = smoothstep(1.63, 1.85, edge);
          shade *= smoothstep(0.415,0.59,distance(deck,vec2(${PIVOT_X},${PIVOT_Z})));
          shade *= smoothstep(0.175,0.29,distance(deck,vec2(0.24,1.69)));
          float side = smoothstep(0.43, 0.53, deckPos.y);
          float fibre = clamp((sampledDiffuseColor.r-.088)*3.6,-.24,.32);
          vec3 grain = outgoingLight*.58+lacquer*mix(.086,.31,side)*(1.+fibre);
          outgoingLight = grain * (.12 + .88 * shade);
          #include <opaque_fragment>
        `
        );
    };

    const blackAnodizedMat = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0x675347),
        metalness: 0.58,
        roughness: 0.38,
        clearcoat: 0.22,
        clearcoatRoughness: 0.3,
        envMapIntensity: 1.45,
      })
    );

    const matteDarkMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x1c1e22),
        metalness: 0.3,
        roughness: 0.68,
      })
    );

    const satinSteelMat = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xe6eaef),
        metalness: 0.92,
        roughness: 0.22,
        clearcoat: 0.26,
        clearcoatRoughness: 0.18,
        envMapIntensity: 1.45,
      })
    );

    const brushedAluMat = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        map: aluminum.map,
        roughnessMap: aluminum.roughnessMap,
        bumpMap: aluminum.bumpMap,
        bumpScale: 0.012,
        color: new THREE.Color(0xf8d0a2),
        metalness: 0.89,
        roughness: 0.34,
        clearcoat: 0.06,
        clearcoatRoughness: 0.36,
        envMapIntensity: 1.6,
      })
    );

    const satinChamferMat = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xc8cdd4),
        metalness: 0.82,
        roughness: 0.28,
        clearcoat: 0.14,
        clearcoatRoughness: 0.26,
        envMapIntensity: 1.0,
      })
    );

    const polishedChromeMat = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xdce1e8),
        metalness: 0.92,
        roughness: 0.18,
        clearcoat: 0.24,
        clearcoatRoughness: 0.16,
        envMapIntensity: 1.15,
      })
    );

    const gunmetalMat = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xb6a28f),
        metalness: 0.86,
        roughness: 0.26,
        clearcoat: 0.24,
        clearcoatRoughness: 0.2,
        envMapIntensity: 1.55,
      })
    );

    // 圆柱和倒角从观察方向反射灯罩、窗格与窄条高光。
    for (const metal of [
      brushedAluMat,
      satinChamferMat,
      satinSteelMat,
      gunmetalMat,
      blackAnodizedMat,
      polishedChromeMat,
    ]) {
      metal.onBeforeCompile = (shader) => {
        shader.uniforms.room = { value: this.room };
        shader.fragmentShader =
          'uniform sampler2D room;\n' +
          shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `
            vec3 ray = reflect(-normalize(vViewPosition),normal);
            float side = ray.x;
            vec2 roomUv = vec2(0.5 + 0.45*side, 0.77 + 0.19 * ray.y);
            vec3 reflected = textureLod(room,roomUv,3.6).rgb;
            // 细亮边在窄管上会小于单个像素，按屏幕法线变化量扩展并降低峰值。
            float width = .024 + min(.18, fwidth(side)*.47);
            float lamp = exp(-abs(side+.37)/width);
            float windowEdge = exp(-abs(side-.85)/width);
            vec3 gleam = (vec3(1.,.58,.22)*lamp+vec3(.47,.72,1.)*windowEdge)*(.067/width);
            outgoingLight = outgoingLight * 0.57 + (reflected * 1.25 + gleam) * diffuseColor.rgb;
            #include <opaque_fragment>
          `
          );
      };
    }

    const copperWireMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xc98b55),
        metalness: 0.92,
        roughness: 0.28,
      })
    );

    /* ==================== 1. 北美黑胡桃木机身与减震脚垫 ==================== */
    const footGeom = this.trackGeometry(new THREE.CylinderGeometry(0.24, 0.28, 0.13, 32));
    const footCoords: readonly [number, number][] = [
      [-2.14, -1.62],
      [2.14, -1.62],
      [-2.14, 1.62],
      [2.14, 1.62],
    ];
    for (const [fx, fz] of footCoords) {
      const foot = new THREE.Mesh(footGeom, matteDarkMat);
      foot.position.set(fx, 0.065, fz);
      foot.castShadow = true;
      foot.receiveShadow = true;
      this.turntableRoot.add(foot);
    }

    // 底部隐藏式黑铝裙边
    const skirt = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(5.12, 0.1, 4.02)), matteDarkMat);
    skirt.position.set(0, 0.14, 0);
    skirt.castShadow = true;
    this.turntableRoot.add(skirt);

    // 倒角北美黑胡桃木主机身（顶面精确落位 DECK_TOP_Y = 0.74）
    const plinthShape = createRoundedRectShape(5.38, 4.28, 0.055);
    const plinthGeom = this.trackGeometry(
      new THREE.ExtrudeGeometry(plinthShape, {
        depth: 0.49,
        bevelEnabled: true,
        bevelThickness: 0.036,
        bevelSize: 0.036,
        bevelSegments: 4,
        curveSegments: 12,
      })
    );
    plinthGeom.rotateX(-Math.PI * 0.5);
    // 拉伸体原始 Y 范围为 [-0.036, 0.526]，向上平移至顶面恰好为 0.74
    const plinthMesh = new THREE.Mesh(plinthGeom, walnutMat);
    plinthMesh.position.set(0, DECK_TOP_Y - 0.526, 0);
    plinthMesh.castShadow = true;
    plinthMesh.receiveShadow = true;
    this.turntableRoot.add(plinthMesh);

    // 转盘底凹槽暗影井（制造转盘悬浮于木面 2mm 的精准工业装配间隙）
    const wellMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(1.66, 1.66, 0.012, 144)),
      matteDarkMat
    );
    wellMesh.position.set(PLATTER_X, DECK_TOP_Y + 0.002, PLATTER_Z);
    wellMesh.receiveShadow = true;
    this.turntableRoot.add(wellMesh);

    /* ==================== 2. CNC 拉丝铝合金厚转盘 + 180g 黑胶唱片 ==================== */
    this.rotatingPlatterGroup.position.set(PLATTER_X, DECK_TOP_Y + 0.018, PLATTER_Z);
    this.turntableRoot.add(this.rotatingPlatterGroup);

    // 车削剖面铝合金转盘本体
    const platterPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(1.58, 0.0),
      new THREE.Vector2(1.66, 0.025),
      new THREE.Vector2(1.66, 0.196),
      new THREE.Vector2(1.644, 0.208),
      new THREE.Vector2(1.56, 0.208),
      new THREE.Vector2(1.555, 0.194),
      new THREE.Vector2(0.0, 0.194),
    ];
    const platterGeom = this.trackGeometry(new THREE.LatheGeometry(platterPoints, 128));
    const platterMesh = new THREE.Mesh(platterGeom, brushedAluMat);
    platterMesh.castShadow = true;
    platterMesh.receiveShadow = true;
    this.rotatingPlatterGroup.add(platterMesh);

    // 顶部 45° 缎面精车斜边圈（柔和细银高光，绝不刺眼爆白）
    const chamferPoints = [new THREE.Vector2(1.661, 0.196), new THREE.Vector2(1.644, 0.21)];
    const chamferMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.LatheGeometry(chamferPoints, 128)),
      satinChamferMat
    );
    this.rotatingPlatterGroup.add(chamferMesh);

    // 两道车削槽共用剖面，外沿留出一圈窄铜线。
    const trim = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(1.662, 1.662, 0.012, 160, 1, true)),
      copperWireMat
    );
    trim.position.y = 0.14;
    this.rotatingPlatterGroup.add(trim);
    const groove = this.trackGeometry(new THREE.CylinderGeometry(1.662, 1.662, 0.006, 160, 1, true));
    for (const y of [0.05, 0.067]) {
      const band = new THREE.Mesh(groove, matteDarkMat);
      band.position.y = y;
      this.rotatingPlatterGroup.add(band);
    }

    // 黑色防滑避震橡胶垫
    const matMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(1.565, 1.565, 0.024, 96)),
      matteDarkMat
    );
    matMesh.position.y = 0.208;
    matMesh.receiveShadow = true;
    this.rotatingPlatterGroup.add(matMesh);

    // 180g 黑胶唱片圆饼侧面与外缘圆润导槽唇边
    const vinylBodyMat = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0x0b0b0d),
        roughness: 0.18,
        metalness: 0.12,
        clearcoat: 0.9,
        clearcoatRoughness: 0.1,
      })
    );
    const vinylEdge = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(1.54, 1.54, 0.024, 128)),
      vinylBodyMat
    );
    vinylEdge.position.y = 0.232;
    vinylEdge.castShadow = true;
    vinylEdge.receiveShadow = true;
    this.rotatingPlatterGroup.add(vinylEdge);

    const vinylLip = new THREE.Mesh(this.trackGeometry(new THREE.TorusGeometry(1.532, 0.011, 14, 128)), vinylBodyMat);
    vinylLip.rotation.x = Math.PI * 0.5;
    vinylLip.scale.set(1, 1, 0.8);
    vinylLip.position.y = 0.242;
    this.rotatingPlatterGroup.add(vinylLip);

    // 黑胶唱片顶面（径向切线各向异性 + 220 圈同心音槽，低调温润的丝绒光蝶反光）
    const vinylTopMat = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xe6e6e8),
        map: vinylMaps.map,
        roughnessMap: vinylMaps.roughnessMap,
        bumpMap: vinylMaps.bumpMap,
        bumpScale: 0.0068,
        metalness: 0.1,
        roughness: 0.56,
        anisotropy: 0.74,
        anisotropyMap: vinylMaps.anisotropyMap,
        clearcoat: 0.23,
        clearcoatRoughness: 0.2,
        envMapIntensity: 0.44,
      })
    );
    addGrooveReflections(vinylTopMat, this.sweep);
    const vinylTop = new THREE.Mesh(this.trackGeometry(new THREE.CircleGeometry(1.535, 128)), vinylTopMat);
    vinylTop.rotation.x = -Math.PI * 0.5;
    vinylTop.position.y = 0.2455;
    vinylTop.receiveShadow = true;
    this.rotatingPlatterGroup.add(vinylTop);

    // 复古古铜棕中心厂牌纸标（随色板动态微调，保持高级温润哑光纸感）
    const defaultLabelTex = this.trackTexture(
      createVinylLabelTexture({ bg: '#14110f', c1: '#6e492c', c2: '#e8ae4c', accent: '#f0be69' })
    );
    this.labelPaletteKey = '#6e492c|#e8ae4c|#f0be69';
    this.labelMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: defaultLabelTex,
        color: 0xffdda8,
        roughness: 0.82,
        metalness: 0.02,
        bumpMap: vinylMaps.bumpMap,
        bumpScale: 0.001,
        envMapIntensity: 0.95,
      })
    );
    const labelMesh = new THREE.Mesh(this.trackGeometry(new THREE.CircleGeometry(0.545, 72)), this.labelMaterial);
    labelMesh.rotation.x = -Math.PI * 0.5;
    labelMesh.position.y = 0.2475;
    labelMesh.receiveShadow = true;
    this.rotatingPlatterGroup.add(labelMesh);

    // 精车不锈钢主轴（精致克制比例，带锥形圆顶与小台阶轴肩）
    const spindlePoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.044, 0.0),
      new THREE.Vector2(0.04, 0.018),
      new THREE.Vector2(0.032, 0.024),
      new THREE.Vector2(0.031, 0.115),
      new THREE.Vector2(0.022, 0.142),
      new THREE.Vector2(0.008, 0.154),
      new THREE.Vector2(0.0, 0.156),
    ];
    const spindleMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.LatheGeometry(spindlePoints, 32)),
      polishedChromeMat
    );
    spindleMesh.position.set(PLATTER_X, DECK_TOP_Y + 0.264, PLATTER_Z);
    spindleMesh.castShadow = true;
    this.turntableRoot.add(spindleMesh);

    /* ==================== 3. 精密 S 型唱臂机械总成（20+ 真实机械件） ==================== */
    const mount = new THREE.Group();
    mount.position.set(PIVOT_X, DECK_TOP_Y, PIVOT_Z);
    this.turntableRoot.add(mount);
    const tonearmBaseGroup = new THREE.Group();
    tonearmBaseGroup.scale.set(0.76, 1, 0.76);
    mount.add(tonearmBaseGroup);

    // 3.1 阶梯状重型哑光黑铝合金底座法兰 + 3 颗六角沉头螺钉
    const flange1 = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.56, 0.6, 0.068, 48)),
      blackAnodizedMat
    );
    flange1.position.y = 0.034;
    flange1.castShadow = true;
    flange1.receiveShadow = true;
    tonearmBaseGroup.add(flange1);

    const flange2 = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.43, 0.47, 0.075, 48)),
      blackAnodizedMat
    );
    flange2.position.y = 0.105;
    flange2.castShadow = true;
    tonearmBaseGroup.add(flange2);

    const vtaCollar = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.3, 0.33, 0.17, 48)),
      blackAnodizedMat
    );
    vtaCollar.position.y = 0.225;
    vtaCollar.castShadow = true;
    tonearmBaseGroup.add(vtaCollar);

    const screwGeom = this.trackGeometry(new THREE.CylinderGeometry(0.034, 0.034, 0.024, 6));
    for (let i = 0; i < 3; i += 1) {
      const ang = (i * Math.PI * 2) / 3 + 0.55;
      const screw = new THREE.Mesh(screwGeom, gunmetalMat);
      screw.position.set(Math.cos(ang) * 0.5, 0.072, Math.sin(ang) * 0.5);
      tonearmBaseGroup.add(screw);
    }

    // 3.2 抗滑（Anti-Skate）滚花微调拨盘 + 侧翼托架
    const skateArm = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.32, 0.06, 0.18)), blackAnodizedMat);
    skateArm.position.set(0.24, 0.19, 0.15);
    skateArm.rotation.y = -0.35;
    tonearmBaseGroup.add(skateArm);

    const skateDial = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.115, 0.12, 0.11, 32)),
      blackAnodizedMat
    );
    skateDial.position.set(0.36, 0.26, 0.2);
    skateDial.castShadow = true;
    tonearmBaseGroup.add(skateDial);

    const skateRing = new THREE.Mesh(this.trackGeometry(new THREE.TorusGeometry(0.116, 0.008, 10, 32)), gunmetalMat);
    skateRing.rotation.x = Math.PI * 0.5;
    skateRing.position.set(0.36, 0.312, 0.2);
    tonearmBaseGroup.add(skateRing);

    // 3.3 抬臂拨杆（Cueing Lever）与唱臂停靠锁扣架
    const cuePost = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.04, 0.048, 0.25, 16)),
      blackAnodizedMat
    );
    cuePost.position.set(-0.08, 0.24, 0.34);
    tonearmBaseGroup.add(cuePost);

    const cueArc = new THREE.Mesh(
      this.trackGeometry(new THREE.TorusGeometry(0.18, 0.016, 10, 24, Math.PI * 0.65)),
      blackAnodizedMat
    );
    cueArc.rotation.x = Math.PI * 0.5;
    cueArc.rotation.z = 1.9;
    cueArc.position.set(-0.22, 0.36, 0.26);
    tonearmBaseGroup.add(cueArc);

    const cueLeverStick = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.014, 0.014, 0.32, 12)),
      satinSteelMat
    );
    cueLeverStick.rotation.z = Math.PI * 0.5;
    cueLeverStick.rotation.y = -0.3;
    cueLeverStick.position.set(0.12, 0.17, 0.38);
    tonearmBaseGroup.add(cueLeverStick);

    const restPost = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.03, 0.036, 0.28, 16)),
      blackAnodizedMat
    );
    restPost.position.set(-0.34, 0.22, 0.18);
    tonearmBaseGroup.add(restPost);

    const restHook = new THREE.Mesh(
      this.trackGeometry(new THREE.TorusGeometry(0.055, 0.016, 10, 18, Math.PI * 1.2)),
      blackAnodizedMat
    );
    restHook.rotation.z = Math.PI * 0.9;
    restHook.rotation.y = 0.7;
    restHook.position.set(-0.34, 0.37, 0.18);
    tonearmBaseGroup.add(restHook);

    // 3.4 可微幅共振的唱臂枢轴组（中心位于基座上方 0.54，即世界 Y = 1.28）
    this.tonearmPivotGroup.position.set(0, 0.54, 0);
    mount.add(this.tonearmPivotGroup);

    // 3.4a 工业雕塑感 U 型云台外框与精密横轴轴承螺钉
    const gimbalGroup = new THREE.Group();
    // 云台与后端配重连杆严格对齐唱臂管起始切线方向，贯穿轴承零折角
    const armAxisYaw = Math.atan2(-0.34, 0.42);
    gimbalGroup.rotation.y = armAxisYaw;
    gimbalGroup.scale.setScalar(0.84);
    this.tonearmPivotGroup.add(gimbalGroup);

    const yokeLeft = new THREE.Mesh(
      this.trackGeometry(new RoundedBoxGeometry(0.085, 0.36, 0.24, 2, 0.016)),
      blackAnodizedMat
    );
    yokeLeft.position.set(-0.22, 0.01, 0);
    yokeLeft.castShadow = true;
    gimbalGroup.add(yokeLeft);

    const yokeRight = new THREE.Mesh(
      this.trackGeometry(new RoundedBoxGeometry(0.085, 0.36, 0.24, 2, 0.016)),
      blackAnodizedMat
    );
    yokeRight.position.set(0.22, 0.01, 0);
    yokeRight.castShadow = true;
    gimbalGroup.add(yokeRight);

    const yokeTop = new THREE.Mesh(
      this.trackGeometry(new RoundedBoxGeometry(0.525, 0.085, 0.24, 2, 0.016)),
      blackAnodizedMat
    );
    yokeTop.position.set(0, 0.2, 0);
    yokeTop.castShadow = true;
    gimbalGroup.add(yokeTop);

    const yokeBottom = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.21, 0.24, 0.14, 32)),
      blackAnodizedMat
    );
    yokeBottom.position.set(0, -0.2, 0);
    gimbalGroup.add(yokeBottom);

    // 内轴承方块 + 左右金属轴心螺钉 + 顶部轴承盖
    const innerGimbal = new THREE.Mesh(
      this.trackGeometry(new RoundedBoxGeometry(0.34, 0.29, 0.32, 2, 0.024)),
      gunmetalMat
    );
    innerGimbal.castShadow = true;
    gimbalGroup.add(innerGimbal);

    const sideBearingGeom = this.trackGeometry(new THREE.CylinderGeometry(0.058, 0.058, 0.58, 24));
    sideBearingGeom.rotateZ(Math.PI * 0.5);
    const sideBearing = new THREE.Mesh(sideBearingGeom, gunmetalMat);
    gimbalGroup.add(sideBearing);

    const topBearingCap = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.068, 0.078, 0.04, 24)),
      gunmetalMat
    );
    topBearingCap.position.set(0, 0.255, 0);
    gimbalGroup.add(topBearingCap);

    // 轴承前方的金属套环包住臂管。
    const bearing = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.068, 0.095, 0.085, 32)),
      polishedChromeMat
    );
    bearing.rotation.x = Math.PI / 2;
    bearing.position.z = 0.186;
    gimbalGroup.add(bearing);

    // 3.4b 后端配重连杆 + 清晰针压游标刻度环 + 拉丝钛灰配重圆柱
    const rearStubGeom = this.trackGeometry(new THREE.CylinderGeometry(0.042, 0.046, 0.66, 20));
    rearStubGeom.rotateX(Math.PI * 0.5);
    const rearStub = new THREE.Mesh(rearStubGeom, satinSteelMat);
    rearStub.position.set(0, 0.02, -0.34);
    rearStub.castShadow = true;
    gimbalGroup.add(rearStub);

    // 针压游标刻度环（清晰白刻度面向镜头）
    const dialMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: dialTex,
        roughness: 0.45,
        metalness: 0.35,
      })
    );
    const dialRingGeom = this.trackGeometry(new THREE.CylinderGeometry(0.172, 0.172, 0.13, 40, 1, true));
    dialRingGeom.rotateX(Math.PI * 0.5);
    const dialRing = new THREE.Mesh(dialRingGeom, dialMat);
    dialRing.position.set(0, 0.02, -0.34);
    gimbalGroup.add(dialRing);

    const dialCapFront = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.174, 0.174, 0.016, 40)),
      gunmetalMat
    );
    dialCapFront.rotation.x = Math.PI * 0.5;
    dialCapFront.position.set(0, 0.02, -0.27);
    gimbalGroup.add(dialCapFront);

    // 重型拉丝金属配重块
    const cwBodyGeom = this.trackGeometry(new THREE.CylinderGeometry(0.185, 0.185, 0.3, 40));
    cwBodyGeom.rotateX(Math.PI * 0.5);
    const cwBody = new THREE.Mesh(cwBodyGeom, gunmetalMat);
    cwBody.position.set(0, 0.02, -0.555);
    cwBody.castShadow = true;
    gimbalGroup.add(cwBody);

    const cwEndBevel = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.155, 0.185, 0.045, 40)),
      brushedAluMat
    );
    cwEndBevel.rotation.x = Math.PI * 0.5;
    cwEndBevel.position.set(0, 0.02, -0.725);
    gimbalGroup.add(cwEndBevel);

    // 3.4c 经典 S 型金属唱臂管（从云台优雅弯折，末段水平切向汇入唱头锁紧环）
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(-0.34, -0.025, 0.42),
      new THREE.Vector3(-0.51, -0.068, 0.94),
      new THREE.Vector3(-0.69, -0.115, 1.53),
      new THREE.Vector3(-1.02, -0.115, 1.86),
    ]);
    const armTubeGeom = this.trackGeometry(new THREE.TubeGeometry(armCurve, 64, 0.043, 20, false));
    const armTube = new THREE.Mesh(armTubeGeom, satinSteelMat);
    armTube.castShadow = true;
    this.tonearmPivotGroup.add(armTube);

    // 唱臂管末端 SME 滚花锁紧环（纯水平偏航对齐曲线末段，绝无侧倾翻滚）
    const endPoint = armCurve.getPoint(1);
    const endTangent = armCurve.getTangent(1).normalize();
    const headshellGroup = new THREE.Group();
    headshellGroup.position.copy(endPoint);
    headshellGroup.rotation.order = 'YXZ';
    headshellGroup.rotation.set(0, Math.atan2(endTangent.x, endTangent.z), 0);
    this.tonearmPivotGroup.add(headshellGroup);

    const smeCollar = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.062, 0.058, 0.11, 24)),
      gunmetalMat
    );
    smeCollar.rotation.x = Math.PI * 0.5;
    smeCollar.position.z = 0.03;
    smeCollar.castShadow = true;
    headshellGroup.add(smeCollar);

    const smeGrooveRing = new THREE.Mesh(
      this.trackGeometry(new THREE.TorusGeometry(0.061, 0.006, 8, 24)),
      polishedChromeMat
    );
    smeGrooveRing.position.z = 0.06;
    headshellGroup.add(smeGrooveRing);

    // 3.4d 三孔镂空哑光黑 CNC 唱头壳（100% 复刻封面极具工业美感的镂空唱头壳 + 弯折指柄）
    const hsRailGeom = this.trackGeometry(new RoundedBoxGeometry(0.044, 0.044, 0.46, 2, 0.006));
    const hsLeftRail = new THREE.Mesh(hsRailGeom, blackAnodizedMat);
    hsLeftRail.position.set(-0.078, 0.012, 0.31);
    hsLeftRail.castShadow = true;
    headshellGroup.add(hsLeftRail);

    const hsRightRail = new THREE.Mesh(hsRailGeom, blackAnodizedMat);
    hsRightRail.position.set(0.078, 0.012, 0.31);
    hsRightRail.castShadow = true;
    headshellGroup.add(hsRightRail);

    // 4 道横桥形成 3 枚清晰透光矩形镂空窗
    const bridgeZ = [0.11, 0.24, 0.37, 0.51];
    const bridgeGeom = this.trackGeometry(new RoundedBoxGeometry(0.2, 0.044, 0.056, 2, 0.005));
    for (const bz of bridgeZ) {
      const bridge = new THREE.Mesh(bridgeGeom, blackAnodizedMat);
      bridge.position.set(0, 0.012, bz);
      bridge.castShadow = true;
      headshellGroup.add(bridge);
    }

    // 两侧倾斜加强裙翼
    const sideWingGeom = this.trackGeometry(new THREE.BoxGeometry(0.018, 0.075, 0.42));
    const leftWing = new THREE.Mesh(sideWingGeom, blackAnodizedMat);
    leftWing.position.set(-0.095, -0.018, 0.3);
    headshellGroup.add(leftWing);

    const rightWing = new THREE.Mesh(sideWingGeom, blackAnodizedMat);
    rightWing.position.set(0.095, -0.018, 0.3);
    headshellGroup.add(rightWing);

    // 唱头壳前部安装螺钉（2 枚精致亮银顶钉）
    const hsScrewGeom = this.trackGeometry(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 12));
    for (const sx of [-0.045, 0.045]) {
      const s = new THREE.Mesh(hsScrewGeom, polishedChromeMat);
      s.position.set(sx, 0.038, 0.37);
      headshellGroup.add(s);
    }

    // 侧伸弧形抬臂指柄（Finger Lift，向唱盘外侧 +X 方向自然探出）
    const fingerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.095, -0.005, 0.26),
      new THREE.Vector3(0.2, -0.012, 0.27),
      new THREE.Vector3(0.27, 0.024, 0.32),
      new THREE.Vector3(0.3, 0.048, 0.35),
    ]);
    const fingerLift = new THREE.Mesh(
      this.trackGeometry(new THREE.TubeGeometry(fingerCurve, 20, 0.012, 10, false)),
      blackAnodizedMat
    );
    fingerLift.castShadow = true;
    headshellGroup.add(fingerLift);

    // 3.4e 动磁唱头本体 + 银灰鼻甲 + 细铜导线 + 金刚石唱针（精准轻触黑胶沟槽顶面 Y=1.0035）
    const cartBody = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.148, 0.098, 0.27)), matteDarkMat);
    cartBody.position.set(0, -0.062, 0.37);
    cartBody.castShadow = true;
    headshellGroup.add(cartBody);

    const cartNose = new THREE.Mesh(
      this.trackGeometry(new RoundedBoxGeometry(0.14, 0.084, 0.11, 2, 0.009)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          emissive: 0xb54c04,
          emissiveIntensity: 0.54,
          color: 0xe79524,
          roughness: 0.34,
          metalness: 0.24,
        })
      )
    );
    cartNose.position.set(0, -0.074, 0.49);
    cartNose.rotation.x = 0.26;
    cartNose.castShadow = true;
    headshellGroup.add(cartNose);

    // 唱头后方 2 根微弧细铜引线（镜头近景质感点睛之笔）
    for (const wx of [-0.035, 0.035]) {
      const wireCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(wx, -0.052, 0.24),
        new THREE.Vector3(wx * 1.4, -0.078, 0.17),
        new THREE.Vector3(wx * 0.7, -0.02, 0.09),
      ]);
      const wire = new THREE.Mesh(
        this.trackGeometry(new THREE.TubeGeometry(wireCurve, 12, 0.006, 8, false)),
        copperWireMat
      );
      headshellGroup.add(wire);
    }

    // 微型铝合金针杆与金刚石唱针尖端（尖端底面精确落位 Y = 1.165 - 0.148 - 0.014 = 1.003）
    const cantilever = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.004, 0.006, 0.072, 8)),
      polishedChromeMat
    );
    cantilever.position.set(0, -0.128, 0.49);
    cantilever.rotation.x = -0.58;
    headshellGroup.add(cantilever);

    const stylusTip = new THREE.Mesh(
      this.trackGeometry(new THREE.ConeGeometry(0.009, 0.028, 10)),
      this.trackMaterial(
        new THREE.MeshPhysicalMaterial({
          color: 0xffefda,
          metalness: 0.24,
          roughness: 0.08,
          ior: 2.36,
          clearcoat: 0.75,
          clearcoatRoughness: 0.06,
          envMapIntensity: 2.4,
        })
      )
    );
    stylusTip.position.set(0, -0.148, 0.514);
    stylusTip.rotation.x = Math.PI;
    headshellGroup.add(stylusTip);

    /* ==================== 4. 机身面板精密控键（左前双旋钮 + 右前拨杆旋钮 + 左后 45 转垫块） ==================== */
    // 4.1 前左主旋钮（阶梯暗座 + 黑铝柱 + 拉丝顶面）
    const leftKnobGroup = new THREE.Group();
    leftKnobGroup.position.set(-2.4, DECK_TOP_Y, 1.68);
    this.turntableRoot.add(leftKnobGroup);

    const lkCollar = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.22, 0.24, 0.035, 36)),
      matteDarkMat
    );
    lkCollar.position.y = 0.017;
    leftKnobGroup.add(lkCollar);

    const lkBody = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.185, 0.19, 0.145, 40)),
      blackAnodizedMat
    );
    lkBody.position.y = 0.105;
    lkBody.castShadow = true;
    leftKnobGroup.add(lkBody);

    const lkTop = new THREE.Mesh(this.trackGeometry(new THREE.CylinderGeometry(0.168, 0.184, 0.016, 40)), gunmetalMat);
    lkTop.position.y = 0.184;
    leftKnobGroup.add(lkTop);

    // 前左小按钮
    const smallBtnGroup = new THREE.Group();
    smallBtnGroup.position.set(-2.31, DECK_TOP_Y, 1.88);
    this.turntableRoot.add(smallBtnGroup);

    const sbCollar = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.1, 0.115, 0.028, 28)),
      matteDarkMat
    );
    sbCollar.position.y = 0.014;
    smallBtnGroup.add(sbCollar);

    const sbCap = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.072, 0.076, 0.092, 28)),
      blackAnodizedMat
    );
    sbCap.position.y = 0.068;
    sbCap.castShadow = true;
    smallBtnGroup.add(sbCap);

    // 4.2 前右启停拨杆旋钮（精确复刻封面右下角标志性拉丝顶面 + 横向拨片旋钮！）
    const rightToggleGroup = new THREE.Group();
    rightToggleGroup.position.set(0.24, DECK_TOP_Y, 1.69);
    rightToggleGroup.scale.setScalar(0.78);
    rightToggleGroup.rotation.y = 0.28;
    this.turntableRoot.add(rightToggleGroup);

    const rtCollar = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.24, 0.26, 0.034, 40)),
      matteDarkMat
    );
    rtCollar.position.y = 0.017;
    rightToggleGroup.add(rtCollar);

    const rtCylinder = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.168, 0.175, 0.155, 40)),
      blackAnodizedMat
    );
    rtCylinder.position.y = 0.105;
    rtCylinder.castShadow = true;
    rightToggleGroup.add(rtCylinder);

    const rtBrushedTop = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.156, 0.166, 0.016, 40)),
      brushedAluMat
    );
    rtBrushedTop.position.y = 0.188;
    rightToggleGroup.add(rtBrushedTop);

    const rtPaddle = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.26, 0.088, 0.1)), blackAnodizedMat);
    rtPaddle.position.set(0.21, 0.082, 0);
    rtPaddle.castShadow = true;
    rightToggleGroup.add(rtPaddle);

    // 表盘刻线和指针共用一组实例，避免每道刻度都单独提交。
    const dialMarks = new THREE.InstancedMesh(this.trackGeometry(new THREE.BoxGeometry()), copperWireMat, 26);
    const mark = new THREE.Object3D();
    for (let i = 0; i < dialMarks.count; i++) {
      const isNeedle = i === 25;
      const angle = isNeedle ? 0.78 : (i - 12) * 0.18;
      const radius = isNeedle ? 0.104 : 0.294;
      mark.position.set(radius * Math.sin(angle), isNeedle ? 0.197 : 0.003, -radius * Math.cos(angle));
      mark.rotation.y = -angle;
      mark.scale.set(isNeedle ? 0.014 : 0.008, 0.004, isNeedle ? 0.09 : i % 4 === 0 ? 0.066 : 0.032);
      mark.updateMatrix();
      dialMarks.setMatrixAt(i, mark.matrix);
    }
    rightToggleGroup.add(dialMarks);

    // 4.3 后左 45 转适配器圆饼（丰富左后景构图细节）
    const adapterGroup = new THREE.Group();
    adapterGroup.position.set(-2.06, DECK_TOP_Y, -1.58);
    this.turntableRoot.add(adapterGroup);

    const adBase = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.2, 0.22, 0.056, 36)),
      blackAnodizedMat
    );
    adBase.position.y = 0.028;
    adBase.castShadow = true;
    adapterGroup.add(adBase);

    const adRing = new THREE.Mesh(this.trackGeometry(new THREE.TorusGeometry(0.08, 0.022, 10, 28)), gunmetalMat);
    adRing.rotation.x = Math.PI * 0.5;
    adRing.position.y = 0.058;
    adapterGroup.add(adRing);
  }

  private buildLightingAndAtmosphere(): void {
    // 台灯负责投影，远窗的冷色光从右后侧勾勒唱臂。
    const hemi = new THREE.HemisphereLight(0xffebd4, 0x2a221c, 0.4);
    this.scene.add(hemi);

    const spot = new THREE.SpotLight(0xffdca8, 78, 22, Math.PI * 0.34, 0.72, 1.45);
    spot.position.set(-2.4, 3.25, -1.3);
    spot.target.position.set(-0.1, 0.9, 0.15);
    spot.castShadow = true;
    spot.shadow.mapSize.set(2048, 2048);
    spot.shadow.camera.near = 1.5;
    spot.shadow.camera.far = 13;
    spot.shadow.bias = -0.0004;
    spot.shadow.normalBias = 0.012;
    spot.shadow.radius = 3;
    this.scene.add(spot);
    this.scene.add(spot.target);
    this.keySpotLight = spot;

    const rim = new THREE.DirectionalLight(0x69baff, 1.2);
    rim.position.set(2.2, 2.6, -4.4);
    this.scene.add(rim);
    this.rimLight = rim;

    // 4. 右前暖铜塑形点光源（雕琢 S 型唱臂、三孔镂空唱头壳、刻度配重与右下拨杆细节）
    const warmBounce = new THREE.PointLight(0xffcb8c, 9.5, 11.5, 1.65);
    warmBounce.position.set(1.4, 2.65, 2.55);
    this.scene.add(warmBounce);
    this.warmBounceLight = warmBounce;

    // 少量逆光浮尘集中在台灯下。
    this.dustPositions = new Float32Array(DUST_COUNT * 3);
    for (let i = 0; i < DUST_COUNT; i += 1) {
      const angle = seededHash(i, 1) * Math.PI * 2;
      const radial = Math.sqrt(seededHash(i, 2)) * 1.45;
      this.dustSeeds.push({
        baseX: -1.45 + Math.cos(angle) * radial,
        baseY: 1.25 + seededHash(i, 3) * 1.85,
        baseZ: -0.35 + Math.sin(angle) * radial * 0.85,
        speedY: 0.018 + seededHash(i, 4) * 0.032,
        driftPhase: seededHash(i, 5) * Math.PI * 2,
        driftAmp: 0.05 + seededHash(i, 6) * 0.1,
        radius: 0.55 + seededHash(i, 7) * 0.6,
      });
    }

    this.dustGeometry = this.trackGeometry(new THREE.BufferGeometry());
    this.dustGeometry.setAttribute('position', new THREE.BufferAttribute(this.dustPositions, 3));
    this.dustGeometry.setAttribute(
      'dustRadius',
      new THREE.Float32BufferAttribute(
        this.dustSeeds.map((s) => s.radius),
        1
      )
    );

    const dustTex = this.trackTexture(createDustSpriteTexture());
    this.dustMaterial = this.trackMaterial(
      new THREE.PointsMaterial({
        map: dustTex,
        color: new THREE.Color(0xffe6be),
        size: 0.038,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    // 离开焦平面的尘埃扩大弥散斑并降低亮度，循环边界渐隐避免跳帧。
    this.dustMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'attribute float dustRadius; varying float dustAlpha;\n' +
        shader.vertexShader.replace(
          '#include <logdepthbuf_vertex>',
          `
          float blur = smoothstep(.1,1.4,abs(-mvPosition.z-5.18));
          gl_PointSize *= dustRadius*(1.+2.2*blur);
          dustAlpha = mix(1.,.19,blur)*smoothstep(1.25,1.51,position.y)*(1.-smoothstep(2.79,3.15,position.y));
          #include <logdepthbuf_vertex>
        `
        );
      shader.fragmentShader =
        'varying float dustAlpha;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          'diffuseColor.a *= dustAlpha;\n#include <opaque_fragment>'
        );
    };
    const dustPoints = new THREE.Points(this.dustGeometry, this.dustMaterial);
    dustPoints.frustumCulled = false;
    this.scene.add(dustPoints);
  }

  private syncPalette(palette: EnginePalette): void {
    if (palette.bg !== this.backdropKey && this.scene.fog) {
      this.backdropKey = palette.bg;
      tintFlagshipColor(this.scene.fog.color.set(palette.bg), this.originalBackdrop, this.defaultBackdrop);
    }
    const key = `${palette.c1}|${palette.c2}|${palette.accent}`;
    if (key === this.labelPaletteKey || !this.labelMaterial) return;
    this.labelPaletteKey = key;

    const prevMap = this.labelMaterial.map;
    const nextTex = createVinylLabelTexture(palette);
    this.labelMaterial.map = nextTex;
    this.labelMaterial.needsUpdate = true;
    if (prevMap) {
      const idx = this.disposableTextures.indexOf(prevMap);
      if (idx >= 0) this.disposableTextures.splice(idx, 1);
      prevMap.dispose();
    }
    this.trackTexture(nextTex);
  }

  private updateDeterministicMotion(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    aspect: number
  ): void {
    const scaledIntensity = Math.max(0.2, state.intensity);
    const speed = Math.max(0.1, state.speed);

    // 1. 优雅治愈的电影级黑胶慢速匀速旋转（~0.52 rad/s，约 12 秒优雅转满一圈，沉稳不眩晕）
    this.rotatingPlatterGroup.rotation.y = -timeSec * 0.52 * speed;

    // 2. 唱臂随低频重鼓产生亚毫米级真实循迹微振，唱针始终稳贴沟槽
    const microLift = (audio.bass * 0.0022 + audio.beat * 0.0018) * scaledIntensity;
    const microTrack = Math.sin(timeSec * 1.15) * 0.0025;
    this.tonearmPivotGroup.rotation.x = -microLift;
    this.tonearmPivotGroup.rotation.y = microTrack;

    // 3. 让灯光响应色板与频段能量。
    this.syncPalette(state.palette);
    const [c2r, c2g, c2b] = hexToRgb01(state.palette.c2, [0.91, 0.68, 0.3]);
    const [ar, ag, ab] = hexToRgb01(state.palette.accent, [0.94, 0.75, 0.41]);
    const keyR = 0.78 + c2r * 0.22;
    const keyG = 0.21 + c2g * 0.27;
    const keyB = 0.035 + c2b * 0.19;
    this.sweep.value = 0.032 * Math.sin(timeSec * speed * 0.37);
    if (this.keySpotLight) {
      this.keySpotLight.position.x = -2.4 + this.sweep.value * 2.8;
      this.keySpotLight.color.setRGB(keyR, keyG, keyB);
      this.keySpotLight.intensity = 19 + (audio.bass * 1.7 + audio.beat) * scaledIntensity;
    }
    if (this.warmBounceLight) {
      this.warmBounceLight.color.setRGB(0.68 + 0.32 * ar, 0.24 + 0.32 * ag, 0.085 + 0.24 * ab);
      this.warmBounceLight.intensity = 6.5 + audio.mid * 0.45 * scaledIntensity;
    }
    if (this.rimLight) {
      this.rimLight.intensity = 0.34 + audio.high * 0.05 * scaledIntensity;
    }

    // 4. 逆光微尘依据绝对时间缓慢漂浮。
    if (this.dustPositions && this.dustGeometry) {
      const posAttr = this.dustGeometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < DUST_COUNT; i += 1) {
        const seed = this.dustSeeds[i]!;
        const ySpan = 1.9;
        const rawY = seed.baseY + timeSec * seed.speedY * speed;
        const wrappedY = 1.25 + ((((rawY - 1.25) % ySpan) + ySpan) % ySpan);
        const x = seed.baseX + Math.sin(timeSec * 0.42 + seed.driftPhase) * seed.driftAmp + audio.pan * 0.12;
        const z = seed.baseZ + Math.cos(timeSec * 0.34 + seed.driftPhase * 1.3) * seed.driftAmp * 0.85;
        const idx = i * 3;
        this.dustPositions[idx] = x;
        this.dustPositions[idx + 1] = wrappedY;
        this.dustPositions[idx + 2] = z;
      }
      posAttr.needsUpdate = true;
    }
    if (this.dustMaterial) {
      this.dustMaterial.color.setRGB(keyR, keyG, keyB);
      this.dustMaterial.opacity = 0.38 + (audio.high * 0.22 + audio.mid * 0.1) * scaledIntensity;
    }

    // 固定低机位。窄画幅适当放宽视场，让唱针与盘心同时入镜。
    const crop = Math.min(1, aspect / (16 / 9));
    const shift = Math.max(0, 1 - aspect) * 0.95;
    const lens = 1 + (1 - crop) * 1.18;
    this.camera.aspect = aspect;
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(0.226 * lens));
    this.camera.position.set(shift, 2.36 + 0.54 * shift, 5.18);
    this.camera.lookAt(shift, 1.01, 0);
    this.roomMaterial.uniforms.crop.value.set(crop, (1 - crop) * (0.56 + 0.46 * shift));
    this.roomMaterial.uniforms.time.value = timeSec * speed;
    this.camera.updateProjectionMatrix();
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
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      renderer.setSize(targetW, targetH, false);
    }

    configureFlagshipColorOutput(renderer);
    renderer.toneMappingExposure = 0.95 * Math.pow(2, state.exposure * 0.025);
    this.updateDeterministicMotion(timeSec, audio, state, targetW / targetH);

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
    const prevW = this.canvas.width;
    const prevH = this.canvas.height;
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
    this.envTarget?.dispose();
    this.envTarget = null;

    for (const tex of this.disposableTextures) {
      tex.dispose();
    }
    this.disposableTextures.length = 0;

    for (const geom of this.disposableGeometries) {
      geom.dispose();
    }
    this.disposableGeometries.length = 0;

    for (const mat of this.disposableMaterials) {
      mat.dispose();
    }
    this.disposableMaterials.length = 0;

    this.scene.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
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

/**
 * 场景专属的电影后期采样曲线，由统一宿主执行一次。
 */
const POST_FRAGMENT_SHADER = `${POST_FX_HEADER}
vec3 extractHighlight(vec3 col) {
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float mask = smoothstep(0.68, 1.0, luma);
  return col * mask;
}

void main() {
  vec2 uv = (gl_FragCoord.xy / max(uRes, vec2(1.0)) - 0.5) / (1.0 + uTransZoom) + 0.5;
  vec2 px = 1.0 / max(uRes, vec2(1.0));
  vec2 centered = uv - 0.5;
  float radial = length(centered);
  vec3 col = sampleStage(uv);

  // 单 Pass 双环 HDR 暖光泛光（点亮转盘拉丝倒角与黑胶高光光蝶）
  if (uBloom > 0.001) {
    vec2 r1 = px * 3.0;
    vec2 r2 = px * 8.0;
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
    col += glow * uBloom * 0.28;
  }

  // 影院暗角 + 手动暗角滑杆联动
  float fxPresence = clamp(uBloom * 0.5 + uGrain * 0.5, 0.0, 1.0);
  if (fxPresence > 0.001) {
    float vig = smoothstep(1.06, 0.28, radial * 1.12);
    col *= mix(1.0, 0.86 + 0.14 * vig, fxPresence);
  }
  if (abs(uVignetteExtra) > 0.005) {
    float extraVig = smoothstep(0.98, 0.26, radial * 1.15);
    col *= clamp(mix(1.0, 0.44 + 0.56 * extraVig, uVignetteExtra), 0.25, 1.2);
  }

  // 确定性 24fps 35mm 电影胶片细微颗粒
  if (uGrain > 0.001) {
    float filmFrame = floor(uTime * 24.0);
    vec2 seed = gl_FragCoord.xy + vec2(filmFrame * 17.13, filmFrame * 31.71);
    float noise = fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float midShadowWeight = 1.0 - smoothstep(0.6, 1.0, luma) * 0.55;
    col += vec3(noise * uGrain * 0.044 * midShadowWeight);
  }

  col += vec3(0.95, 0.94, 1.0) * uTransFlash;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
