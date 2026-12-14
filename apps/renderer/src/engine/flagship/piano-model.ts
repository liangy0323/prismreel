import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 琴身以键盘中心为横向原点，琴尾朝向负 Z 轴。弦列和五金按材质合批，镜面倒影共用几何数据。
 */
export const buildGrandPiano = (parent: THREE.Group): void => {
  const ebony = new THREE.MeshPhysicalMaterial({
    color: 0x101123,
    metalness: 0.29,
    roughness: 0.157,
    clearcoat: 1,
    clearcoatRoughness: 0.065,
  });
  const brass = new THREE.MeshStandardMaterial({ color: 0xf3c77d, metalness: 0.84, roughness: 0.2 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x131221, roughness: 0.48 });
  const felt = new THREE.MeshStandardMaterial({ color: 0x780f20 });
  const edge = new THREE.MeshStandardMaterial({ color: 0x282834, metalness: 0.72, roughness: 0.21 });
  const bundles = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (material: THREE.Material, geometry: THREE.BufferGeometry) => {
    const list = bundles.get(material) ?? [];
    list.push(geometry.index ? geometry.toNonIndexed() : geometry);
    if (geometry.index) geometry.dispose();
    bundles.set(material, list);
  };
  const box = (m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, r = 0) => {
    const geom = r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    add(m, geom.translate(x, y, z));
  };
  const rod = (m: THREE.Material, a: number[], b: number[], r: number) => {
    const start = new THREE.Vector3().fromArray(a),
      end = new THREE.Vector3().fromArray(b);
    const dir = end.clone().sub(start);
    const g = new THREE.CylinderGeometry(r, r, dir.length(), 10);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    const mid = start.lerp(end, 0.5);
    add(m, g.translate(mid.x, mid.y, mid.z));
  };
  // 低音弦沿直边延伸至琴尾，高音侧向内收腰，外壳与琴盖沿用同一条轮廓线。
  const outline = new THREE.Shape();
  outline.moveTo(-1.55, -1.08);
  outline.lineTo(1.55, -1.08);
  outline.lineTo(1.55, -0.12);
  outline.bezierCurveTo(1.55, 0.94, 0.22, 0.72, 0.02, 1.94);
  outline.bezierCurveTo(-0.18, 3.16, -1.55, 3.05, -1.55, 2.08);
  outline.closePath();
  const shell = (m: THREE.Material, y: number, h: number, scale = 1, lid = false) => {
    const geom = new THREE.ExtrudeGeometry(outline, {
      depth: h,
      bevelThickness: 0.009,
      bevelSize: 0.01,
      bevelSegments: 3,
      curveSegments: 36,
    });
    geom
      .rotateX(-Math.PI / 2)
      .scale(scale, 1, scale)
      .translate(0, y, 0);
    if (lid) geom.translate(1.55, -1.99, 0).rotateZ(0.61).translate(-1.55, 1.99, 0);
    add(m, geom);
  };
  shell(ebony, 1.27, 0.6);
  shell(edge, 1.278, 0.018, 1.003);
  shell(brass, 1.852, 0.012, 1.002);
  const maple = new THREE.MeshStandardMaterial({ color: 0x503317, roughness: 0.34, metalness: 0.18 });
  shell(maple, 1.88, 0.014, 0.948);
  // 弯壳边缘与铁板错开，留下可以看清弦列的音板。
  const rimPath = new THREE.CatmullRomCurve3(
    outline
      .getSpacedPoints(156)
      .slice(0, -1)
      .map((v) => new THREE.Vector3(v.x, 1.914, -v.y)),
    true
  );
  add(ebony, new THREE.TubeGeometry(rimPath, 176, 0.048, 10, true));
  add(brass, new THREE.TubeGeometry(rimPath, 176, 0.009, 6, true).translate(0, 0.05, 0));
  for (const x of [-1.33, -0.68, -0.06, 0.66, 1.35]) {
    rod(brass, [x, 1.926, 1.01], [x, 1.932, 1.08], 0.031);
  }
  shell(ebony, 1.995, 0.075, 1.016, true);
  shell(brass, 1.982, 0.006, 0.976, true);
  shell(ebony, 1.968, 0.009, 0.968, true);
  // 镜面只覆盖琴盖内侧。绕长铰链旋转，反射同帧的金属弦列。
  const lid = new Reflector(new THREE.ShapeGeometry(outline, 36), {
    textureWidth: 768,
    textureHeight: 512,
    multisample: 0,
  });
  lid.position.set(
    -1.55 + 1.55 * Math.cos(0.61) + 0.04 * Math.sin(0.61),
    1.99 + 1.55 * Math.sin(0.61) - 0.04 * Math.cos(0.61),
    0
  );
  lid.rotation.set(Math.PI / 2, 0, 0.61, 'ZXY');
  lid.scale.set(0.956, -0.956, 1);
  const coating = lid.material as THREE.ShaderMaterial;
  // 对反射采样作小范围柔化，避免纤细的平行琴弦产生摩尔纹。
  coating.fragmentShader = coating.fragmentShader
    .replace(
      'vec4 base = texture2DProj( tDiffuse, vUv );',
      `
    vec4 base=vec4(0.);
    for(int i=-2;i<=2;i++){
      for(int j=-2;j<=2;j++){
        base+=texture2D(tDiffuse,vUv.xy/vUv.w+vec2(float(i),float(j))*.0019)*.04;
      }
    }`
    )
    .replace('blendOverlay( base.rgb, color )', 'vec3(.003,.004,.007)+min(base.rgb,vec3(2.))*vec3(.14,.115,.09)');
  parent.add(lid);
  rod(ebony, [1.32, 1.89, 0.28], [0.7, 3.52, 0.29], 0.032);
  rod(brass, [1.32, 1.89, 0.28], [1.292, 1.98, 0.28], 0.049);
  rod(brass, [0.71, 3.49, 0.29], [0.675, 3.55, 0.29], 0.055);
  for (const z of [-1.65, -0.4, 0.78]) rod(brass, [-1.53, 1.946, z], [-1.53, 1.939, z + 0.2], 0.065);
  for (let i = 0; i < 130; i++) {
    const x = -1.375 + (2.75 * i) / 129;
    const z = x < -0.25 ? -2.55 + 1.52 * (x + 0.77) ** 2 : -0.21 - (1.54 * (1.42 - x) ** 2) / 2.8;
    rod(edge, [x, 1.918, 0.91], [x - 0.034, 1.918, z], 0.003);
    box(brass, x, 1.927, 0.89, 0.012, 0.04, 0.013);
  }
  for (const [x, z] of [
    [-1.06, -2.38],
    [-0.51, -2.25],
    [0.19, -1.02],
    [1.03, -0.37],
  ] as const)
    rod(brass, [x - 0.1, 1.937, 0.99], [x, 1.937, z], 0.046);
  box(felt, 0, 1.921, 0.68, 2.85, 0.02, 0.045);
  box(ebony, 0, 1.312, 1.447, 3.1, 0.166, 0.84, 0.035);
  box(ebony, 0, 1.415, 1.477, 2.864, 0.1, 0.748, 0.015);
  box(brass, 0, 1.434, 1.858, 3.012, 0.007, 0.014);
  box(edge, 0, 1.354, 1.857, 3.07, 0.013, 0.022);
  box(ebony, 0, 1.708, 1.101, 2.96, 0.362, 0.109, 0.024);
  box(brass, 0, 1.86, 1.155, 2.95, 0.009, 0.012);
  box(felt, 0, 1.561, 1.167, 2.9, 0.024, 0.02);
  for (const s of [-1, 1]) {
    box(ebony, 1.485 * s, 1.492, 1.442, 0.143, 0.3, 0.83, 0.044);
    box(brass, s * 0.18, 0.77, 1.1, 0.035, 0.97, 0.036);
    box(ebony, s * 0.23, 0.755, 1.1, 0.063, 1, 0.087);
    rod(ebony, [s * 0.22, 0.24, 1.03], [s * 0.28, 1.29, 0.47], 0.026);
  }
  // 三条锥形支腿与黄铜脚轮。
  for (const [x, z] of [
    [-1.32, 1.34],
    [1.32, 1.34],
    [-0.85, -2.23],
  ] as const) {
    box(ebony, x, 1.18, z, 0.294, 0.21, 0.294, 0.024);
    add(ebony, new THREE.CylinderGeometry(0.172, 0.086, 0.934, 4).rotateY(Math.PI / 4).translate(x, 0.64, z));
    box(brass, x, 0.205, z, 0.14, 0.102, 0.14, 0.012);
    rod(brass, [x, 0.07, z - 0.05], [x, 0.07, z + 0.05], 0.07);
    box(brass, x, 1.083, z, 0.258, 0.018, 0.258);
  }
  box(ebony, 0, 0.233, 1.11, 0.54, 0.146, 0.24, 0.022);
  for (const x of [-0.13, 0, 0.13]) {
    box(brass, x, 0.17, 1.33, 0.077, 0.044, 0.39, 0.02);
    rod(brass, [x, 0.26, 1.109], [x, 1.29, 1.109], 0.016);
  }
  // 琴凳的滚边、绗缝与升降旋钮。
  for (const x of [-0.56, 0.56])
    for (const z of [2.406, 2.88]) {
      box(ebony, x, 0.378, z, 0.087, 0.756, 0.087, 0.009);
      box(brass, x, 0.048, z, 0.093, 0.069, 0.093);
    }
  box(ebony, 0, 0.74, 2.64, 1.3, 0.204, 0.656, 0.024);
  box(leather, 0, 0.897, 2.64, 1.34, 0.17, 0.708, 0.062);
  for (let x = -2; x <= 2; x++) {
    for (const z of [2.468, 2.81]) {
      box(leather, x * 0.257, 0.941, z, 0.267, 0.105, 0.35, 0.044);
    }
  }
  box(edge, 0, 0.861, 2.64, 1.354, 0.023, 0.712, 0.01);
  rod(ebony, [0.64, 0.73, 2.64], [0.727, 0.73, 2.64], 0.074);
  for (let i = -2; i <= 2; i++)
    for (const z of [2.496, 2.784])
      add(ebony, new THREE.SphereGeometry(0.025, 10, 6).scale(1, 0.36, 1).translate(i * 0.257, 0.992, z));
  for (const [material, parts] of bundles) {
    parent.add(new THREE.Mesh(mergeGeometries(parts), material));
    for (const part of parts) part.dispose();
  }
  const mark = document.createElement('canvas');
  mark.width = 512;
  mark.height = 90;
  const ctx = mark.getContext('2d')!;
  ctx.font = '50px Georgia';
  ctx.fillStyle = '#ffda85';
  ctx.textAlign = 'center';
  ctx.fillText('P R I S M R E E L', 256, 66);
  const texture = new THREE.CanvasTexture(mark);
  texture.colorSpace = THREE.SRGBColorSpace;
  const badge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.12),
    new THREE.MeshBasicMaterial({ map: texture, alphaTest: 0.3 })
  );
  badge.position.set(0, 1.716, 1.16);
  parent.add(badge);
};
