import { trainLayer } from './train-landscape';

/**
 * 车窗边的旅行读物、汽水与耳机。按画幅独立排布道具，窄屏保留瓶口、书脊和耳机轮廓。
 */
export const trainCabin = (width: number, shade: string): HTMLCanvasElement => {
  const c = trainLayer(width, 900);
  const rect = (x: number, y: number, w: number, h: number, paint: string | CanvasGradient, r = 0) => {
    c.fillStyle = paint;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  };
  const shape = (path: string, paint: string | CanvasGradient, stroke = '', size = 1) => {
    const p = new Path2D(path);
    c.fillStyle = paint;
    c.fill(p);
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = size;
      c.stroke(p);
    }
  };
  const grad = (w: number, colors: string[], x = 0) => {
    const g = c.createLinearGradient(x, 0, x + w, 0);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  };
  const ellipse = (x: number, y: number, w: number, h: number, paint: string | CanvasGradient) => {
    c.fillStyle = paint;
    c.beginPath();
    c.ellipse(x, y, w, h, 0, 0, 7);
    c.fill();
  };
  const edge = Math.round(width * 0.065);
  // 老车厢的烤漆内壁、压条、橡胶密封圈和铝合金窗锁。
  rect(0, 0, width, 900, grad(width, [shade, '#76968f', '#fff2cd', '#a1c2b1', shade]));
  for (const [margin, y, color] of [
    [-21, 684, '#153547'],
    [-14, 677, '#96b5ad'],
    [-8, 668, '#e2e7ca'],
    [-3, 663, '#516973'],
    [6, 651, '#173341'],
  ] as const) {
    rect(edge + margin, -80, width - 2 * (edge + margin), y + 80, color, 57 - margin);
  }
  c.globalCompositeOperation = 'destination-out';
  rect(edge + 15, 47, width - 2 * (edge + 15), 594, '#000', 44);
  c.globalCompositeOperation = 'source-over';
  for (const y of [1, 31, 35, 40]) rect(0, y, width, y === 1 ? 28 : 3, y < 35 ? '#22414b' : '#729696');
  rect(edge + 54, 45, width - 2 * edge - 108, 3, '#fffbce');
  for (const s of [-1, 1]) {
    c.save();
    c.translate(s < 0 ? edge : width - edge, 644);
    c.scale(-s, 1);
    rect(-25, -700, 5, 742, '#123040');
    rect(-31, -700, 4, 742, '#98afb0');
    for (const y of [-492, -240, -39]) {
      ellipse(-13, y, 5, 5, '#263f50');
      ellipse(-14, y - 1, 3, 3, '#88b1b8');
    }
    rect(22, 5, 89, 25, '#193b4b', 6);
    rect(24, 6, 83, 18, '#739493', 5);
    rect(24, 6, 83, 4, '#ffeba9', 2);
    c.restore();
  }
  rect(0, 688, width, 7, shade);
  rect(0, 695, width, 6, '#fdd196');
  rect(0, 701, width, 199, grad(width, ['#633c31', '#d88548', '#ffe1a0', '#f9c179', '#703c34']));
  for (let i = 0; i < 380; i++) {
    const x = width * ((i * 0.381966) % 1),
      y = 702 + ((i * 61.35) % 192);
    rect(x, y, 10 + ((i * 137) % 214), i % 3 === 0 ? 1.5 : 0.8, i % 2 ? '#8d442618' : '#ffe09f73');
  }
  for (const y of [717, 738, 856, 890]) {
    rect(0, y, width, 2, '#723b317f');
    rect(0, y - 2, width, 2, '#ffe1a587');
  }
  shape('M0 702H' + width * 0.31 + 'L' + width * 0.12 + ' 900H0Z', '#3a324366');
  shape('M' + width * 0.78 + ' 700H' + width + 'V900H' + width * 0.92 + 'Z', '#49273464');
  // 翻开的书页边缘分层，左页夹着海边旅行的明信片。
  c.save();
  c.translate(width * 0.496, 747);
  c.scale(Math.min(1.22, width / 996), Math.min(1, width / 723));
  ellipse(-21, 83, 239, 42, '#52283365');
  for (let i = 5; i >= 0; i--) {
    c.save();
    c.translate(0, i * 2.3);
    shape(
      'M0 -10 Q-64 -35 -164 -12 L-220 96 Q-115 74 0 112 Q79 81 214 98 L159 -14 Q55 -35 0 -10Z',
      i === 5
        ? '#152f41'
        : i > 0
          ? '#d7985b'
          : grad(406, ['#fff0c9', '#fff4d4', '#ce9c70', '#fff5ce', '#fff8db'], -203),
      i === 0 ? '#fbdfad' : '#985740',
      1.4
    );
    c.restore();
  }
  shape('M0 -10 Q-5 39 0 111 L10 106 L7 -12Z', '#85543142');
  shape('M-49 90L-73 128L-60 125L-55 131L-39 91Z', '#c23f35');
  for (let y = 0; y < 84; y += 5) {
    const w = 108 + y / 3;
    for (let i = 0; i < w; i += 7) {
      if (y % 25 === 0 && i > w * 0.62) break;
      rect(26 + i, y + 5 - 13 * Math.sin((i / w) * 1.98), 3 + ((y + i) % 4), 1.24, '#7854478c');
      rect(-158 + i, y - 9 + (i / w) ** 2 * 12, 4 + ((y + i) % 3), 1.12, '#78544788');
    }
  }
  c.translate(-100, 36);
  c.rotate(-0.13);
  rect(-69, -39, 133, 82, '#70473861');
  rect(-67, -42, 135, 80, '#fff9dc');
  rect(-62, -38, 125, 64, '#50b9dc');
  rect(-62, -7, 125, 33, '#1d7e9c');
  ellipse(37, -23, 10, 10, '#ffedb8');
  shape('M-62 -13L-39 -26L-2 -11L16 -13L40 2H-62Z', '#234960');
  for (let i = 0; i < 20; i++) rect(-62 + i * 4, -1 + ((i * 17) % 26), 10 + i, 1.8, '#8ee1d9');
  c.restore();
  // 玻璃边缘的折射、凝水与瓶底的青色焦散。
  c.save();
  c.translate(width * (width < 970 ? 0.174 : 0.244), 776);
  c.scale(Math.min(1, width / 910 + 0.12), Math.min(1, width / 1360 + 0.45));
  ellipse(-39, 12, 83, 17, '#52343762');
  ellipse(-20, 9, 46, 13, '#5c837b');
  ellipse(-38, 16, 22, 5, '#fcf49c');
  const bottle =
    'M-16 -250L-18 -183 Q-18 -167 -32 -149Q-41 -139 -41 -120L-41 -8Q-41 12 0 12Q41 12 41 -8L41 -120Q41 -139 32 -149Q18 -167 18 -183L16 -250Z';
  shape(bottle, grad(82, ['#133f53', '#63cbd5', '#ddfff0a8', '#33c7d79c', '#057f9e', '#12465a'], -41), '#15465a', 2.6);
  shape(
    'M-15 -203 Q0 -197 15 -203 L15 -178 Q17 -163 32 -145Q39 -138 38 -125L38 -10 Q0 7 -38 -10 V-128 Q-37 -142 -25 -155 Q-13 -167 -15 -203Z',
    grad(79, ['#137f91', '#78ffe6', '#48d9e8', '#0395c3', '#084567'], -39)
  );
  ellipse(0, -202, 15, 4, '#bafaff');
  ellipse(0, -8, 34, 8, '#184358');
  rect(-20, -252, 40, 15, '#f3983c', 4);
  rect(-21, -242, 42, 5, '#a04023', 2);
  for (let i = -16; i < 20; i += 4) rect(i, -251, 1.4, 10, '#ffdc7a');
  rect(-40, -116, 80, 81, grad(80, ['#d78a42', '#fff4ac', '#ffdc5a', '#e49231'], -40), 4);
  ellipse(0, -77, 32, 32, '#fff9d1');
  ellipse(0, -78, 27, 27, '#0b80b0');
  c.font = 'italic bold 20px Georgia';
  c.fillStyle = '#fffad6';
  c.textAlign = 'center';
  c.fillText('Soda', 0, -72);
  rect(-13, -234, 4, 47, '#fffde4', 2);
  rect(-34, -134, 5, 94, '#fffeda99', 2);
  for (let i = 0; i < 54; i++) {
    const x = ((i * 37.957) % 67) - 33,
      y = -135 + ((i * 21.1) % 121);
    ellipse(x, y, 1.5, 2, '#0d546f60');
    ellipse(x - 0.7, y - 1, 0.94, 1.4, '#ffffffbb');
  }
  c.restore();
  // 耳机头梁由两条弧线包围，耳罩投下偏向左下方的长影。
  c.save();
  c.translate(width * (width < 880 ? 0.811 : 0.765), 780);
  const scale = Math.min(1.08, width / 1220 + 0.094);
  c.scale(scale, scale);
  ellipse(17, 31, 169, 34, '#43253490');
  const cable = new Path2D('M-81 40C-184 100 -333 0 -351 96S-80 81 -219 183');
  c.lineWidth = 5;
  c.strokeStyle = '#162539';
  c.stroke(cable);
  shape('M-118 6 C-242 -180 166 -220 135 0 L114 -3 C142 -166 -185 -146 -96 9Z', '#122336', '#1d3044', 4);
  shape('M-137 -34 C-162 -166 150 -185 136 -19 C123 -161 -150 -133 -137 -34Z', '#628998');
  shape('M-135 -59 Q-97 -146 32 -139Q-90 -134 -135 -59Z', '#fff4c3');
  for (const side of [-1, 1]) {
    c.save();
    c.translate(side * 94, 3);
    c.rotate(side * 0.6);
    rect(-11, -69, 22, 55, '#b37b42', 7);
    rect(-8, -68, 5, 51, '#f9cb81');
    ellipse(-side * 18, 4, 37, 60, '#102237');
    ellipse(-side * 20, 4, 32, 53, '#324659');
    ellipse(-side * 22, 4, 22, 39, '#091c30');
    ellipse(side * 9, 0, 34, 57, '#111f31');
    ellipse(side * 13, 0, 30, 52, grad(52, ['#102a44', '#5c7485', '#0d1d32'], -24));
    ellipse(side * 19, 2, 24, 43, '#ffbe64');
    ellipse(side * 20, 3, 22, 41, '#1b3547');
    ellipse(side * 20, 3, 12, 22, '#50707a');
    c.restore();
  }
  c.restore();
  return c.canvas;
};
