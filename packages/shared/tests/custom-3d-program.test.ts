import { describe, expect, it } from '@rstest/core';

import {
  CUSTOM_3D_PROGRAM_FORMAT_VERSION,
  CUSTOM_3D_RUNTIME_VERSION,
  applyCustom3DProgramPatch,
  computeCustom3DProgramDigest,
  validateCustom3DGlsl,
  validateCustom3DProgram,
} from '../src';

const sampleCode = `function build(api) {
  const g = api.createSphereGeometry({ radius: 1 });
  const m = api.createStandardMaterial({ color: '#38bdf8' });
  api.addMesh({ id: 'orb', geometry: g, material: m });
  return { update(frame) { api.setTransform('orb', { rotation: [0, frame.time, 0] }); } };
}`;

describe('custom-3d-program 共享契约、版本化局部修改与 3D GLSL 校验', () => {
  it('规范化合法程序并生成确定性摘要，拦截未知版本、超长源码和路径型纹理资产 ID', () => {
    const valid = validateCustom3DProgram({
      formatVersion: CUSTOM_3D_PROGRAM_FORMAT_VERSION,
      runtimeVersion: CUSTOM_3D_RUNTIME_VERSION,
      code: sampleCode,
      seed: 42,
      parameters: {
        strandLength: { label: '触须长度', type: 'number', value: 1.0, min: 0.4, max: 2.5, unit: 'x' },
        tint: { type: 'color', value: '#38BDF8' },
      },
      textureSlots: { cover: 'asset-cover-1' },
      cameraControl: 'host',
    });
    expect(valid.diagnostics).toEqual([]);
    expect(valid.program).not.toBeNull();
    expect(valid.program!.parameters.tint!.value).toBe('#38bdf8');
    expect(valid.program!.digest).toMatch(/^rev-[0-9a-f]{16}$/);
    expect(computeCustom3DProgramDigest(valid.program!)).toBe(valid.program!.digest);

    // 拦截未知版本（禁止静默清空或降级）
    const badVer = validateCustom3DProgram({ ...valid.program!, formatVersion: 2 });
    expect(badVer.program).toBeNull();
    expect(badVer.diagnostics[0]).toContain('formatVersion');

    const badRt = validateCustom3DProgram({ ...valid.program!, runtimeVersion: 'unknown-v9' });
    expect(badRt.program).toBeNull();
    expect(badRt.diagnostics[0]).toContain('runtimeVersion');

    // 拦截越权路径作为纹理槽 ID
    const badTex = validateCustom3DProgram({ ...valid.program!, textureSlots: { cover: '../secret.png' } });
    expect(badTex.program).toBeNull();
    expect(badTex.diagnostics[0]).toContain('textureSlots.cover');
  });

  it('支持基于版本摘要的稳定参数热改与唯一源码片段替换，并拒绝陈旧版本或歧义匹配', () => {
    const base = validateCustom3DProgram({
      formatVersion: 1,
      runtimeVersion: 'quickjs-three-v1',
      code: sampleCode,
      seed: 7,
      parameters: {
        strandLength: { type: 'number', value: 1.0, min: 0.5, max: 3.0 },
      },
      textureSlots: { cover: 'img-1' },
    }).program!;

    // 稳定参数局部修改，保留源码与纹理槽不变
    const p1 = applyCustom3DProgramPatch(base, {
      baseRevision: base.digest,
      parameters: { strandLength: 1.45 },
    });
    expect(p1.parameters.strandLength!.value).toBe(1.45);
    expect(p1.code).toBe(base.code);
    expect(p1.textureSlots).toEqual({ cover: 'img-1' });
    expect(p1.digest).not.toBe(base.digest);

    // 陈旧版本拒绝写入
    expect(() =>
      applyCustom3DProgramPatch(p1, {
        baseRevision: base.digest,
        parameters: { strandLength: 1.8 },
      })
    ).toThrow(/版本已变化/);

    // 精确唯一源码片段替换
    const p2 = applyCustom3DProgramPatch(p1, {
      baseRevision: p1.digest,
      codeEdits: [{ oldText: "color: '#38bdf8'", newText: "color: '#a855f7'" }],
    });
    expect(p2.code).toContain("color: '#a855f7'");
    expect(p2.parameters.strandLength!.value).toBe(1.45);

    // 未声明参数与多处匹配片段拒绝
    expect(() =>
      applyCustom3DProgramPatch(p2, {
        baseRevision: p2.digest,
        parameters: { nonexistent: 2 },
      })
    ).toThrow(/不存在/);
    expect(() =>
      applyCustom3DProgramPatch(p2, {
        baseRevision: p2.digest,
        codeEdits: [{ oldText: 'api.', newText: 'api.' }],
      })
    ).toThrow(/多处匹配/);
  });

  it('3D GLSL 静态校验允许合法顶点/片元着色器与受控 sampler2D，拦截 while、宏扩展和超限循环', () => {
    const goodVert = `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        for (int i = 0; i < 4; i++) { p.y += sin(uTime + float(i)) * 0.01; }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `;
    const goodFrag = `
      uniform sampler2D uMap;
      varying vec2 vUv;
      void main() {
        gl_FragColor = texture2D(uMap, vUv);
      }
    `;
    expect(validateCustom3DGlsl(goodVert, 'vertex')).toBeUndefined();
    expect(validateCustom3DGlsl(goodFrag, 'fragment')).toBeUndefined();

    expect(validateCustom3DGlsl('void main() { while(true){} gl_Position = vec4(0.0); }', 'vertex')).toContain('while');
    expect(
      validateCustom3DGlsl(
        '#extension GL_OES_standard_derivatives : enable\nvoid main(){ gl_FragColor = vec4(1.0); }',
        'fragment'
      )
    ).toContain('宏');
    expect(
      validateCustom3DGlsl(
        'void main() { float s = 0.0; for (int i = 0; i < 64; i++) { for (int j = 0; j < 64; j++) { s += 1.0; } } gl_FragColor = vec4(s); }',
        'fragment'
      )
    ).toContain('迭代次数');
  });
});
