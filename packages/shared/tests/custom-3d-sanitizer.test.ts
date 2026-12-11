import { expect, it } from '@rstest/core';
import { sanitizeCustom3DScene, validateMusicFragment } from '../src';

it('保留层级几何、材质和镜头运动', () => {
  const scene = {
    nodes: [
      {
        kind: 'group',
        children: [{ kind: 'box', geometry: { size: [3, 0.2, 2] }, material: { texture: 'walnut-wood' } }],
      },
    ],
    camera: { position: [4, 2, 6], motion: { orbitSpeed: 0.2 } },
  };
  const result = sanitizeCustom3DScene(scene);
  expect(result.diagnostics).toEqual([]);
  expect(result.scene).toMatchObject(scene);
});

it('标出越界、资源地址、保留键及循环结构的字段路径', () => {
  const cycle = { kind: 'group', children: [] as unknown[] };
  cycle.children.push(cycle);
  const result = sanitizeCustom3DScene({
    nodes: [
      { kind: 'box', geometry: JSON.parse('{"size":[1,1000,1],"url":"external.glb","constructor":"invalid"}') },
      cycle,
    ],
  });
  expect(result.diagnostics.join('\n')).toMatch(/geometry.size/);
  expect(result.diagnostics.join('\n')).toMatch(/geometry.url/);
  expect(result.diagnostics.join('\n')).toMatch(/geometry.constructor/);
  expect(result.diagnostics.join('\n')).toContain('深度');
  const shader = '#version 300 es\nprecision highp float;\nout vec4 outColor;\n';
  expect(validateMusicFragment(shader + 'void main(){ outColor = vec4(1.); }')).toBeUndefined();
  expect(validateMusicFragment(shader + 'void main(){ while(true){} }')).toContain('循环');
});
