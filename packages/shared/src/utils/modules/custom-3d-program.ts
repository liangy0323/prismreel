import {
  CUSTOM_3D_PROGRAM_FORMAT_VERSION,
  CUSTOM_3D_PROGRAM_LIMITS,
  CUSTOM_3D_RUNTIME_VERSION,
} from '../../constants/modules/custom-3d-program';
import type {
  Custom3DCameraControlMode,
  Custom3DParameterDef,
  Custom3DProgramPatchInput,
  Custom3DProgramSpec,
  Custom3DProgramValidation,
} from '../../types/modules/scene';

const SAFE_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/;
const SAFE_ASSET_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/;
const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

/**
 * 纯 JS 确定性 64-bit 双 FNV-1a 摘要（零 Node `crypto` 依赖，在主进程、渲染端与测试中输出一致的 16 位十六进制摘要）。
 */
const hashDeterministicString = (input: string): string => {
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x9e3779b9 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch & 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ((ch >>> 8) ^ (i & 0xff)) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `rev-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
};

const canonicalizeObject = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalizeObject);
  if (isPlainObject(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const child = value[key];
      if (child !== undefined) sorted[key] = canonicalizeObject(child);
    }
    return sorted;
  }
  return value;
};

/**
 * 基于程序化 3D 作品的规范化字段计算唯一确定性摘要，用于缓存、版本匹配与并发冲突检测。
 */
export const computeCustom3DProgramDigest = (input: Omit<Custom3DProgramSpec, 'digest'>): string => {
  const canonical = canonicalizeObject({
    formatVersion: input.formatVersion,
    runtimeVersion: input.runtimeVersion,
    code: input.code,
    seed: input.seed,
    parameters: input.parameters,
    textureSlots: input.textureSlots,
    cameraControl: input.cameraControl,
  });
  return hashDeterministicString(JSON.stringify(canonical));
};

const validateParameterDef = (key: string, raw: unknown, diagnostics: string[]): Custom3DParameterDef | null => {
  if (!SAFE_KEY_PATTERN.test(key)) {
    diagnostics.push(`parameters.${key}：参数 ID 必须以字母开头且仅含字母、数字、下划线或连字符（最长 48 字符）。`);
    return null;
  }
  if (!isPlainObject(raw)) {
    diagnostics.push(`parameters.${key}：参数定义必须为对象。`);
    return null;
  }
  const type = raw.type;
  if (type !== 'number' && type !== 'color' && type !== 'boolean') {
    diagnostics.push(`parameters.${key}.type：仅支持 number / color / boolean。`);
    return null;
  }
  const label =
    typeof raw.label === 'string' && raw.label.trim().length > 0 && raw.label.length <= 64
      ? raw.label.trim()
      : undefined;
  const unit =
    typeof raw.unit === 'string' && raw.unit.trim().length > 0 && raw.unit.length <= 16 ? raw.unit.trim() : undefined;

  if (type === 'number') {
    if (typeof raw.value !== 'number' || !Number.isFinite(raw.value)) {
      diagnostics.push(`parameters.${key}.value：数值型参数必须为有限数字。`);
      return null;
    }
    const min = typeof raw.min === 'number' && Number.isFinite(raw.min) ? raw.min : undefined;
    const max = typeof raw.max === 'number' && Number.isFinite(raw.max) ? raw.max : undefined;
    const step = typeof raw.step === 'number' && Number.isFinite(raw.step) && raw.step > 0 ? raw.step : undefined;
    if (min !== undefined && max !== undefined && min > max) {
      diagnostics.push(`parameters.${key}：min（${min}）不能大于 max（${max}）。`);
      return null;
    }
    if (min !== undefined && raw.value < min) {
      diagnostics.push(`parameters.${key}.value：${raw.value} 小于下限 ${min}。`);
      return null;
    }
    if (max !== undefined && raw.value > max) {
      diagnostics.push(`parameters.${key}.value：${raw.value} 超过上限 ${max}。`);
      return null;
    }
    return {
      ...(label ? { label } : {}),
      type,
      value: raw.value,
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      ...(step !== undefined ? { step } : {}),
      ...(unit ? { unit } : {}),
    };
  }

  if (type === 'color') {
    if (typeof raw.value !== 'string' || !HEX_COLOR_PATTERN.test(raw.value)) {
      diagnostics.push(`parameters.${key}.value：颜色参数必须为 #RGB 或 #RRGGBB。`);
      return null;
    }
    return { ...(label ? { label } : {}), type, value: raw.value.toLowerCase() };
  }

  if (typeof raw.value !== 'boolean') {
    diagnostics.push(`parameters.${key}.value：布尔参数必须为 true 或 false。`);
    return null;
  }
  return { ...(label ? { label } : {}), type, value: raw.value };
};

/**
 * 严格校验并规范化程序化 3D 作品载荷（纯数据结构校验，绝不执行脚本源码）。
 * 遇到未知 `formatVersion` 或 `runtimeVersion` 时明确报错，绝不静默清空或覆写旧数据。
 */
export const validateCustom3DProgram = (raw: unknown): Custom3DProgramValidation => {
  const diagnostics: string[] = [];
  if (!isPlainObject(raw)) {
    return { program: null, diagnostics: ['custom3dProgram 必须为对象。'] };
  }

  if (raw.formatVersion !== CUSTOM_3D_PROGRAM_FORMAT_VERSION) {
    diagnostics.push(
      `formatVersion 不受支持（收到 ${String(raw.formatVersion)}，当前仅支持 ${CUSTOM_3D_PROGRAM_FORMAT_VERSION}）。`
    );
  }
  if (raw.runtimeVersion !== CUSTOM_3D_RUNTIME_VERSION) {
    diagnostics.push(
      `runtimeVersion 不受支持（收到 ${String(raw.runtimeVersion)}，当前仅支持 ${CUSTOM_3D_RUNTIME_VERSION}）。`
    );
  }

  const code = typeof raw.code === 'string' ? raw.code : '';
  if (!code.trim()) {
    diagnostics.push('code：脚本源码不能为空。');
  } else if (code.length > CUSTOM_3D_PROGRAM_LIMITS.maxCodeLength) {
    diagnostics.push(`code：源码长度 ${code.length} 超过上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxCodeLength} 字符。`);
  } else if (code.includes('\u0000')) {
    diagnostics.push('code：源码包含非法空字符。');
  }

  const seedRaw = raw.seed === undefined ? 1 : raw.seed;
  if (typeof seedRaw !== 'number' || !Number.isInteger(seedRaw) || seedRaw < 0 || seedRaw > 2_147_483_647) {
    diagnostics.push('seed：必须为 0 到 2147483647 之间的整数。');
  }
  const seed = typeof seedRaw === 'number' && Number.isInteger(seedRaw) ? seedRaw : 1;

  const parameters: Record<string, Custom3DParameterDef> = {};
  if (raw.parameters !== undefined) {
    if (!isPlainObject(raw.parameters)) {
      diagnostics.push('parameters：必须为对象。');
    } else {
      const entries = Object.entries(raw.parameters);
      if (entries.length > CUSTOM_3D_PROGRAM_LIMITS.maxParameters) {
        diagnostics.push(`parameters：参数数量 ${entries.length} 超过上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxParameters}。`);
      } else {
        for (const [key, val] of entries) {
          const def = validateParameterDef(key, val, diagnostics);
          if (def) parameters[key] = def;
        }
      }
    }
  }

  const textureSlots: Record<string, string> = {};
  if (raw.textureSlots !== undefined) {
    if (!isPlainObject(raw.textureSlots)) {
      diagnostics.push('textureSlots：必须为对象。');
    } else {
      const entries = Object.entries(raw.textureSlots);
      if (entries.length > CUSTOM_3D_PROGRAM_LIMITS.maxTextureSlots) {
        diagnostics.push(
          `textureSlots：纹理槽数量 ${entries.length} 超过上限 ${CUSTOM_3D_PROGRAM_LIMITS.maxTextureSlots}。`
        );
      } else {
        for (const [slot, assetId] of entries) {
          if (!SAFE_KEY_PATTERN.test(slot)) {
            diagnostics.push(`textureSlots.${slot}：槽位名不合法。`);
            continue;
          }
          if (typeof assetId !== 'string' || !SAFE_ASSET_ID_PATTERN.test(assetId)) {
            diagnostics.push(`textureSlots.${slot}：资产 ID 不合法（禁止传入路径、URL 或非法字符）。`);
            continue;
          }
          textureSlots[slot] = assetId;
        }
      }
    }
  }

  const cameraControlRaw = raw.cameraControl === undefined ? 'host' : raw.cameraControl;
  if (cameraControlRaw !== 'host' && cameraControlRaw !== 'script') {
    diagnostics.push('cameraControl：仅支持 host 或 script。');
  }
  const cameraControl: Custom3DCameraControlMode = cameraControlRaw === 'script' ? 'script' : 'host';

  if (diagnostics.length > 0) {
    return { program: null, diagnostics };
  }

  const normalizedCore: Omit<Custom3DProgramSpec, 'digest'> = {
    formatVersion: CUSTOM_3D_PROGRAM_FORMAT_VERSION,
    runtimeVersion: CUSTOM_3D_RUNTIME_VERSION,
    code,
    seed,
    parameters,
    textureSlots,
    cameraControl,
  };
  return {
    program: {
      ...normalizedCore,
      digest: computeCustom3DProgramDigest(normalizedCore),
    },
    diagnostics: [],
  };
};

/**
 * 在已有程序化 3D 作品副本上执行版本化局部修改（支持稳定参数 ID 改值、唯一文本片段精确替换、受控纹理槽绑定及相机模式切换）。
 * 版本号不匹配、目标参数未声明、或源码旧片段未找到/不唯一时抛出可读错误，引导模型重读最新源码。
 */
export const applyCustom3DProgramPatch = (
  current: Custom3DProgramSpec,
  patch: Custom3DProgramPatchInput
): Custom3DProgramSpec => {
  if (patch.baseRevision !== current.digest) {
    throw new Error(
      `3D 作品版本已变化（期望 ${patch.baseRevision}，当前最新为 ${current.digest}），请先用 inspect_stage 读取最新状态后再修改。`
    );
  }
  if (patch.parameters && patch.codeEdits) {
    throw new Error('patch.parameters 与 patch.codeEdits 互斥，请分次或择一修改。');
  }
  if (!patch.parameters && !patch.codeEdits && !patch.textureSlots && patch.cameraControl === undefined) {
    throw new Error('局部修改 patch 至少需指定 parameters、codeEdits、textureSlots 或 cameraControl 之一。');
  }

  let nextCode = current.code;
  const nextParams: Record<string, Custom3DParameterDef> = {};
  for (const [k, def] of Object.entries(current.parameters)) {
    nextParams[k] = { ...def };
  }
  const nextSlots: Record<string, string> = { ...current.textureSlots };
  const nextCameraControl = patch.cameraControl ?? current.cameraControl;

  if (patch.parameters) {
    const availableKeys = Object.keys(nextParams);
    for (const [key, value] of Object.entries(patch.parameters)) {
      const def = nextParams[key];
      if (!def) {
        const list = availableKeys.length ? availableKeys.join('、') : '无';
        throw new Error(`参数「${key}」不存在（当前作品已声明参数：${list}），如需调整该逻辑请改用 codeEdits。`);
      }
      if (def.type === 'number') {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw new Error(`参数「${key}」需要有限数值。`);
        }
        if (def.min !== undefined && value < def.min) {
          throw new Error(`参数「${key}」取值 ${value} 小于下限 ${def.min}。`);
        }
        if (def.max !== undefined && value > def.max) {
          throw new Error(`参数「${key}」取值 ${value} 超过上限 ${def.max}。`);
        }
        def.value = value;
      } else if (def.type === 'color') {
        if (typeof value !== 'string' || !HEX_COLOR_PATTERN.test(value)) {
          throw new Error(`参数「${key}」需要合法十六进制颜色（#RGB 或 #RRGGBB）。`);
        }
        def.value = value.toLowerCase();
      } else {
        if (typeof value !== 'boolean') {
          throw new Error(`参数「${key}」需要布尔值。`);
        }
        def.value = value;
      }
    }
  }

  if (patch.codeEdits) {
    if (!patch.codeEdits.length) {
      throw new Error('codeEdits 不能为空数组。');
    }
    for (let i = 0; i < patch.codeEdits.length; i += 1) {
      const edit = patch.codeEdits[i]!;
      if (typeof edit.oldText !== 'string' || !edit.oldText.length || typeof edit.newText !== 'string') {
        throw new Error(`codeEdits[${i}] 必须提供非空 oldText 与字符串 newText。`);
      }
      const firstIdx = nextCode.indexOf(edit.oldText);
      if (firstIdx < 0) {
        throw new Error(
          `codeEdits[${i}] 未在当前源码中找到目标片段（当前版本 ${current.digest}），请先用 inspect_stage 读取源码。`
        );
      }
      if (nextCode.indexOf(edit.oldText, firstIdx + 1) >= 0) {
        throw new Error(`codeEdits[${i}] 的 oldText 在源码中出现多处匹配，请补充更多上下文使其唯一。`);
      }
      nextCode = nextCode.slice(0, firstIdx) + edit.newText + nextCode.slice(firstIdx + edit.oldText.length);
    }
  }

  if (patch.textureSlots) {
    for (const [slot, assetId] of Object.entries(patch.textureSlots)) {
      if (assetId === null || assetId === '') {
        delete nextSlots[slot];
      } else {
        nextSlots[slot] = assetId;
      }
    }
  }

  const validated = validateCustom3DProgram({
    formatVersion: current.formatVersion,
    runtimeVersion: current.runtimeVersion,
    code: nextCode,
    seed: current.seed,
    parameters: nextParams,
    textureSlots: nextSlots,
    cameraControl: nextCameraControl,
  });
  if (!validated.program) {
    throw new Error(`局部修改后作品校验失败：${validated.diagnostics.join('；')}`);
  }
  return validated.program;
};
