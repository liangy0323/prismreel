import {
  CUSTOM_3D_PROGRAM_FORMAT_VERSION,
  CUSTOM_3D_RUNTIME_VERSION,
  DEFAULT_MUSIC_VISUAL_SCENE,
  applyCustom3DProgramPatch,
  validateCustom3DProgram,
} from '@prismreel/shared';
import type { MusicVisualScene } from '@prismreel/shared';

import { createSilentAudioFrame } from '@/engine/audio/silent-frame';
import { OffscreenMusicCompositor } from '@/engine/export/offscreen-compositor';
import { MusicVisualEngine } from '@/engine/music-visual-engine';
import { registerThreeSandboxConnector } from '@/engine/three/three-sandbox-client';
import type { ForegroundOverlayContext } from '@/types';

const JELLYFISH_PROGRAM_CODE = `
function build(api) {
  function makePatch(cols, rows, count) {
    const vCount = (cols + 1) * (rows + 1) * count;
    const positions = new Float32Array(vCount * 3);
    const indices = new Uint32Array(cols * rows * count * 6);
    let p = 0;
    let q = 0;
    for (let s = 0; s < count; s++) {
      for (let r = 0; r <= rows; r++) {
        const v = r / rows;
        for (let c = 0; c <= cols; c++) {
          const u = c / cols;
          const idx = p / 3;
          positions[p++] = u;
          positions[p++] = v;
          positions[p++] = s;
          if (r < rows && c < cols) {
            indices[q++] = idx;
            indices[q++] = idx + 1;
            indices[q++] = idx + cols + 1;
            indices[q++] = idx + 1;
            indices[q++] = idx + cols + 2;
            indices[q++] = idx + cols + 1;
          }
        }
      }
    }
    return api.createBufferGeometry({ position: positions, index: indices });
  }

  const bellVert = \`
    uniform float uPhase;
    varying float vRim;
    void main() {
      float u = position.x * 6.2831853;
      float v = position.y;
      float pulse = sin(uPhase - v * 2.4) * 0.14;
      float r = sin(v * 1.5708) * (1.2 + pulse * v);
      float y = cos(v * 1.5708) * 1.0 - 0.12 * pulse * (1.0 - v);
      vec3 pos = vec3(r * cos(u), y, r * sin(u));
      vec4 mv = modelViewMatrix * vec4(pos, 1.0);
      vec3 n = normalize(normalMatrix * normalize(vec3(cos(u), 0.7 - v * 0.8, sin(u))));
      vRim = pow(1.0 - abs(dot(n, normalize(-mv.xyz))), 2.0);
      gl_Position = projectionMatrix * mv;
    }
  \`;

  const bellFrag = \`
    uniform vec3 uColor;
    varying float vRim;
    void main() {
      vec3 glow = uColor * (0.45 + 1.0 * vRim);
      float a = clamp(0.22 + 0.65 * vRim, 0.0, 0.92);
      gl_FragColor = vec4(glow * a, a);
    }
  \`;

  const strandVert = \`
    uniform float uPhase;
    uniform float uStrandLength;
    varying float vAlong;
    void main() {
      float side = (position.x - 0.5) * 0.028;
      float v = position.y;
      float idx = position.z;
      vAlong = v;
      float ang = idx * 2.3999632;
      float ring = 0.25 + 0.75 * fract(idx * 0.371);
      float sway = sin(uPhase * 0.9 - v * 4.0 + idx) * (0.1 + 0.3 * v);
      vec3 pos = vec3(cos(ang) * ring + sway + side, 0.1 - v * 2.4 * uStrandLength, sin(ang) * ring);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    }
  \`;

  const strandFrag = \`
    varying float vAlong;
    void main() {
      float fade = (1.0 - smoothstep(0.6, 1.0, vAlong)) * smoothstep(0.0, 0.06, vAlong);
      gl_FragColor = vec4(vec3(0.35, 0.88, 1.0) * fade, fade * 0.7);
    }
  \`;

  const domeGeo = makePatch(96, 32, 1);
  const strandsGeo = makePatch(1, 48, 36);
  const bellMat = api.createShaderMaterial({
    vertexShader: bellVert,
    fragmentShader: bellFrag,
    side: 'double',
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: 'additive',
    uniforms: { uPhase: 0, uColor: [0.35, 0.88, 1.0] },
  });
  const strandMat = api.createShaderMaterial({
    vertexShader: strandVert,
    fragmentShader: strandFrag,
    side: 'double',
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: 'additive',
    uniforms: { uPhase: 0, uStrandLength: Number(api.params.strandLength || 1.0) },
  });
  const root = api.addGroup({ id: 'medusa' });
  api.addMesh({ id: 'dome', parent: root, geometry: domeGeo, material: bellMat, renderOrder: 1 });
  api.addMesh({ id: 'strands', parent: root, geometry: strandsGeo, material: strandMat, renderOrder: 2 });
  api.setEnvironment({ background: '#030d1d' });
  api.setCamera({ position: [0, 0.2, 5.8], lookAt: [0, -0.4, 0], fov: 38 });
  return {
    update(frame) {
      const phase = frame.time * 2.0;
      api.setTransform(root, {
        position: [0.22 * Math.sin(frame.time * 0.5), 0.2 + 0.14 * Math.sin(phase), 0],
        rotation: [-0.2, frame.time * 0.2, -0.18],
      });
      api.setUniforms(bellMat, { uPhase: phase });
      api.setUniforms(strandMat, { uPhase: phase, uStrandLength: Number(frame.params.strandLength || 1.0) });
    },
  };
}
`;

const CRYSTAL_DISC_CODE = `
function build(api) {
  const tex = api.useTextureSlot('cover');
  const discGeo = api.createCylinderGeometry({ radiusTop: 1.35, radiusBottom: 1.35, height: 0.06, radialSegments: 48 });
  const petalGeo = api.createPlaneGeometry({ width: 0.14, height: 0.08 });
  const discMat = api.createStandardMaterial({ color: '#ffffff', map: tex, roughness: 0.2, metalness: 0.15 });
  const petalMat = api.createStandardMaterial({ color: '#f9a8d4', emissive: '#ec4899', emissiveIntensity: 0.35, side: 'double' });
  const disc = api.addMesh({ id: 'disc', geometry: discGeo, material: discMat, rotation: [0.4, 0, -0.1] });
  const petals = api.addInstancedMesh({ id: 'petals', geometry: petalGeo, material: petalMat, count: 120 });
  api.addLight({ id: 'amb', type: 'ambient', color: '#a5c8ff', intensity: 0.9 });
  api.addLight({ id: 'key', type: 'directional', color: '#ffffff', intensity: 2.0, position: [3, 4, 4] });
  api.setEnvironment({ background: '#060c18' });
  api.setCamera({ position: [0, 1.2, 4.8], lookAt: [0, 0, 0], fov: 38 });
  const mats = new Float32Array(120 * 16);
  const rand = api.createRandom(api.seed);
  const seeds = [];
  for (let i = 0; i < 120; i++) seeds.push({ x: (rand() - 0.5) * 6, y: rand() * 4, z: (rand() - 0.5) * 4, ph: rand() * 6.28 });
  return {
    update(frame) {
      const t = frame.time;
      api.setTransform(disc, { rotation: [0.4, t * 0.7, -0.1] });
      for (let i = 0; i < 120; i++) {
        const s = seeds[i];
        const o = i * 16;
        mats[o] = 1; mats[o + 5] = 1; mats[o + 10] = 1; mats[o + 15] = 1;
        mats[o + 12] = s.x + Math.sin(t + s.ph) * 0.3;
        mats[o + 13] = 2.0 - ((s.y + t * 0.5) % 4.0);
        mats[o + 14] = s.z;
      }
      api.setInstanceMatrices(petals, mats);
    },
  };
}
`;

const STATEFUL_DRIFT_CODE = `
function build(api) {
  const g = api.createBoxGeometry({ width: 1.4, height: 1.4, depth: 1.4 });
  const m = api.createStandardMaterial({ color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 0.6 });
  const box = api.addMesh({ id: 'box', geometry: g, material: m });
  api.addLight({ id: 'amb', type: 'ambient', color: '#ffffff', intensity: 1.2 });
  api.setEnvironment({ background: '#040812' });
  api.setCamera({ position: [0, 0, 5], lookAt: [0, 0, 0], fov: 40 });
  let driftAcc = 0;
  return {
    update() {
      driftAcc += 0.9;
      api.setTransform(box, { position: [driftAcc, 0, 0], rotation: [driftAcc, driftAcc, 0] });
    },
  };
}
`;

const DARK_OPENING_CODE = `
function build(api) {
  const g = api.createSphereGeometry({ radius: 0.05 });
  const m = api.createStandardMaterial({ color: '#050505' });
  api.addMesh({ id: 'dot', geometry: g, material: m, position: [0, 0, -40] });
  api.setEnvironment({ background: '#000000' });
  api.setCamera({ position: [0, 0, 5], lookAt: [0, 0, 0], fov: 40 });
  return {};
}
`;

let incomingPort: MessagePort | null = null;
let portResolver: ((port: MessagePort) => void) | null = null;

window.addEventListener('message', (event: MessageEvent) => {
  if (event.data?.tag !== '__three_audit_port__' || !event.ports?.[0]) return;
  incomingPort = event.ports[0];
  if (portResolver) {
    portResolver(incomingPort);
    portResolver = null;
  }
});

const connectAuditPort = (): Promise<MessagePort> => {
  if (incomingPort) return Promise.resolve(incomingPort);
  return new Promise<MessagePort>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('等待 3D 沙箱审计端口超时')), 8_000);
    portResolver = (port) => {
      clearTimeout(timer);
      resolve(port);
    };
  });
};

const createTestCoverCanvas = (): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 128, 128);
  grad.addColorStop(0, '#0ea5e9');
  grad.addColorStop(1, '#f472b6');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return c;
};

/**
 * 在严格 CSP（script-src 'self'）隐藏 Electron 渲染页内端到端验证 QuickJS-NG 3D 沙箱、试绘探针、版本化局部修改与离线导出兼容。
 */
export const runThreeSandboxAudit = async () => {
  const cspViolations: string[] = [];
  document.addEventListener('securitypolicyviolation', (e) => cspViolations.push(e.violatedDirective));
  const cspMeta = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '';

  registerThreeSandboxConnector(connectAuditPort);

  const bgCanvas = document.createElement('canvas');
  const fgCanvas = document.createElement('canvas');
  const engine = new MusicVisualEngine(bgCanvas, fgCanvas, true);
  const coverCanvas = createTestCoverCanvas();

  try {
    // 1. 水母级自定义顶点/片元 GLSL 试绘 + 回跳确定性
    const jellyProg = validateCustom3DProgram({
      formatVersion: CUSTOM_3D_PROGRAM_FORMAT_VERSION,
      runtimeVersion: CUSTOM_3D_RUNTIME_VERSION,
      code: JELLYFISH_PROGRAM_CODE,
      seed: 42,
      parameters: { strandLength: { type: 'number', value: 1.0, min: 0.4, max: 2.5 } },
      textureSlots: {},
      cameraControl: 'host',
    }).program!;
    const jellyScene: MusicVisualScene = {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      shaderId: 'custom-3d',
      custom3dProgram: jellyProg,
    };
    const jellyRes = await engine.compileCustom3DScene(jellyScene);
    if (!jellyRes.ok || !jellyRes.trialDiagnostics) {
      throw new Error('水母程序化场景试绘失败：' + (jellyRes.error ?? '未知错误'));
    }

    // 2. 版本化局部参数修改（拉长触须 1.0 -> 2.0）并复验试绘
    const patchedProg = applyCustom3DProgramPatch(jellyProg, {
      baseRevision: jellyProg.digest,
      parameters: { strandLength: 2.0 },
    });
    const patchedScene: MusicVisualScene = { ...jellyScene, custom3dProgram: patchedProg };
    const patchedRes = await engine.compileCustom3DScene(patchedScene);
    if (!patchedRes.ok) {
      throw new Error('局部参数修改后试绘失败：' + (patchedRes.error ?? '未知错误'));
    }

    // 3. 水晶唱片 + 受控封面纹理槽 + 120 实例花瓣
    const crystalProg = validateCustom3DProgram({
      formatVersion: 1,
      runtimeVersion: 'quickjs-three-v1',
      code: CRYSTAL_DISC_CODE,
      seed: 99,
      parameters: {},
      textureSlots: { cover: 'asset-cover-1' },
      cameraControl: 'host',
    }).program!;
    const crystalScene: MusicVisualScene = {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      shaderId: 'custom-3d',
      custom3dProgram: crystalProg,
    };
    const crystalRes = await engine.compileCustom3DScene(crystalScene, undefined, { cover: coverCanvas });
    if (!crystalRes.ok) {
      throw new Error('水晶唱片受控纹理场景试绘失败：' + (crystalRes.error ?? '未知错误'));
    }

    // 4. 安全与确定性拦截验证
    const loopRes = await engine.compileCustom3DScene({
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      shaderId: 'custom-3d',
      custom3dProgram: validateCustom3DProgram({
        formatVersion: 1,
        runtimeVersion: 'quickjs-three-v1',
        code: 'function build() { while (true) {} }',
        seed: 1,
        parameters: {},
        textureSlots: {},
        cameraControl: 'host',
      }).program!,
    });

    const badGlslRes = await engine.compileCustom3DScene({
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      shaderId: 'custom-3d',
      custom3dProgram: validateCustom3DProgram({
        formatVersion: 1,
        runtimeVersion: 'quickjs-three-v1',
        code: `function build(api){ const g = api.createPlaneGeometry({}); const m = api.createShaderMaterial({ vertexShader: 'void main(){ while(true){} gl_Position = vec4(0.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' }); api.addMesh({ geometry: g, material: m }); return {}; }`,
        seed: 1,
        parameters: {},
        textureSlots: {},
        cameraControl: 'host',
      }).program!,
    });

    const driftRes = await engine.compileCustom3DScene({
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      shaderId: 'custom-3d',
      custom3dProgram: validateCustom3DProgram({
        formatVersion: 1,
        runtimeVersion: 'quickjs-three-v1',
        code: STATEFUL_DRIFT_CODE,
        seed: 1,
        parameters: {},
        textureSlots: {},
        cameraControl: 'host',
      }).program!,
    });

    // 5. 刻意黑场开篇不误杀，输出客观亮度提示
    const darkRes = await engine.compileCustom3DScene({
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      shaderId: 'custom-3d',
      custom3dProgram: validateCustom3DProgram({
        formatVersion: 1,
        runtimeVersion: 'quickjs-three-v1',
        code: DARK_OPENING_CODE,
        seed: 1,
        parameters: {},
        textureSlots: {},
        cameraControl: 'host',
      }).program!,
    });

    // 6. 离线双层合成器三条导出出口（GPU Composite / YUV420p / RGBA）兼容验证 + 旧版 JSON 3D 共存验证
    const compositor = new OffscreenMusicCompositor();
    const dims = { width: 320, height: 180, logicalWidth: 320, logicalHeight: 180, pixelRatio: 1 };
    const overlay: ForegroundOverlayContext = {
      trackTitle: 'Audit',
      artist: '',
      channelWatermark: '',
      enable8D: false,
      lyrics: [],
    };
    const audio = createSilentAudioFrame(10);
    await compositor.prepareScene(crystalScene, null, { cover: coverCanvas });
    await compositor.prepareFrame(1.2, audio, crystalScene, dims, null);
    const yuv = compositor.renderYuvFrame(1.2, audio, crystalScene, overlay, dims, null);
    const compCanvas = compositor.renderCompositeFrame(1.2, audio, crystalScene, overlay, dims, null);
    const compositeWidth = compCanvas.width;
    const compositeHeight = compCanvas.height;
    const rgba = compositor.renderRgbaFrame(1.2, audio, crystalScene, overlay, dims, null);
    const rgbaView = new Uint8Array(rgba);
    let rgbaBrightPixels = 0;
    for (let i = 0; i < rgbaView.length; i += 4) {
      if (rgbaView[i]! + rgbaView[i + 1]! + rgbaView[i + 2]! > 60) rgbaBrightPixels++;
    }

    // 切回旧版声明式 JSON 3D 验证无缝兼容
    const legacyScene: MusicVisualScene = {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      shaderId: 'custom-3d',
      custom3dScene: {
        camera: { position: [0, 1.5, 5], lookAt: [0, 0, 0], fov: 40 },
        lights: [{ type: 'directional', color: '#ffffff', intensity: 2, position: [3, 4, 3] }],
        nodes: [{ id: 'legacy-box', kind: 'box', geometry: { size: [1.2, 1.2, 1.2] }, material: { color: '#38bdf8' } }],
      },
    };
    await compositor.prepareScene(legacyScene, null);
    await compositor.prepareFrame(0.5, audio, legacyScene, dims, null);
    const legacyYuv = compositor.renderYuvFrame(0.5, audio, legacyScene, overlay, dims, null);
    compositor.dispose();

    return {
      cspMeta,
      cspViolations,
      jellyDiag: jellyRes.trialDiagnostics,
      patchedDiag: patchedRes.trialDiagnostics,
      crystalDiag: crystalRes.trialDiagnostics,
      attacks: {
        infiniteLoopBlocked: !loopRes.ok && /interrupt/i.test(loopRes.error ?? ''),
        maliciousGlslBlocked: !badGlslRes.ok && /while|拦截/i.test(badGlslRes.error ?? ''),
        statefulDriftBlocked: !driftRes.ok && /漂移/i.test(driftRes.error ?? ''),
        darkOpeningAllowedWithNotice: darkRes.ok && (darkRes.trialDiagnostics?.notices.length ?? 0) > 0,
      },
      exportCheck: {
        yuvBytes: yuv.byteLength,
        rgbaBytes: rgba.byteLength,
        rgbaBrightPixels,
        compositeWidth,
        compositeHeight,
        legacyYuvBytes: legacyYuv.byteLength,
      },
    };
  } finally {
    engine.dispose();
  }
};
