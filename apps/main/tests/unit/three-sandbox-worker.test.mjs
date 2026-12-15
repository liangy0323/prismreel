import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const { createThreeSandboxSessionManager } = require('../../dist/studios/music-visual/three-sandbox-worker.js');

const basePalette = { bg: '#050b16', c1: '#38bdf8', c2: '#6366f1', c3: '#a855f7', accent: '#7dd3fc' };
const baseFrame = (time) => ({
  time,
  rawTime: time,
  width: 1280,
  height: 720,
  aspect: 16 / 9,
  speed: 1,
  intensity: 1,
  seed: 42,
  palette: basePalette,
  audio: { bass: 0.4, mid: 0.3, high: 0.2, beat: 0.1, pan: 0, spectrum: new Array(32).fill(0.1) },
  params: { strandScale: 1.5 },
});

describe('QuickJS-NG 3D 隔离沙箱会话管理器（three-sandbox-worker）', () => {
  it('可执行程序化 BufferGeometry 与自定义 ShaderMaterial，并在回跳时产生完全一致的输出', async (t) => {
    const manager = createThreeSandboxSessionManager();
    t.after(() => manager.disposeAll());

    const ping = await manager.handleRequest({ id: 1, type: 'ping' });
    assert.equal(ping.ok, true);
    assert.ok(typeof ping.wasmInitMs === 'number' && ping.wasmInitMs >= 0);

    const code = `
      function build(api) {
        const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
        const idx = new Uint16Array([0, 1, 2]);
        const geo = api.createBufferGeometry({ position: pos, index: idx });
        const tex = api.useTextureSlot('cover');
        const mat = api.createShaderMaterial({
          vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: 'uniform float uTime; void main(){ gl_FragColor = vec4(uTime, 0.5, 1.0, 1.0); }',
          uniforms: { uTime: 0, uTex: tex },
        });
        const mesh = api.addMesh({ id: 'tri', geometry: geo, material: mat });
        return {
          update(frame) {
            api.setTransform(mesh, { position: [Math.sin(frame.time) * frame.params.strandScale, Math.random(), 0] });
            api.setUniforms(mat, { uTime: frame.time });
          },
        };
      }
    `;

    const built = await manager.handleRequest({
      id: 2,
      type: 'build',
      sessionId: 'trial',
      code,
      seed: 42,
      params: { strandScale: 1.5 },
      allowedTextureSlots: ['cover'],
      palette: basePalette,
    });
    assert.equal(built.ok, true, built.error);
    assert.equal(built.hasUpdate, true);
    assert.equal(built.sceneIR.geometries.length, 1);
    assert.equal(built.binaries.length, 2);

    const u1 = await manager.handleRequest({ id: 3, type: 'update', sessionId: 'trial', frame: baseFrame(0.5) });
    const uMid = await manager.handleRequest({ id: 4, type: 'update', sessionId: 'trial', frame: baseFrame(2.5) });
    const u2 = await manager.handleRequest({ id: 5, type: 'update', sessionId: 'trial', frame: baseFrame(0.5) });
    assert.equal(u1.ok, true);
    assert.equal(uMid.ok, true);
    assert.equal(u2.ok, true);
    // 即使脚本调用了 Math.random()，按帧确定性重播种仍保证 0.5s 回跳完全一致
    assert.deepEqual(u1.commands, u2.commands);
    assert.notDeepEqual(u1.commands.transforms.tri.position, uMid.commands.transforms.tri.position);
  });

  it('严格拦截死循环、内存炸弹、未授权纹理槽位与宿主全局访问', async (t) => {
    const manager = createThreeSandboxSessionManager();
    t.after(() => manager.disposeAll());

    // 1. 宿主全局隔离检查
    const probeRes = await manager.handleRequest({
      id: 10,
      type: 'build',
      sessionId: 'sec-1',
      code: `
        function build(api) {
          if (typeof process !== 'undefined' || typeof require !== 'undefined' || typeof fetch !== 'undefined') {
            throw new Error('HOST_LEAK');
          }
          api.addGroup({ id: 'ok' });
          return {};
        }
      `,
      seed: 1,
      params: {},
      allowedTextureSlots: [],
      palette: basePalette,
    });
    assert.equal(probeRes.ok, true);

    // 2. 未授权纹理槽位拦截
    const slotRes = await manager.handleRequest({
      id: 11,
      type: 'build',
      sessionId: 'sec-2',
      code: `function build(api) { api.useTextureSlot('secret-ref'); return {}; }`,
      seed: 1,
      params: {},
      allowedTextureSlots: ['cover'],
      palette: basePalette,
    });
    assert.equal(slotRes.ok, false);
    assert.match(slotRes.error, /未授权/);

    // 3. 内存炸弹硬上限拦截
    const memRes = await manager.handleRequest({
      id: 12,
      type: 'build',
      sessionId: 'sec-3',
      code: `function build() { const a = []; for (let i = 0; i < 4000; i++) a.push(new Float32Array(1024 * 1024)); return {}; }`,
      seed: 1,
      params: {},
      allowedTextureSlots: [],
      palette: basePalette,
    });
    assert.equal(memRes.ok, false);
    assert.match(memRes.error, /out of memory|memory/i);

    // 4. 死循环中断器拦截（且拦截后新会话仍可正常执行）
    const loopRes = await manager.handleRequest({
      id: 13,
      type: 'build',
      sessionId: 'sec-4',
      code: `function build() { while (true) {} }`,
      seed: 1,
      params: {},
      allowedTextureSlots: [],
      palette: basePalette,
    });
    assert.equal(loopRes.ok, false);
    assert.match(loopRes.error, /interrupt/i);

    const recoverRes = await manager.handleRequest({
      id: 14,
      type: 'build',
      sessionId: 'sec-4',
      code: `function build(api) { api.addGroup({ id: 'recovered' }); return {}; }`,
      seed: 1,
      params: {},
      allowedTextureSlots: [],
      palette: basePalette,
    });
    assert.equal(recoverRes.ok, true);
  });
});
