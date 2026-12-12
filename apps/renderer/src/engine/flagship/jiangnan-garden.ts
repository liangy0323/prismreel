import { MathUtils, BufferGeometry, Float32BufferAttribute, Vector3, Vector4 } from 'three';
import type { PerspectiveCamera } from 'three';

/**
 * 园林底景的标定参数。像素坐标从左上角量起，世界坐标以米为单位，池面位于 Y=0。
 */
export const EYE_HEIGHT = 1.84;
const WIDTH = 1672;
const HEIGHT = 941;
const HORIZON = 438;
const FOCAL = 1015;

/**
 * 原机位的投影参数，供池面取样漫射水色，顺序为水平焦距、垂直焦距、地平线和眼高。
 */
export const GARDEN_LENS = new Vector4(FOCAL / WIDTH, FOCAL / HEIGHT, 1 - HORIZON / HEIGHT, EYE_HEIGHT);

/**
 * 沿亭基、灌木和桥墩的吃水线测量，水平方向以线段插值。
 */
const SHORE = [
  [0, 656],
  [335, 629],
  [496, 616],
  [601, 606],
  [730, 596],
  [742, 591],
  [746, 565],
  [828, 562],
  [947, 560],
  [1013, 568],
  [1040, 561],
  [1147, 565],
  [1169, 551],
  [1204, 557],
  [1262, 574],
  [1347, 593],
  [1464, 626],
  [1603, 660],
  [WIDTH, 678],
];

/**
 * 前景岩石单独封边，避免相机侧移后底层水面在石头上产生雨圈。
 */
const ROCKS = [
  [0, 630],
  [122, 630],
  [185, 684],
  [198, 698],
  [201, 731],
  [220, 764],
  [239, 780],
  [261, 807],
  [286, 827],
  [351, 815],
  [387, 823],
  [431, 816],
  [468, 837],
  [477, 878],
  [492, 914],
  [498, HEIGHT],
];

const heightAt = (profile: number[][], x: number): number => {
  for (let i = 1; i < profile.length; i++) {
    const [right, b] = profile[i];
    if (x > right) continue;
    const [left, a] = profile[i - 1];
    return a + ((b - a) * (x - left)) / (right - left);
  }
  return profile[profile.length - 1][1];
};

/**
 * 以底景视角反投影。给定岸线像素时，射线必定落在池面上。
 */
export const gardenPoint = (x: number, y: number, depth = (EYE_HEIGHT * FOCAL) / (y - HORIZON)): Vector3 =>
  new Vector3(((x - WIDTH / 2) * depth) / FOCAL, EYE_HEIGHT + ((HORIZON - y) * depth) / FOCAL, -depth);

/**
 * 瓦当露出亭基约一米。由檐口像素反投影出每处滴水的起点。
 */
export const EAVES = [
  [348, 259],
  [361, 257],
  [378, 249],
  [420, 275],
  [441, 273],
  [479, 278],
  [519, 284],
  [560, 289],
  [578, 290],
  [655, 309],
  [682, 311],
  [704, 313],
  [725, 311],
  [740, 310],
].map(([x, y]) => gardenPoint(x, y, -gardenPoint(x, heightAt(SHORE, x)).z - 1.06));

/**
 * 根据岸线求出亭基与桥面的距离，往远处接到林间，树冠在镜头上方形成独立的近景。
 * 纹理坐标按初始深度齐次插值，在不同距离的网格交界处保持直线。
 */
export const createGarden = (): BufferGeometry => {
  const positions: number[] = [],
    texels: number[] = [],
    indices: number[] = [];
  const vertex = (x: number, y: number, depth: number): void => {
    positions.push(...gardenPoint(x, y, depth).toArray());
    texels.push((x / WIDTH) * depth, (1 - y / HEIGHT) * depth, depth);
  };
  const strip = (first: number, count: number): void => {
    for (let i = 0; i < count; i++) {
      const a = first + i,
        b = a + count + 1;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  };
  const cols = 256,
    rows = 96;
  for (let i = 0; i <= cols; i++) {
    const x = (WIDTH * i) / cols,
      base = heightAt(SHORE, x);
    const distance = -gardenPoint(x, base).z;
    for (let j = 0; j <= rows; j++) {
      const y = ((base + 2) * j) / rows;
      const underCanopy = 1 - MathUtils.smoothstep(y, 57, 251);
      const bank = MathUtils.smoothstep(x, 714, 875);
      const beyond = bank * (1 - MathUtils.smoothstep(y, 385, 510));
      let depth = distance + (32 - distance) * beyond;
      depth += (5 - depth) * underCanopy;
      vertex(x, y, depth);
    }
    if (i < cols) strip(i * (rows + 1), rows);
  }
  const first = positions.length / 3;
  for (const [x, y] of ROCKS) {
    vertex(x, y, 3.32 + x * 0.00049);
    vertex(x, HEIGHT, 3.32 + x * 0.00049);
  }
  for (let i = 0; i < ROCKS.length - 1; i++) strip(first + i * 2, 1);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('photo', new Float32BufferAttribute(texels, 3));
  geometry.setIndex(indices);
  return geometry;
};

/**
 * 按视锥覆盖范围铺设雨滴格子。三个顶点共用一个事件编号，位置和下落时间均由着色器计算。
 */
export const createRain = (): BufferGeometry => {
  const seeds: number[] = [],
    sources: number[] = [];
  const add = (x: number, z: number, source: number): void => {
    // 前三个顶点为下落轨迹，后三个顶点为落水后弹起的水珠。
    for (let corner = 0; corner < 6; corner++) {
      seeds.push(x, z, corner);
      sources.push(source);
    }
  };
  for (let z = -64; z <= 0; z++) {
    for (let x = z - 3; x <= 3 - z; x++) {
      add(x, z, -1);
      if (z > -52) add(x, z, -2);
    }
  }
  EAVES.forEach((_, i) => add(i, 0, i));
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(seeds, 3))
    .setAttribute('source', new Float32BufferAttribute(sources, 1));
};

/**
 * 两台相机共享水平取景。竖屏靠近月洞窗与水榭的交界，镜面额外保留波峰偏转的采样余量。
 */
export const setGardenView = (camera: PerspectiveCamera, mirror: PerspectiveCamera, aspect: number): void => {
  const height = Math.min(HEIGHT, WIDTH / aspect) * 0.94;
  const width = height * aspect;
  const focus = WIDTH * 0.5 - 295 * Math.max(0, 1 - width / WIDTH);
  const lens = (target: PerspectiveCamera, w: number, h: number, top: number): void => {
    const scale = target.near / FOCAL;
    target.projectionMatrix.makePerspective(
      (focus - w / 2 - WIDTH / 2) * scale,
      (focus + w / 2 - WIDTH / 2) * scale,
      top * scale,
      (top - h) * scale,
      target.near,
      target.far
    );
    target.projectionMatrixInverse.copy(target.projectionMatrix).invert();
  };
  lens(camera, width, height, HORIZON - (HEIGHT - height) * 0.5);
  const reflectedHeight = height * 0.63 + 75;
  lens(mirror, width + 148, reflectedHeight, reflectedHeight);
};
