import { expect, it } from '@rstest/core';
import { Object3D } from 'three';
import type { Custom3DNode } from '@prismreel/shared';

import { sampleThreeNoise } from '../../src/engine/three/procedural-textures';
import { applyThreeNodeMotion, sampleParticleHeight } from '../../src/engine/three/three-scene-renderer';

it('节点重复渲染同一时间点时具有相同位置、转角和音频缩放', () => {
  const node = new Object3D();
  const spec: Custom3DNode = {
    kind: 'box',
    position: [2, 0, 0],
    animate: { rotateSpeed: [0, 1, 0], audioScale: { axis: 'all', source: 'bass', amount: 0.5 } },
  };
  const audio = { bass: 0.4, mid: 0, high: 0, beat: 0, pan: 0 };
  const render = (t: number) => {
    applyThreeNodeMotion(node, spec, t, audio, 1);
    return [node.position.x, node.rotation.y, node.scale.x];
  };
  expect(render(3)).toEqual([2, 3, 1.2]);
  render(1);
  expect(render(3)).toEqual([2, 3, 1.2]);
  expect(sampleThreeNoise(9)).toBe(sampleThreeNoise(9));
  expect(sampleThreeNoise(9)).not.toBe(sampleThreeNoise(10));
});

it('摆动使用角度和绝对时间，粒子上升和下降可循环并可回放', () => {
  const node = new Object3D();
  const spec: Custom3DNode = { kind: 'box', rotation: [0, 0, 0.1], animate: { swayDeg: 30, swayFreq: 0.5 } };
  const render = (time: number) => {
    applyThreeNodeMotion(node, spec, time, { bass: 0, mid: 0, high: 0, beat: 0, pan: 0 }, 1);
    return node.rotation.z;
  };
  expect(render(0.5)).toBeCloseTo(0.1 + Math.PI / 6);
  expect(render(1.5)).toBeCloseTo(0.1 - Math.PI / 6);
  expect(render(0.5)).toBeCloseTo(0.1 + Math.PI / 6);
  expect(sampleParticleHeight(0.4, 0.2)).toBeCloseTo(-0.4);
  expect(sampleParticleHeight(-0.4, -0.2)).toBeCloseTo(0.4);
});
