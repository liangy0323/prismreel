import * as THREE from 'three';
import motion from './motion.glsl' with { type: 'text' };
import bellVertex from './bell.vert.glsl' with { type: 'text' };
import bellFragment from './bell.frag.glsl' with { type: 'text' };
import armsVertex from './oral-arms.vert.glsl' with { type: 'text' };
import armsFragment from './oral-arms.frag.glsl' with { type: 'text' };
import threadVertex from './filaments.vert.glsl' with { type: 'text' };
import threadFragment from './filaments.frag.glsl' with { type: 'text' };

/**
 * 只上传一次各片曲面的参数坐标。每个顶点的第三个分量表示独立叶片或触须的编号。
 */
const patch = (cols: number, rows: number, count: number) => {
  const geometry = new THREE.BufferGeometry();
  const vertices = new Float32Array((cols + 1) * (rows + 1) * count * 3);
  const indices = new Uint32Array(cols * rows * count * 6);
  let i = 0;
  let j = 0;
  for (let sheet = 0; sheet < count; sheet++) {
    for (let v = 0; v <= rows; v++) {
      for (let u = 0; u <= cols; u++) {
        const n = i / 3;
        vertices[i++] = u / cols;
        vertices[i++] = v / rows;
        vertices[i++] = sheet;
        if (v === rows || u === cols) continue;
        indices[j++] = n;
        indices[j++] = n + 1;
        indices[j++] = n + cols + 1;
        indices[j++] = n + 1;
        indices[j++] = n + cols + 2;
        indices[j++] = n + cols + 1;
      }
    }
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
};

/**
 * 将内外伞分面绘制，避免透明曲面随相机角度切换排序。口腕与触须在两层之间。
 */
export const createMedusa = (
  time: THREE.Uniform<number>,
  viewport: THREE.Uniform<THREE.Vector2>
): { root: THREE.Group; pose: (t: number, aspect: number) => void; dispose: () => void } => {
  const root = new THREE.Group();
  const phase = new THREE.Uniform(0);
  const dome = patch(384, 88, 1);
  const lining = patch(216, 48, 1);
  const arms = patch(20, 256, 8);
  const strands = patch(1, 112, 61);
  const materials: THREE.ShaderMaterial[] = [];
  const layer = (geometry: THREE.BufferGeometry, vert: string, frag: string, side: THREE.Side, inside = false) => {
    const material = new THREE.ShaderMaterial({
      uniforms: { time, phase, viewport },
      defines: inside ? { LINING: 1 } : {},
      vertexShader: motion + '\n' + vert,
      fragmentShader: frag,
      side,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      forceSinglePass: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = materials.length;
    root.add(mesh);
  };
  layer(dome, bellVertex, bellFragment, THREE.BackSide);
  layer(lining, bellVertex, bellFragment, THREE.BackSide, true);
  layer(strands, threadVertex, threadFragment, THREE.DoubleSide);
  layer(arms, armsVertex, armsFragment, THREE.DoubleSide);
  layer(lining, bellVertex, bellFragment, THREE.FrontSide, true);
  layer(dome, bellVertex, bellFragment, THREE.FrontSide);

  const pose = (t: number, aspect: number) => {
    const p = 2.02 * t + 0.21 * Math.sin(0.8 * t) - 1.26;
    phase.value = p;
    const push = 0.083 * Math.sin(p - 0.42) + 0.018 * Math.sin(2 * p - 0.4);
    const wide = THREE.MathUtils.smoothstep(aspect, 0.65, 1.6);
    const lean = 0.24 + 0.48 * wide + 0.093 * Math.cos(0.39 * t + 0.75);
    root.position.set(
      0.21 + 0.42 * wide + 0.21 * Math.sin(0.29 * t) + push * Math.sin(lean),
      0.61 + 0.106 * Math.cos(0.52 * t + 1.6) + push * Math.cos(lean) + 0.17 * (1 - wide),
      0.26 * Math.sin(0.36 * t + 0.4)
    );
    root.rotation.set(-0.29 + 0.23 * Math.sin(t * 0.43 - 0.4), 0.12 * t + 0.26 * Math.sin(0.24 * t), -lean, 'ZXY');
  };
  const dispose = () => {
    for (const material of materials) material.dispose();
    for (const geometry of [dome, lining, arms, strands]) geometry.dispose();
    root.clear();
  };
  return { root, pose, dispose };
};
