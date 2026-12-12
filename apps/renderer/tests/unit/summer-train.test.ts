import { expect, it } from '@rstest/core';
import { PerspectiveCamera, Vector2, Vector3 } from 'three';
import {
  createVerge,
  createTelegraph,
  createFlock,
  nearestCanopy,
  POLE_GAP,
  GROVE_LENGTH,
  ROADSIDE,
  setTrainView,
  trackOffset,
  TRAIN_SPEED,
} from '../../src/engine/flagship/train-landscape';

it('固定机位在三种画幅下保持地平线与窗框的相对位置，近树比远景移动得快', () => {
  const camera = new PerspectiveCamera(50, 1, 0.15, 290);
  const crop = new Vector2();
  for (const aspect of [16 / 9, 1, 9 / 16]) {
    setTrainView(camera, crop, aspect);
    const horizon = new Vector3(0, 3.25, -100).project(camera);
    expect(0.5 - horizon.y * crop.y * 0.5).toBeCloseTo(0.451, 6);
    for (const x of [600, 1065]) expect(Math.abs(((x / 1672 - 0.5) * 2) / crop.x)).toBeLessThan(1);
    const motion = (depth: number) => Math.abs(new Vector3(-TRAIN_SPEED / 60, 2, -depth).project(camera).x);
    expect(motion(12) / motion(120)).toBeCloseTo(10, 6);
  }
});

it('列车里程可直接跳转，树木和线杆在视锥外完成循环', () => {
  for (const [start, z, , width] of ROADSIDE) {
    expect(trackOffset(start, GROVE_LENGTH, start)).toBeCloseTo(0);
    expect(trackOffset(start + GROVE_LENGTH - 1, GROVE_LENGTH, start)).toBeCloseTo(1);
    expect(Math.abs(trackOffset(start + GROVE_LENGTH * 0.5, GROVE_LENGTH, start))).toBeGreaterThan(z + width);
  }
  expect(trackOffset(14 + POLE_GAP, POLE_GAP, 14)).toBe(0);
  const first = new Vector3();
  const repeated = new Vector3();
  nearestCanopy(196 + 11 * 0.46, first);
  nearestCanopy(196 + 11 * 0.46 + GROVE_LENGTH, repeated);
  expect(first.x).toBeCloseTo(0);
  expect(first.distanceTo(repeated)).toBeLessThan(1e-6);
});

it('沿线几何没有无效顶点，重建场景时草丛分布一致', () => {
  const verge = createVerge();
  const rebuilt = createVerge();
  expect(verge.getAttribute('root').array.every((n, i) => n === rebuilt.getAttribute('root').array[i])).toBe(true);
  for (const geometry of [verge, rebuilt, createTelegraph(), createFlock()]) {
    const vertices = geometry.getAttribute('position');
    expect(vertices.array.every(Number.isFinite)).toBe(true);
    expect(geometry.index?.array.every((i) => i < vertices.count)).toBe(true);
    geometry.dispose();
  }
});
