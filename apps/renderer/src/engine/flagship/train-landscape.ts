/**
 * 各景深层使用独立的固定种子。裁剪或回放不改变云团、树冠与民居的位置。
 */
const randomSource = (seed: number) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};

/**
 * 创建只绘制一次的离屏图层，按纵向色阶铺底。
 */
export const trainLayer = (w: number, h: number, colors: string[] = []): CanvasRenderingContext2D => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  if (colors.length) {
    const g = c.createLinearGradient(0, 0, 0, h);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  return c;
};

/**
 * 积雨云的迎光面由大小不同的弧簇堆叠，底部保留带蓝紫反光的水平云带。
 */
export const summerSky = (sky: string): HTMLCanvasElement => {
  const c = trainLayer(1920, 540, ['#0a509f', sky, '#52c7fc', '#b9edff', '#fffede']);
  const rand = randomSource(2207);
  const cloud = (x: number, y: number, r: number) => {
    const blobs = Array.from({ length: 33 }, (_, i) => {
      const t = rand() * 6.283,
        d = rand() * 0.9;
      return [
        x + Math.sin(t) * r * d,
        y + Math.cos(t) * r * d,
        (0.24 + rand() * 0.29 + (i === 0 ? 0.42 : 0)) * r,
      ] as const;
    });
    for (const [px, py, size] of blobs) {
      const g = c.createLinearGradient(px - size * 0.28, py - size - r * 0.18, px + size * 0.16, py + size + r * 0.32);
      g.addColorStop(0, '#fffef2');
      g.addColorStop(0.24, '#f4fcff');
      g.addColorStop(0.55, '#c1e2fc');
      g.addColorStop(0.87, '#90beee');
      g.addColorStop(1, '#88b8e7');
      c.fillStyle = g;
      c.beginPath();
      c.arc(px, py, size, 0, 7);
      c.fill();
      for (let j = 0; j < 32; j++) {
        const a = rand() * 6.28;
        c.fillStyle = a > 3 ? '#fafcf68c' : '#9ac4f644';
        c.beginPath();
        c.arc(px + Math.cos(a) * size * 0.97, py + Math.sin(a) * size * 0.95, size * rand() * 0.22, 0, 7);
        c.fill();
      }
    }
  };
  for (let i = 0; i < 230; i++) {
    c.fillStyle = 'rgba(255,255,255,' + rand() * 0.5 + ')';
    c.beginPath();
    c.ellipse(rand() * 1920, 337 + rand() * 115, rand() * 74, 0.3 + rand() * 1.7, -0.047, 0, 7);
    c.fill();
  }
  for (const [x, y, r] of [
    [330, 345, 80],
    [510, 323, 108],
    [631, 204, 82],
    [696, 273, 117],
    [834, 336, 87],
    [582, 364, 80],
    [964, 386, 57],
    [1360, 347, 92],
    [1544, 211, 113],
    [1468, 328, 145],
    [1264, 394, 74],
    [1057, 410, 45],
  ] as const)
    cloud(x, y, r);
  for (let i = 0; i < 38; i++) cloud(rand() * 1920, 430 + rand() * 60, 15 + rand() * 32);
  // 用多尺度扰动打散规则圆弧，保留云顶的碎边和层叠的青色阴影。
  const pixels = c.getImageData(0, 0, 1920, 540);
  const data = new Uint32Array(pixels.data.buffer),
    source = data.slice();
  const dx = new Float32Array(540);
  for (let y = 0; y < dx.length; y++)
    dx[y] = 4 * Math.sin(y * 0.115) + 2 * Math.sin(y * 0.23) + 0.9 * Math.sin(y * 0.62);
  for (let x = 11; x < 1909; x++) {
    const shift = 5 * Math.sin(x * 0.071) + 2 * Math.sin(x * 0.161) + Math.sin(x * 0.39);
    for (let y = 76; y < 508; y++) {
      const srcX = x + Math.round(dx[y]! + 0.64 * dx[(x + y) % 540]!);
      const srcY = y + Math.round(shift + 0.73 * dx[(x + 2 * y) % 540]!);
      data[y * 1920 + x] = source[srcY * 1920 + srcX]!;
    }
  }
  c.putImageData(pixels, 0, 0);
  for (let i = 0; i < 90; i++) {
    c.fillStyle = 'rgba(243,253,255,' + rand() * 0.29 + ')';
    c.beginPath();
    c.ellipse(rand() * 1920, 304 + rand() * 104, rand() * 91, 0.4 + rand() * 3, -0.02, 0, 7);
    c.fill();
  }
  // 高空留一道细长的航迹，在移动较慢的云层上提供远近参照。
  c.fillStyle = '#ffffed9e';
  c.beginPath();
  c.moveTo(890, 232);
  c.lineTo(1460, 12);
  c.lineTo(1490, 6);
  c.closePath();
  c.fill();
  c.fillStyle = '#fffff4';
  c.fillRect(885, 232, 6, 2);
  return c.canvas;
};

/**
 * 山脊在图层首尾使用整周期谐波，使列车长时间移动时山线连续。
 */
export const summerMountains = (): HTMLCanvasElement => {
  const c = trainLayer(2400, 535);
  const rand = randomSource(128);
  for (const [index, color] of ['#8fc5e9', '#60a6d2', '#387caa', '#246c87'].entries()) {
    const base = 390 + index * 31;
    const ridge = (x: number) => {
      const a = (x * Math.PI) / 1200;
      return (
        base +
        (23 - index * 4) * Math.cos(a * 3 + index * 2) +
        17 * Math.sin(5 * a + index) +
        8 * Math.sin(13 * a) +
        4 * Math.sin(31 * a)
      );
    };
    const g = c.createLinearGradient(0, base - 35, 0, base + 55);
    g.addColorStop(0, color);
    g.addColorStop(1, '#b9e4e7');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, 535);
    for (let x = 0; x <= 2400; x += 2) c.lineTo(x, ridge(x) - rand() * (index + 2));
    c.lineTo(2400, 535);
    c.fill();
    for (let i = 0; i < 630; i++) {
      const x = rand() * 2400,
        y = ridge(x) + rand() * 8;
      c.fillStyle = rand() > 0.52 ? '#d4f1ee27' : '#195c9621';
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x - 6, y + 17);
      c.lineTo(x - 8 - rand() * 37, y + 31);
      c.lineTo(x - 5, y + 8);
      c.fill();
    }
  }
  return c.canvas;
};

/**
 * 房屋、林带与电线跨越田埂，绘制到可平移的中景带。
 */
export const summerVillage = (): HTMLCanvasElement => {
  const c = trainLayer(2400, 180);
  const rand = randomSource(291);
  const canopy = (x: number, y: number, r: number) => {
    for (let i = 0; i < 65; i++) {
      const d = Math.sqrt(rand()) * r,
        a = rand() * Math.PI * 2;
      const dx = Math.sin(a) * d,
        dy = Math.cos(a) * d;
      c.fillStyle =
        dy < -r * 0.43
          ? rand() > 0.53
            ? '#9dca49'
            : '#5fa948'
          : dy > r * 0.35
            ? '#124f58'
            : rand() > 0.45
              ? '#258161'
              : '#19685c';
      c.beginPath();
      c.arc(x + dx, y + dy, 0.8 + rand() * 0.39 * r, 0, 7);
      c.fill();
    }
  };
  for (let i = 0; i < 360; i++) canopy(rand() * 2400, 102, 6 + rand() * 13);
  for (let i = 0; i < 26; i++) {
    const x = 40 + rand() * 2260,
      y = 82 + rand() * 22,
      w = 24 + rand() * 51,
      h = w * (0.22 + 0.14 * rand());
    c.fillStyle = '#f9eecb';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#7da0a7';
    c.fillRect(x + w * 0.63, y, w * 0.37, h);
    c.fillStyle = '#204f69';
    c.fillRect(x, y, w, 3);
    for (let j = 0; j < 4; j++) c.fillRect(x + 3 + j * w * 0.14, y + h * 0.31, w * 0.094, h * 0.48);
    c.fillStyle = i % 6 === 0 ? '#b35439' : '#23537a';
    c.beginPath();
    c.moveTo(x - 5, y + 1);
    c.lineTo(x + 7, y - h * 0.53);
    c.lineTo(x + w - 8, y - h * 0.53);
    c.lineTo(x + w + 4, y + 1);
    c.fill();
    c.fillStyle = '#ecf6ef';
    c.fillRect(x + 7, y - h * 0.53, w - 15, 1.6);
    c.fillStyle = '#143f55';
    c.fillRect(x + w * 0.7, y - h * 0.93, 1, h * 0.55);
    c.fillRect(x + w * 0.7 - 4, y - h * 0.86, 9, 1);
  }
  for (let i = 0; i < 145; i++) {
    const x = rand() * 2400;
    if (i % 8 === 0) {
      c.fillStyle = '#275769';
      c.fillRect(x, 40, 3, 79);
      for (let y = 35; y < 87; y += 10) canopy(x, y, y * 0.16);
    }
    canopy(x, 117, 5 + rand() * 15);
  }
  c.strokeStyle = '#295472';
  c.fillStyle = '#204666';
  for (let x = 28; x < 2400; x += 240) {
    c.fillRect(x, 38, 3, 95);
    c.fillRect(x - 11, 45, 25, 2);
    for (const h of [43, 49]) {
      c.beginPath();
      c.moveTo(x - 240, h);
      c.quadraticCurveTo(x - 120, h + 26, x, h);
      c.stroke();
    }
  }
  return c.canvas;
};

/**
 * 田畔与前景草丛分别平移，稻穗使用细笔触保留近处的速度感。
 */
export const summerField = (tone: string, near: boolean): HTMLCanvasElement => {
  const c = trainLayer(2400, near ? 110 : 194, near ? [] : ['#629842', tone, '#e7ed6b', '#81b536', '#47864c']);
  const rand = randomSource(887);
  if (!near) {
    for (const y of [3, 14, 29, 53, 88, 128]) {
      c.fillStyle = '#487b33';
      c.fillRect(0, y, 2400, 3);
      c.fillStyle = '#e5ef80';
      c.fillRect(0, y + 4, 2400, 2);
      for (let i = 0; i < 9; i++) {
        c.fillStyle = rand() < 0.4 ? '#f4f88787' : '#367e4745';
        c.fillRect(rand() * 2400, y + 3, rand() * 340, 3 + y * 0.16);
      }
    }
    for (let i = 0; i < 6400; i++) {
      c.fillStyle = rand() < 0.53 ? '#2c6c4155' : '#ffff9c8a';
      c.fillRect(rand() * 2400, rand() * 168, rand() * 19, 0.6 + rand() * 1.2);
    }
  } else {
    for (let i = 0; i < 3700; i++) {
      const x = rand() * 2400,
        y = rand() * 69 + 18 + 14 * Math.sin((x * Math.PI) / 200);
      c.fillStyle = y < 44 ? '#9fce39' : y < 60 ? '#5d9e32' : '#216341';
      c.beginPath();
      c.moveTo(x - 24, y);
      c.lineTo(x, 110);
      c.lineTo(x + 17, 110);
      c.fill();
      if (rand() > 0.73) {
        c.fillStyle = rand() > 0.36 ? '#ffe068' : '#ffffd7';
        c.fillRect(x - 22, y, 6 + rand() * 17, 2 + rand() * 4);
      }
    }
  }
  return c.canvas;
};
