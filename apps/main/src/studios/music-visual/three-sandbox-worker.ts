import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import RELEASE_SYNC from '@jitl/quickjs-ng-wasmfile-release-sync';
import { CUSTOM_3D_PROGRAM_LIMITS } from '@prismreel/shared';
import type {
  ThreeSandboxBinaryChunk,
  ThreeSandboxFrameCommands,
  ThreeSandboxRequest,
  ThreeSandboxResponse,
  ThreeSandboxSceneIR,
} from '@prismreel/shared';

import type { ThreeSandboxActiveSession, ThreeSandboxSessionManager } from '@/types';

const MAX_CONCURRENT_SESSIONS = 6;
const MAX_FRAME_BINARY_BYTES = 12 * 1024 * 1024;

/**
 * 在 QuickJS-NG 内部注入的开放式程序化 3D 建模 SDK（无宿主对象、无网络、无文件系统、确定性 PRNG）。
 */
const GUEST_SDK_SOURCE = `
(function() {
  let nextHandleId = 1;
  const uid = (prefix) => prefix + '_' + (nextHandleId++);
  const createRandom = (seedInput) => {
    let state = ((Number(seedInput) || 1) >>> 0) || 1;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  let activeRandom = createRandom(1);
  Math.random = () => activeRandom();

  const sceneIR = {
    geometries: [],
    textures: [],
    materials: [],
    nodes: [],
    lights: [],
    environment: {},
    camera: { position: [0, 1.5, 5.5], lookAt: [0, 0, 0], fov: 40 },
  };

  const frameCommands = {
    transforms: {},
    uniforms: {},
    materials: {},
    lights: {},
    instances: {},
    instanceColors: {},
    geometryAttributes: [],
    camera: null,
  };

  globalThis.__prismSceneIR = sceneIR;
  globalThis.__prismFrameCommands = frameCommands;
  globalThis.__prismSetSeed = (seed) => {
    activeRandom = createRandom(seed);
  };
  globalThis.__prismResetFrame = (seed) => {
    activeRandom = createRandom(seed);
    frameCommands.transforms = {};
    frameCommands.uniforms = {};
    frameCommands.materials = {};
    frameCommands.lights = {};
    frameCommands.instances = {};
    frameCommands.instanceColors = {};
    frameCommands.geometryAttributes = [];
    frameCommands.camera = null;
  };

  const toTypedType = (arr) => {
    if (arr instanceof Float32Array) return 'f32';
    if (arr instanceof Uint32Array) return 'u32';
    if (arr instanceof Uint16Array) return 'u16';
    if (arr instanceof Uint8Array || arr instanceof Uint8ClampedArray) return 'u8';
    return null;
  };

  globalThis.__prismCreateApi = (initContext) => {
    const allowedSlots = new Set(Array.isArray(initContext.allowedTextureSlots) ? initContext.allowedTextureSlots : []);
    return {
      seed: initContext.seed,
      params: Object.freeze(Object.assign({}, initContext.params || {})),
      palette: Object.freeze(Object.assign({}, initContext.palette || {})),
      textureSlots: Object.freeze(Array.from(allowedSlots)),
      createRandom,
      createBufferGeometry(spec) {
        if (!spec || typeof spec !== 'object') throw new Error('createBufferGeometry 需要属性对象。');
        const id = uid('geo');
        const ir = { id, kind: 'buffer', attributes: {} };
        const pushAttr = (name, arr, explicitItemSize) => {
          const type = toTypedType(arr);
          if (!type || !arr.buffer) {
            throw new Error('BufferGeometry 属性「' + name + '」必须为 TypedArray（如 Float32Array）。');
          }
          const binId = __hostRegisterBuildBinary(arr.buffer, arr.byteOffset, arr.byteLength, type);
          if (name === 'index') {
            if (type !== 'u16' && type !== 'u32') throw new Error('index 必须为 Uint16Array 或 Uint32Array。');
            ir.index = { binId, type, count: arr.length };
          } else {
            const itemSize =
              typeof explicitItemSize === 'number' && explicitItemSize >= 1 && explicitItemSize <= 4
                ? explicitItemSize
                : name === 'uv' || name === 'uv2'
                  ? 2
                  : 3;
            ir.attributes[name] = { binId, type, itemSize, count: arr.length };
          }
        };
        for (const key of Object.keys(spec)) {
          if (key === 'attributes' && spec.attributes && typeof spec.attributes === 'object') {
            for (const attrKey of Object.keys(spec.attributes)) {
              const entry = spec.attributes[attrKey];
              if (entry && entry.array) pushAttr(attrKey, entry.array, entry.itemSize);
              else pushAttr(attrKey, entry);
            }
            continue;
          }
          const val = spec[key];
          if (val && val.array) pushAttr(key, val.array, val.itemSize);
          else pushAttr(key, val);
        }
        if (!ir.attributes.position) throw new Error('createBufferGeometry 必须提供 position 属性。');
        sceneIR.geometries.push(ir);
        return id;
      },
      createBoxGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'box', opts }); return id; },
      createSphereGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'sphere', opts }); return id; },
      createCylinderGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'cylinder', opts }); return id; },
      createConeGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'cone', opts }); return id; },
      createTorusGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'torus', opts }); return id; },
      createPlaneGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'plane', opts }); return id; },
      createRingGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'ring', opts }); return id; },
      createIcosahedronGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'icosahedron', opts }); return id; },
      createOctahedronGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'octahedron', opts }); return id; },
      createLatheGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'lathe', opts }); return id; },
      createTubeGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'tube', opts }); return id; },
      createExtrudeGeometry(opts = {}) { const id = uid('geo'); sceneIR.geometries.push({ id, kind: 'extrude', opts }); return id; },

      createDataTexture(opts) {
        if (!opts || typeof opts !== 'object') throw new Error('createDataTexture 需要配置对象。');
        const width = Math.floor(Number(opts.width));
        const height = Math.floor(Number(opts.height));
        const format = opts.format === 'red' ? 'red' : 'rgba';
        const data = opts.data;
        if (!(data instanceof Uint8Array) && !(data instanceof Uint8ClampedArray)) {
          throw new Error('createDataTexture.data 必须为 Uint8Array。');
        }
        const channels = format === 'red' ? 1 : 4;
        if (width < 1 || height < 1 || data.length !== width * height * channels) {
          throw new Error('createDataTexture 尺寸与字节长度不匹配。');
        }
        const binId = __hostRegisterBuildBinary(data.buffer, data.byteOffset, data.byteLength, 'u8');
        const id = uid('tex');
        sceneIR.textures.push({
          id,
          kind: 'data',
          width,
          height,
          format,
          binId,
          wrap: opts.wrap || 'repeat',
          filter: opts.filter || 'linear',
        });
        return id;
      },
      useTextureSlot(slotName) {
        const slot = String(slotName || '');
        if (!allowedSlots.has(slot)) {
          throw new Error('纹理槽位「' + slot + '」未授权绑定（当前可用：' + (Array.from(allowedSlots).join('、') || '无') + '）。');
        }
        const id = uid('tex');
        sceneIR.textures.push({ id, kind: 'slot', slot });
        return id;
      },

      createShaderMaterial(opts = {}) { const id = uid('mat'); sceneIR.materials.push({ id, kind: 'shader', opts }); return id; },
      createStandardMaterial(opts = {}) { const id = uid('mat'); sceneIR.materials.push({ id, kind: 'standard', opts }); return id; },
      createPhysicalMaterial(opts = {}) { const id = uid('mat'); sceneIR.materials.push({ id, kind: 'physical', opts }); return id; },
      createPointsMaterial(opts = {}) { const id = uid('mat'); sceneIR.materials.push({ id, kind: 'points', opts }); return id; },
      createLineMaterial(opts = {}) { const id = uid('mat'); sceneIR.materials.push({ id, kind: 'line', opts }); return id; },

      addGroup(opts = {}) { const id = opts.id ? String(opts.id) : uid('grp'); sceneIR.nodes.push(Object.assign({}, opts, { id, kind: 'group' })); return id; },
      addMesh(opts = {}) { const id = opts.id ? String(opts.id) : uid('mesh'); sceneIR.nodes.push(Object.assign({}, opts, { id, kind: 'mesh' })); return id; },
      addInstancedMesh(opts = {}) { const id = opts.id ? String(opts.id) : uid('inst'); sceneIR.nodes.push(Object.assign({}, opts, { id, kind: 'instanced' })); return id; },
      addPoints(opts = {}) { const id = opts.id ? String(opts.id) : uid('pts'); sceneIR.nodes.push(Object.assign({}, opts, { id, kind: 'points' })); return id; },
      addLineSegments(opts = {}) { const id = opts.id ? String(opts.id) : uid('line'); sceneIR.nodes.push(Object.assign({}, opts, { id, kind: 'line' })); return id; },
      addLight(opts = {}) { const id = opts.id ? String(opts.id) : uid('lgt'); sceneIR.lights.push(Object.assign({}, opts, { id })); return id; },
      setEnvironment(env = {}) { sceneIR.environment = Object.assign({}, sceneIR.environment, env); },
      setCamera(cam = {}) { sceneIR.camera = Object.assign({}, sceneIR.camera, cam); },

      setTransform(nodeId, patch) {
        frameCommands.transforms[String(nodeId)] = Object.assign(frameCommands.transforms[String(nodeId)] || {}, patch);
      },
      setVisible(nodeId, visible) {
        const key = String(nodeId);
        frameCommands.transforms[key] = Object.assign(frameCommands.transforms[key] || {}, { visible: Boolean(visible) });
      },
      setUniforms(matId, patch) {
        const key = String(matId);
        frameCommands.uniforms[key] = Object.assign(frameCommands.uniforms[key] || {}, patch);
      },
      setMaterial(matId, patch) {
        const key = String(matId);
        frameCommands.materials[key] = Object.assign(frameCommands.materials[key] || {}, patch);
      },
      setLight(lightId, patch) {
        const key = String(lightId);
        frameCommands.lights[key] = Object.assign(frameCommands.lights[key] || {}, patch);
      },
      setInstanceMatrices(nodeId, f32) {
        if (!(f32 instanceof Float32Array) || f32.length % 16 !== 0) {
          throw new Error('setInstanceMatrices 需要长度为 16 倍数的 Float32Array。');
        }
        const binId = __hostRegisterFrameBinary(f32.buffer, f32.byteOffset, f32.byteLength, 'f32');
        frameCommands.instances[String(nodeId)] = { binId, count: f32.length / 16 };
      },
      setInstanceColors(nodeId, f32) {
        if (!(f32 instanceof Float32Array) || f32.length % 3 !== 0) {
          throw new Error('setInstanceColors 需要长度为 3 倍数的 RGB Float32Array。');
        }
        const binId = __hostRegisterFrameBinary(f32.buffer, f32.byteOffset, f32.byteLength, 'f32');
        frameCommands.instanceColors[String(nodeId)] = { binId, count: f32.length / 3 };
      },
      updateGeometryAttribute(geometryId, attributeName, f32) {
        if (!(f32 instanceof Float32Array)) {
          throw new Error('updateGeometryAttribute 需要 Float32Array。');
        }
        const binId = __hostRegisterFrameBinary(f32.buffer, f32.byteOffset, f32.byteLength, 'f32');
        frameCommands.geometryAttributes.push({ geometryId: String(geometryId), attribute: String(attributeName), binId });
      },
      updateCamera(cam) {
        frameCommands.camera = Object.assign({}, frameCommands.camera || {}, cam);
      },
    };
  };
})();
`;

const formatGuestError = (raw: unknown): string => {
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name : 'Error';
    const message = typeof obj.message === 'string' ? obj.message : JSON.stringify(raw);
    const stack = typeof obj.stack === 'string' ? obj.stack.split('\n').slice(0, 3).join(' | ') : '';
    return stack ? `${name}: ${message} (${stack})` : `${name}: ${message}`;
  }
  return String(raw);
};

/**
 * 创建隔离的 QuickJS-NG WASM 3D 沙箱会话管理器（多会话槽位并发、硬堆内存上限、字节码中断超时）。
 */
export const createThreeSandboxSessionManager = (): ThreeSandboxSessionManager => {
  let wasmModulePromise: Promise<{ mod: QuickJSWASMModule; initMs: number }> | null = null;
  const sessions = new Map<string, ThreeSandboxActiveSession>();

  const loadModule = (): Promise<{ mod: QuickJSWASMModule; initMs: number }> => {
    if (!wasmModulePromise) {
      const t0 = performance.now();
      wasmModulePromise = newQuickJSWASMModuleFromVariant(RELEASE_SYNC).then((mod) => ({
        mod,
        initMs: Number((performance.now() - t0).toFixed(2)),
      }));
    }
    return wasmModulePromise;
  };

  const disposeSession = (sessionId: string): void => {
    const existing = sessions.get(sessionId);
    if (!existing) return;
    sessions.delete(sessionId);
    try {
      existing.updateFn?.dispose();
    } catch {
      // 忽略清理异常
    }
    try {
      existing.context.dispose();
    } catch {
      // 忽略清理异常
    }
    try {
      existing.runtime.dispose();
    } catch {
      // 忽略清理异常
    }
  };

  const evictIfNeeded = (keepSessionId: string): void => {
    while (sessions.size >= MAX_CONCURRENT_SESSIONS) {
      let oldestId: string | null = null;
      let oldestTime = Number.POSITIVE_INFINITY;
      for (const [id, session] of sessions.entries()) {
        if (id === keepSessionId) continue;
        if (session.lastUsedAt < oldestTime) {
          oldestTime = session.lastUsedAt;
          oldestId = id;
        }
      }
      if (!oldestId) break;
      disposeSession(oldestId);
    }
  };

  const handleRequest = async (request: ThreeSandboxRequest): Promise<ThreeSandboxResponse> => {
    const { mod, initMs } = await loadModule();

    if (request.type === 'ping') {
      return { id: request.id, ok: true, wasmInitMs: initMs };
    }

    if (request.type === 'dispose') {
      disposeSession(request.sessionId);
      return { id: request.id, ok: true };
    }

    if (request.type === 'build') {
      const t0 = performance.now();
      if (typeof request.code !== 'string' || request.code.length > CUSTOM_3D_PROGRAM_LIMITS.maxCodeLength) {
        return {
          id: request.id,
          ok: false,
          error: `脚本源码长度超出上限（${CUSTOM_3D_PROGRAM_LIMITS.maxCodeLength} 字符）。`,
        };
      }
      disposeSession(request.sessionId);
      evictIfNeeded(request.sessionId);

      const runtime = mod.newRuntime();
      runtime.setMemoryLimit(CUSTOM_3D_PROGRAM_LIMITS.memoryLimitBytes);
      runtime.setMaxStackSize(CUSTOM_3D_PROGRAM_LIMITS.stackLimitBytes);
      let deadlineMs = performance.now() + CUSTOM_3D_PROGRAM_LIMITS.buildTimeoutMs;
      runtime.setInterruptHandler(() => performance.now() > deadlineMs);

      const ctx = runtime.newContext();
      const buildBinaries: ThreeSandboxBinaryChunk[] = [];
      let buildBinaryBytes = 0;

      let frameBinaries: ThreeSandboxBinaryChunk[] = [];
      let frameBinaryBytes = 0;

      const parseType = (raw: string): ThreeSandboxBinaryChunk['type'] => {
        if (raw === 'u32' || raw === 'u16' || raw === 'u8') return raw;
        return 'f32';
      };

      const regBuildFn = ctx.newFunction(
        '__hostRegisterBuildBinary',
        (abHandle, offsetHandle, byteLengthHandle, typeHandle) => {
          const offset = ctx.getNumber(offsetHandle);
          const byteLength = ctx.getNumber(byteLengthHandle);
          const type = parseType(ctx.getString(typeHandle));
          if (
            !Number.isInteger(offset) ||
            offset < 0 ||
            !Number.isInteger(byteLength) ||
            byteLength < 0 ||
            byteLength > CUSTOM_3D_PROGRAM_LIMITS.maxSingleBufferBytes
          ) {
            throw new Error(`单个二进制缓冲超过上限（${CUSTOM_3D_PROGRAM_LIMITS.maxSingleBufferBytes} 字节）。`);
          }
          if (buildBinaryBytes + byteLength > CUSTOM_3D_PROGRAM_LIMITS.maxTotalBinaryBytes) {
            throw new Error(`场景二进制缓冲总量超过上限（${CUSTOM_3D_PROGRAM_LIMITS.maxTotalBinaryBytes} 字节）。`);
          }
          const lifetime = ctx.getArrayBuffer(abHandle);
          try {
            if (offset + byteLength > lifetime.value.byteLength) {
              throw new Error('TypedArray 视图越界。');
            }
            const bytes = lifetime.value.slice(offset, offset + byteLength);
            const binId = buildBinaries.length;
            buildBinaries.push({ id: binId, type, bytes });
            buildBinaryBytes += byteLength;
            return ctx.newNumber(binId);
          } finally {
            lifetime.dispose();
          }
        }
      );
      ctx.setProp(ctx.global, '__hostRegisterBuildBinary', regBuildFn);
      regBuildFn.dispose();

      const regFrameFn = ctx.newFunction(
        '__hostRegisterFrameBinary',
        (abHandle, offsetHandle, byteLengthHandle, typeHandle) => {
          const offset = ctx.getNumber(offsetHandle);
          const byteLength = ctx.getNumber(byteLengthHandle);
          const type = parseType(ctx.getString(typeHandle));
          if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(byteLength) || byteLength < 0) {
            throw new Error('动态帧缓冲范围无效。');
          }
          if (frameBinaryBytes + byteLength > MAX_FRAME_BINARY_BYTES) {
            throw new Error(`单帧动态缓冲总量超过上限（${MAX_FRAME_BINARY_BYTES} 字节）。`);
          }
          const lifetime = ctx.getArrayBuffer(abHandle);
          try {
            if (offset + byteLength > lifetime.value.byteLength) {
              throw new Error('动态帧 TypedArray 视图越界。');
            }
            const bytes = lifetime.value.slice(offset, offset + byteLength);
            const binId = frameBinaries.length;
            frameBinaries.push({ id: binId, type, bytes });
            frameBinaryBytes += byteLength;
            return ctx.newNumber(binId);
          } finally {
            lifetime.dispose();
          }
        }
      );
      ctx.setProp(ctx.global, '__hostRegisterFrameBinary', regFrameFn);
      regFrameFn.dispose();

      try {
        const sdkRes = ctx.evalCode(GUEST_SDK_SOURCE, 'prismreel-sdk.js');
        if (sdkRes.error) {
          const err = formatGuestError(ctx.dump(sdkRes.error));
          sdkRes.error.dispose();
          throw new Error(err);
        }
        sdkRes.value.dispose();

        const initPayload = JSON.stringify({
          seed: request.seed,
          params: request.params,
          allowedTextureSlots: request.allowedTextureSlots,
          palette: request.palette,
        });
        const wrapped = [
          `"use strict";`,
          `__prismSetSeed(${JSON.stringify(request.seed)});`,
          request.code,
          `;(function(){`,
          `  if (typeof build !== 'function') throw new Error('脚本必须定义顶层 function build(api) 入口函数。');`,
          `  const api = __prismCreateApi(${initPayload});`,
          `  const hooks = build(api);`,
          `  globalThis.__prismHooks = hooks && typeof hooks === 'object' ? hooks : {};`,
          `})();`,
        ].join('\n');

        const evalRes = ctx.evalCode(wrapped, 'custom-3d-scene.js');
        if (evalRes.error) {
          const err = formatGuestError(ctx.dump(evalRes.error));
          evalRes.error.dispose();
          ctx.dispose();
          runtime.dispose();
          return {
            id: request.id,
            ok: false,
            ms: Number((performance.now() - t0).toFixed(2)),
            error: `build 阶段执行失败：${err}`,
          };
        }
        evalRes.value.dispose();

        const irHandle = ctx.getProp(ctx.global, '__prismSceneIR');
        const sceneIR = ctx.dump(irHandle) as ThreeSandboxSceneIR;
        irHandle.dispose();

        const hooksHandle = ctx.getProp(ctx.global, '__prismHooks');
        const updateHandle = ctx.getProp(hooksHandle, 'update');
        hooksHandle.dispose();
        const hasUpdate = ctx.typeof(updateHandle) === 'function';
        if (!hasUpdate) updateHandle.dispose();

        sessions.set(request.sessionId, {
          sessionId: request.sessionId,
          runtime,
          context: ctx,
          updateFn: hasUpdate ? updateHandle : null,
          resetFrameBinaries: () => {
            frameBinaries = [];
            frameBinaryBytes = 0;
          },
          getFrameBinaries: () => frameBinaries,
          setDeadline: (ms) => {
            deadlineMs = ms;
          },
          lastUsedAt: Date.now(),
        });

        return {
          id: request.id,
          ok: true,
          ms: Number((performance.now() - t0).toFixed(2)),
          sceneIR,
          hasUpdate,
          binaries: buildBinaries,
        };
      } catch (err) {
        try {
          ctx.dispose();
        } catch {
          // 忽略
        }
        try {
          runtime.dispose();
        } catch {
          // 忽略
        }
        return {
          id: request.id,
          ok: false,
          ms: Number((performance.now() - t0).toFixed(2)),
          error: `build 阶段异常：${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    // request.type === 'update'
    const session = sessions.get(request.sessionId);
    if (!session) {
      return { id: request.id, ok: false, error: `3D 沙箱会话不存在或已释放（${request.sessionId}）。` };
    }
    session.lastUsedAt = Date.now();
    if (!session.updateFn) {
      return {
        id: request.id,
        ok: true,
        ms: 0,
        commands: {
          transforms: {},
          uniforms: {},
          materials: {},
          lights: {},
          instances: {},
          instanceColors: {},
          geometryAttributes: [],
          camera: null,
        },
        binaries: [],
      };
    }

    const t0 = performance.now();
    session.resetFrameBinaries();
    session.setDeadline(performance.now() + CUSTOM_3D_PROGRAM_LIMITS.frameTimeoutMs);
    const ctx = session.context;

    try {
      const resetFn = ctx.getProp(ctx.global, '__prismResetFrame');
      const frameSeed =
        ((request.frame.seed >>> 0) ^ Math.imul(Math.round(request.frame.time * 1000) >>> 0, 2654435761)) >>> 0;
      const seedArg = ctx.newNumber(frameSeed || 1);
      const resetRes = ctx.callFunction(resetFn, ctx.undefined, seedArg);
      seedArg.dispose();
      resetFn.dispose();
      if (resetRes.error) {
        const err = formatGuestError(ctx.dump(resetRes.error));
        resetRes.error.dispose();
        throw new Error(err);
      }
      resetRes.value.dispose();

      const frameJsonHandle = ctx.evalCode(`(${JSON.stringify(request.frame)})`);
      if (frameJsonHandle.error) {
        const err = formatGuestError(ctx.dump(frameJsonHandle.error));
        frameJsonHandle.error.dispose();
        throw new Error(err);
      }
      const callRes = ctx.callFunction(session.updateFn, ctx.undefined, frameJsonHandle.value);
      frameJsonHandle.value.dispose();
      if (callRes.error) {
        const err = formatGuestError(ctx.dump(callRes.error));
        callRes.error.dispose();
        return {
          id: request.id,
          ok: false,
          ms: Number((performance.now() - t0).toFixed(2)),
          error: `update 阶段执行失败：${err}`,
        };
      }
      callRes.value.dispose();

      const cmdHandle = ctx.getProp(ctx.global, '__prismFrameCommands');
      const commands = ctx.dump(cmdHandle) as ThreeSandboxFrameCommands;
      cmdHandle.dispose();
      return {
        id: request.id,
        ok: true,
        ms: Number((performance.now() - t0).toFixed(2)),
        commands,
        binaries: session.getFrameBinaries(),
      };
    } catch (err) {
      return {
        id: request.id,
        ok: false,
        ms: Number((performance.now() - t0).toFixed(2)),
        error: `update 阶段异常：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  };

  return {
    handleRequest,
    disposeAll: () => {
      for (const id of [...sessions.keys()]) {
        disposeSession(id);
      }
    },
  };
};

// 当作为 Electron UtilityProcess 独立进程运行时，挂载 MessagePort 监听
if (process.parentPort) {
  const manager = createThreeSandboxSessionManager();
  const activePorts = new Set<Electron.MessagePortMain>();

  process.parentPort.on('message', (event) => {
    const data = event.data as { type?: string } | undefined;
    if (data?.type !== 'init-port' || !event.ports?.[0]) return;
    const port = event.ports[0];
    activePorts.add(port);
    port.on('message', (msgEvent) => {
      const request = msgEvent.data as ThreeSandboxRequest | undefined;
      if (!request || typeof request.id !== 'number' || typeof request.type !== 'string') return;
      void manager.handleRequest(request).then((response) => {
        try {
          port.postMessage(response);
        } catch {
          // 忽略端口已关闭时的尾包异常
        }
      });
    });
    port.on('close', () => {
      activePorts.delete(port);
    });
    port.start();
  });

  process.on('exit', () => {
    manager.disposeAll();
  });
}
