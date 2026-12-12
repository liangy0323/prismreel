import * as THREE from 'three';

/**
 * 横向看出车窗，旅客眼睛比田面高 3.25 米。镜头锁定，按轨道里程计算沿线物体的位置。
 */
export const TRAIN_SPEED = 14.5;
const FOCAL = 1.07;
const HORIZON = 0.451;
const ASPECT = 1672 / 941;

/**
 * 车窗和室外景物共用同一取景裁切。竖屏保留桌上的书和茶杯，不拉伸窗框。
 */
export const setTrainView = (camera: THREE.PerspectiveCamera, crop: THREE.Vector2, aspect: number): void => {
  crop.set(Math.min(1, aspect / ASPECT), Math.min(1, ASPECT / aspect));
  camera.position.y = 3.25;
  camera.aspect = aspect;
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(crop.y / (2 * FOCAL)));
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[9] = (2 * HORIZON - 1) / crop.y;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld();
};

/**
 * 取以镜头为中心的最近一个重复单元，接缝在视锥之外。
 */
export const trackOffset = (travel: number, interval: number, start: number): number =>
  start - travel + Math.round((travel - start) / interval) * interval;

/**
 * 沿线树木布景的循环里程，接缝位于视锥外。
 */
export const GROVE_LENGTH = 548;

/**
 * 分散布置田边树丛。每棵树都有独立的里程、离轨距离、树高和冠幅。
 */
export const ROADSIDE = [
  [9, 49, 10, 13.5],
  [15, 50, 4, 8.3],
  [89, 23, 8.8, 11.4],
  [94, 25, 3.1, 6],
  [132, 102, 10, 12],
  [143, 100, 12, 15],
  [159, 108, 7, 10],
  [196, 11, 10.8, 14],
  [214, 12.5, 9.5, 12],
  [255, 40, 9.5, 12],
  [302, 86, 7, 9],
  [314, 91, 11, 14],
  [354, 19, 6.2, 9.5],
  [412, 48, 10.1, 12.2],
  [421, 50, 8, 11],
  [463, 14, 11.6, 15],
  [506, 85, 7, 9],
  [518, 88, 8, 14],
] as const;

/**
 * 以同一条轨道为参考系，投影窗外树冠在车厢中的位置。只有近树能遮住来自左上方的阳光。
 */
export const nearestCanopy = (travel: number, target: THREE.Vector3): void => {
  target.set(100, 1, 1);
  for (const [start, distance, height, width] of ROADSIDE) {
    if (distance > 26) continue;
    const x = trackOffset(travel, GROVE_LENGTH, start) + distance * 0.46;
    if (Math.abs(x) < Math.abs(target.x)) target.set(x, width, (height - 2.4 - distance * 0.19) / height);
  }
};

/**
 * 按圆台截面建立老式水泥线杆、横担、瓷瓶与悬垂的通信线，合并到一次绘制。
 */
export const createTelegraph = (): THREE.BufferGeometry => {
  const xyz: number[] = [];
  const rgb: number[] = [];
  const faces: number[] = [];
  const bar = (from: number[], to: number[], base: number, tip: number, color: number, sides = 10) => {
    const p = new THREE.Vector3().fromArray(from);
    const q = new THREE.Vector3().fromArray(to);
    const axis = q.clone().sub(p).normalize();
    const normal = new THREE.Vector3(0, 0, 1).cross(axis).normalize();
    const cross = axis.clone().cross(normal);
    const albedo = new THREE.Color(color).convertLinearToSRGB();
    const first = xyz.length / 3;
    for (let i = 0; i < sides; i++) {
      const a = ((i + 0.5) * 2 * Math.PI) / sides;
      const n = normal.clone().multiplyScalar(Math.cos(a)).addScaledVector(cross, Math.sin(a));
      const shade = 0.49 + 0.65 * Math.max(0, -0.85 * n.x + 0.43 * n.y - 0.25 * n.z);
      for (const vertex of [p.clone().addScaledVector(n, base), q.clone().addScaledVector(n, tip)]) {
        xyz.push(vertex.x, vertex.y, vertex.z);
        rgb.push(albedo.r * shade, albedo.g * shade, albedo.b * shade);
      }
      const k = first + 2 * i,
        next = first + 2 * ((i + 1) % sides);
      faces.push(k, next, k + 1, k + 1, next, next + 1);
    }
  };
  bar([0, 0, 0], [0, 8.16, 0], 0.155, 0.089, 0x999188, 16);
  for (const y of [7.22, 7.42, 7.91, 3.05, 2.7]) {
    const r = y > 6 ? 0.106 : 0.144;
    bar([0, y, 0], [0, y + 0.048, 0], r, r, 0x474139);
  }
  bar([-0.98, 7.52, 0.1], [0.98, 7.52, 0.1], 0.078, 0.078, 0x645445, 4);
  for (const dir of [-1, 1]) {
    bar([0, 6.87, 0.08], [0.78 * dir, 7.5, 0.08], 0.027, 0.027, 0x55483e, 4);
    for (const x of [dir * 0.43, dir * 0.84]) {
      bar([x, 7.53, 0.1], [x, 7.81, 0.1], 0.018, 0.02, 0x635e59);
      for (let i = 0; i < 3; i++) {
        const y = 7.66 + i * 0.055;
        bar([x, y, 0.1], [x, y + 0.055, 0.1], 0.064, 0.04, 0xdce8d9);
      }
    }
  }
  for (const [offset, drop] of [
    [0.84, 1.06],
    [-0.43, 0.86],
  ] as const) {
    const wire = (u: number) => [offset + u * POLE_GAP, 7.78 - 4 * drop * u * (1 - u), 0.1];
    for (let i = -32; i < 32; i++) bar(wire(i / 32), wire((i + 1) / 32), 0.011, 0.011, 0x514c43, 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geometry.setIndex(faces);
  return geometry;
};

/**
 * 两根线杆间的实际距离，单位米。
 */
export const POLE_GAP = 79;

/**
 * 路堤上的草穗分布在距车窗 6 到 10 米的窄带内，按草丛疏密改变高度。
 * 顶点沿轨道展开一段快门距离，由片元着色器计算边缘的运动模糊。
 */
export const createVerge = (): THREE.BufferGeometry => {
  const position: number[] = [],
    roots: number[] = [],
    faces: number[] = [];
  let seed = 1783;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 3600; i++) {
    const x = 96 * random(),
      z = 6.1 + 3.4 * random();
    const patch = Math.sin(0.85 * x) + 0.46 * Math.sin(x * 0.38) + 0.7 * Math.sin(x * 2.8) + 0.31 * Math.sin(x * 5.21);
    const h = 1.48 + 0.51 * random() + patch * 0.22;
    const light = random();
    for (const y of [0, 1]) {
      for (const edge of [-1, 1]) {
        position.push(edge, y, light);
        roots.push(x, h, z);
      }
    }
    const k = i * 4;
    faces.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('root', new THREE.Float32BufferAttribute(roots, 3));
  geometry.setIndex(faces);
  return geometry;
};

/**
 * 远处飞鸟的双翼分为肩、腕和翼尖三段，局部坐标保留前后翼深度供扇动时投影。
 */
export const createFlock = (): THREE.BufferGeometry => {
  const points: number[] = [],
    ids: number[] = [],
    faces: number[] = [];
  for (let i = 0; i < 4; i++) {
    const add = (x: number, y: number, z: number) => {
      points.push(x, y, z);
      ids.push(i);
    };
    const body = ids.length;
    add(0.15, 0.01, 0);
    add(0, -0.045, 0);
    add(-0.15, 0.035, 0);
    add(-0.19, -0.014, 0);
    faces.push(body, body + 1, body + 2, body + 1, body + 2, body + 3);
    for (const side of [-1, 1]) {
      const k = ids.length;
      add(0.08, 0, 0);
      add(-0.09, -0.019, 0);
      add(0.09, 0.072, 0.18 * side);
      add(-0.036, 0.036, 0.18 * side);
      add(-0.086, 0.084, 0.46 * side);
      faces.push(k, k + 1, k + 2, k + 1, k + 2, k + 3, k + 2, k + 3, k + 4);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('bird', new THREE.Float32BufferAttribute(ids, 1));
  geometry.setIndex(faces);
  return geometry;
};
