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

it('规范化生成模型的雾密度、环绕镜头和零厚度平面，持久化后再次校验无损', () => {
  const result = sanitizeCustom3DScene({
    environment: { preset: 'soft-dusk', fog: { color: '#112233', density: 0.03 } },
    camera: { motion: { type: 'orbit', speed: 0.2 } },
    nodes: [{ kind: 'sphere' }, { kind: 'cone' }, { kind: 'box' }, { kind: 'plane', geometry: { size: [6, 6, 0] } }],
  });
  expect(result.diagnostics).toEqual([]);
  expect(result.scene?.environment).toMatchObject({ envPreset: 'soft-dusk', fog: { color: '#112233', density: 0.03 } });
  expect(result.scene?.camera?.motion).toEqual({ orbitSpeed: 0.2 });
  expect(result.scene?.nodes[3]).toMatchObject({ geometry: { size: [6, 6, 1] } });
  expect(sanitizeCustom3DScene(result.scene)).toEqual(result);
});

it('不吞掉歧义环境参数、未知运动和越界值', () => {
  const result = sanitizeCustom3DScene({
    environment: { envPreset: 'cool-neon', preset: 'soft-dusk', fog: { density: -1 } },
    camera: { motion: { type: 'script', speed: 99 } },
    nodes: [{ kind: 'box', geometry: { size: [6, 6, 900] } }],
  });
  const details = result.diagnostics.join('\n');
  for (const field of ['environment.preset', 'fog.density', 'motion.type', 'geometry.size[2]'])
    expect(details).toContain(field);
});
