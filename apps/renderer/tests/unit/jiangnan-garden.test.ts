import { expect, it } from '@rstest/core';
import { DoubleSide, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster } from 'three';
import { createGarden, EAVES, EYE_HEIGHT, gardenPoint, setGardenView } from '../../src/engine/flagship/jiangnan-garden';

it('不同画幅下亭基、桥脚与镜面取样共用一条接水线，月洞窗保留在取景框内', () => {
  const view = new PerspectiveCamera();
  const mirror = view.clone();
  view.position.y = EYE_HEIGHT;
  mirror.position.y = -EYE_HEIGHT;
  view.updateMatrixWorld();
  mirror.updateMatrixWorld();
  const windowCenter = gardenPoint(496, 425, 10);
  for (const aspect of [16 / 9, 1, 9 / 16]) {
    setGardenView(view, mirror, aspect);
    expect(Math.abs(windowCenter.clone().project(view).x)).toBeLessThan(0.8);
    for (const [x, y] of [
      [496, 616],
      [730, 596],
      [1204, 557],
      [1464, 626],
    ]) {
      const base = gardenPoint(x, y);
      expect(base.y).toBeCloseTo(0, 6);
      const direct = base.clone().project(view);
      const reflected = base.clone().project(mirror);
      expect(direct.z).toBeCloseTo(reflected.z, 6);
      expect(direct.y).toBeLessThan(0);
      expect(reflected.y).toBeGreaterThan(-1);
      expect(reflected.y).toBeLessThan(1);
    }
  }
});

it('檐口在水面上方并伸出亭基，水滴落在可见水面内', () => {
  const camera = new PerspectiveCamera();
  camera.position.y = EYE_HEIGHT;
  camera.updateMatrixWorld();
  setGardenView(camera, camera.clone(), 16 / 9);
  const land = new Mesh(createGarden(), new MeshBasicMaterial({ side: DoubleSide }));
  const ray = new Raycaster();
  for (const source of EAVES) {
    const edge = source.clone().project(camera);
    const water = source.clone().setY(0);
    const impact = water.clone().project(camera);
    expect(edge.y).toBeGreaterThan(0);
    expect(impact.y).toBeLessThan(0);
    expect(impact.y).toBeGreaterThan(-1);
    ray.set(camera.position, water.clone().sub(camera.position).normalize());
    ray.far = camera.position.distanceTo(water);
    expect(ray.intersectObject(land)).toHaveLength(0);
  }
  land.geometry.dispose();
  land.material.dispose();
});
