import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 琴身以键盘中心为横向原点，琴尾朝向负 Z 轴。弦列和五金按材质合批，镜面倒影共用几何数据。
 */
export const buildGrandPiano = (parent: THREE.Group): void => {
  const ebony = new THREE.MeshStandardMaterial({ color: 0x10121c, metalness: 0.3, roughness: 0.104 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xf3b658, metalness: 0.74, roughness: 0.28 });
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
  shell(brass, 1.88, 0.014, 0.948);
  shell(ebony, 1.995, 0.075, 1.016, true);
  shell(brass, 1.982, 0.006, 0.976, true);
  shell(ebony, 1.968, 0.009, 0.968, true);
  rod(ebony, [1.32, 1.89, 0.28], [0.7, 3.55, 0.29], 0.032);
  for (const z of [-1.65, -0.4, 0.78]) rod(brass, [-1.53, 1.946, z], [-1.53, 1.939, z + 0.2], 0.065);
  for (let i = 0; i < 74; i++) {
    const x = -1.375 + (2.75 * i) / 73;
    const z = x < -0.25 ? -2.55 + 1.52 * (x + 0.77) ** 2 : -0.21 - (1.54 * (1.42 - x) ** 2) / 2.8;
    rod(edge, [x, 1.918, 0.91], [x - 0.034, 1.918, z], 0.005);
    box(brass, x, 1.934, 0.89, 0.023, 0.06, 0.023);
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
  box(leather, 0, 0.9, 2.64, 1.34, 0.19, 0.708, 0.077);
  box(edge, 0, 0.861, 2.64, 1.354, 0.023, 0.712, 0.01);
  rod(ebony, [0.64, 0.73, 2.64], [0.727, 0.73, 2.64], 0.074);
  for (let i = -2; i <= 2; i++)
    for (const z of [2.496, 2.784])
      add(ebony, new THREE.SphereGeometry(0.025, 10, 6).scale(1, 0.36, 1).translate(i * 0.243, 0.994, z));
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
