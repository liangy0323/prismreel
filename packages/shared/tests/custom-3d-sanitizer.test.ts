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

it('GLSL 静态校验拒绝递减/零步进/循环体改写变量/超限嵌套循环，同时放行合法固定递增循环', () => {
  const header = '#version 300 es\nprecision highp float;\nout vec4 outColor;\n';
  const wrap = (body: string) => `${header}void main(){ float a = 0.0; ${body} outColor = vec4(a); }`;

  // 合法固定递增循环与合理规模嵌套循环（16x16 = 256）
  expect(validateMusicFragment(wrap('for (int i = 0; i < 16; i++) { a += float(i); }'))).toBeUndefined();
  expect(validateMusicFragment(wrap('for (int i = 1; i <= 64; i += 2) { a += float(i); }'))).toBeUndefined();
  expect(
    validateMusicFragment(wrap('for (int x = 0; x < 16; x++) { for (int y = 0; y < 16; y++) { a += 0.01; } }'))
  ).toBeUndefined();

  // 非终止或超限循环绕过用例
  expect(validateMusicFragment(wrap('for (int i = 0; i < 10; i--) { a += 1.0; }'))).toBeDefined();
  expect(validateMusicFragment(wrap('for (int i = 0; i < 10; --i) { a += 1.0; }'))).toBeDefined();
  expect(validateMusicFragment(wrap('for (int i = 0; i < 10; i += 0) { a += 1.0; }'))).toBeDefined();
  expect(validateMusicFragment(wrap('for (int i = 0; i < 10; i++) { i = 0; }'))).toBeDefined();
  expect(validateMusicFragment(wrap('for (int i = 0; i < 10; i++) { i--; }'))).toBeDefined();
  expect(
    validateMusicFragment(wrap('for (int x = 0; x < 32; x++) { for (int y = 0; y < 32; y++) { a += 0.01; } }'))
  ).toContain('嵌套');
  expect(validateMusicFragment(wrap('for (int x = 0; x < 32; x++) for (int y = 0; y < 32; y++) a += 0.01;'))).toContain(
    '嵌套'
  );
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

it('兼容嵌套节点的角度摇摆、强拍缩放简写与粒子动画，二次校验结果稳定', () => {
  const scene = {
    nodes: [
      {
        kind: 'group',
        children: [
          { kind: 'box', animate: { swayDeg: 8, swayFreq: 0.5 } },
          { kind: 'sphere', animate: { audioScale: 0.25 } },
          { kind: 'particles', geometry: { count: 20 }, animate: { riseSpeed: 0.5, beatBurst: 0.15 } },
        ],
      },
    ],
  };
  const raw = JSON.stringify(scene);
  const checked = sanitizeCustom3DScene(scene);
  expect(checked.diagnostics).toEqual([]);
  expect(checked.scene?.nodes[0]?.children).toMatchObject([
    { animate: { swayDeg: 8, swayFreq: 0.5 } },
    { animate: { audioScale: { axis: 'all', source: 'beat', amount: 0.25 } } },
    { geometry: { count: 20, riseSpeed: 0.5, beatBurst: 0.15 } },
  ]);
  expect(sanitizeCustom3DScene(checked.scene)).toEqual(checked);
  expect(JSON.stringify(scene)).toBe(raw);
});
it('冲突粒子字段、越界和错误类型仍给出定位诊断', () => {
  const checked = sanitizeCustom3DScene({
    nodes: [
      { kind: 'particles', geometry: { riseSpeed: 2 }, animate: { riseSpeed: 1, beatBurst: 9 } },
      { kind: 'box', animate: { beatBurst: 1, swayFreq: 12, audioScale: true, unknown: 1 } },
    ],
  });
  const details = checked.diagnostics.join('；');
  for (const path of [
    'animate.riseSpeed',
    'geometry.beatBurst',
    'animate.beatBurst',
    'animate.swayFreq',
    'animate.swayDeg',
    'animate.audioScale',
    'animate.unknown',
  ])
    expect(details).toContain(path);
});
