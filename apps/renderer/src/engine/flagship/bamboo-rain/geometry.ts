import * as THREE from 'three';

/**
 * 颗粒的落点、深度与起始相位只在创建时生成。批次共享同一片网格，
 * 每个实例包含原画上的锚点、景深、类型和每五秒的周期数。
 */
const instances = (anchors: number[], variation: number[], divisions = 1) => {
  const sheet = new THREE.PlaneGeometry(1, 1, 1, divisions);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(sheet.index);
  geometry.setAttribute('position', sheet.getAttribute('position'));
  geometry.setAttribute('uv', sheet.getAttribute('uv'));
  geometry.setAttribute('anchor', new THREE.InstancedBufferAttribute(new Float32Array(anchors), 4));
  geometry.setAttribute('variation', new THREE.InstancedBufferAttribute(new Float32Array(variation), 4));
  geometry.instanceCount = anchors.length / 4;
  return geometry;
};

// 每条伞骨对应一个出水点。背面水珠先经过伞的遮挡，近处水珠沿下沿滑落。
const rim = [
  [901, 184],
  [911, 194],
  [929, 202],
  [951, 208],
  [979, 210],
  [1001, 209],
  [1029, 206],
  [1060, 199],
  [1084, 193],
  [1108, 187],
  [1133, 180],
  [1163, 170],
  [1191, 159],
  [1221, 144],
  [1249, 128],
  [1270, 110],
  [1286, 96],
  [1293, 82],
] as const;

// 逐级对齐空景中湿石踏面的中心、左右边界与可积水宽度，排除竖直立面。
const terraces = [
  [509, 756, 1011, 4],
  [533, 770, 1065, 5],
  [560, 794, 1100, 4],
  [590, 800, 1168, 4],
  [627, 825, 1248, 6],
  [662, 837, 1324, 6],
  [698, 854, 1372, 6],
  [735, 868, 1422, 7],
  [777, 870, 1456, 8],
  [831, 817, 1490, 11],
  [901, 760, 1563, 10],
  [979, 659, 1581, 13],
  [1086, 578, 1636, 16],
] as const;

export const makeWeather = (): { far: THREE.InstancedBufferGeometry; near: THREE.InstancedBufferGeometry } => {
  let seed = 34102;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const batch = () => {
    const anchors: number[] = [],
      variation: number[] = [];
    return {
      add: (
        x: number,
        y: number,
        z: number,
        kind: number,
        rate: number,
        scale: number,
        offset = random(),
        id = random()
      ) => {
        anchors.push(x, y, z, kind);
        variation.push(rate, offset, id, scale);
      },
      build: () => instances(anchors, variation),
    };
  };
  const far = batch(),
    near = batch();

  for (let i = 0; i < 4300; i++) {
    const z = 8.95 + random() * 13;
    const ground = 546 + 235 * (1 - (z - 9) / 13) + random() * 120;
    far.add(random() * 2380 - 240, ground, z, 0, 4 + Math.floor(random() * 4), 0.49 + random() * 0.77);
  }
  for (let i = 0; i < 1350; i++) {
    const x = random() * 2390 - 245;
    const z = 5.2 + random() * 3.66;
    const y = 769 + (8 - z) * 149 + random() * 85;
    // 焦平面附近，雨丝的终点沿伞顶而非穿过人物。
    if (z > 7.08 && x > 899 && x < 1294) {
      const roof = 43 + Math.pow((x - 1150) / 231, 2) * 83 - 0.104 * (x - 1140);
      far.add(x, roof, z, 0, 27 + Math.floor(random() * 10), 0.9 + random() * 0.56);
    } else {
      (z > 8 ? far : near).add(x, y, z, 0, 6 + Math.floor(random() * 4), 0.61 + random() * 0.77);
    }
  }
  for (let i = 0; i < 126; i++)
    near.add(
      random() * 2350 - 240,
      1250,
      1.3 + random() * 3.5,
      0,
      9 + Math.floor(random() * 4),
      0.76 + random() * 0.93
    );

  for (const [x, y] of rim) {
    const back = x > 1005 && x < 1154;
    (back ? far : near).add(x, y, back ? 8.3 : 7.55, 1, 4 + Math.floor(random() * 5), 0.65 + random() * 0.54);
  }
  for (const [x, y] of [
    [844, 284],
    [782, 236],
    [711, 241],
    [649, 215],
    [1962, 603],
  ])
    near.add(x, y, 6.5, 1, 3, 0.96);
  for (let i = 0; i < 133; i++) {
    const x = 916 + random() * 375;
    const y = 43 + Math.pow((x - 1150) / 231, 2) * 83 - 0.104 * (x - 1140) + 2 + random() * 16;
    near.add(x, y, 7.84, 3, 5 + Math.floor(random() * 6), 0.37 + random() * 0.61);
  }

  for (const [cy, left, right, span] of terraces) {
    const size = cy / 900;
    for (let i = 0; i < Math.ceil((right - left) / 15); i++) {
      const x = left + random() * (right - left);
      const y = cy + (random() - 0.5) * span;
      const batch = cy < 790 ? far : near;
      const z = 8 + (775 - y) * 0.008;
      const rate = 2 + Math.floor(random() * 3);
      const offset = random(),
        id = random();
      const radius = size * (0.68 + 0.86 * random());
      batch.add(x, y, z, 2, rate, radius, offset, id);
      if (i % 3 !== 0) {
        for (const side of [-1, 1]) batch.add(x, y, z, 3, rate, side * radius, offset, id);
      }
    }
  }
  return { far: far.build(), near: near.build() };
};

/**
 * 两侧垂下的三簇细叶、四枚随风翻滚的落叶和几缕头发。
 */
export const makeFoliage = (): THREE.InstancedBufferGeometry => {
  const anchors: number[] = [],
    params: number[] = [];
  for (const [x, y, z, angle, length] of [
    [751, 199, 6.4, -0.06, 68],
    [751, 199, 6.5, 0.61, 97],
    [750, 198, 6.42, 0.92, 66],
    [616, 148, 6.65, 0.12, 58],
    [616, 148, 6.65, 0.72, 96],
    [616, 148, 6.65, -0.42, 76],
    [1994, 190, 6.7, -1.11, 94],
    [1994, 190, 6.65, -0.47, 64],
  ]) {
    anchors.push(x, y, z, 0);
    params.push(angle, length, x * 0.08 + length * 0.13, 0);
  }
  for (const [x, z, phase, length] of [
    [1420, 6.7, 0.18, 62],
    [927, 7.52, 0.88, 46],
    [747, 5.45, 0.42, 75],
    [1730, 4.2, 0.67, 89],
  ]) {
    anchors.push(x, -60, z, 1);
    params.push(0.6, length, phase, 0);
  }
  for (let i = 0; i < 13; i++) {
    anchors.push(1014 + i * 1.4, 200 + i * 0.39, 7.99, 2);
    params.push(0.47, 116 + 56 * Math.sin(i * 1.7), i * 0.82, i / 12);
  }
  return instances(anchors, params, 24);
};
