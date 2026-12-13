import type { Custom3DGeometryKind, SceneValidator } from '../../types/modules/scene';

/**
 * 允许生成的节点类型。所有类型均由本地渲染器实现。
 */
export const geometryKinds = [
  'group',
  'box',
  'cylinder',
  'sphere',
  'torus',
  'cone',
  'plane',
  'ring',
  'icosahedron',
  'octahedron',
  'tube',
  'particles',
  'audio-bars',
] as const satisfies readonly Custom3DGeometryKind[];

/**
 * 将模型常用的 Three.js 类型名归并到宿主允许的节点类型。未知类型仍由场景校验拒绝。
 */
export const readNodeKind = (raw: unknown): Custom3DGeometryKind | undefined => {
  if (typeof raw !== 'string') return undefined;
  const name = raw
    .trim()
    .toLowerCase()
    .replace(/geometry$/, '');
  if (name === 'object3d' || name === 'scene') return 'group';
  if (name === 'audiobars') return 'audio-bars';
  return geometryKinds.find((kind) => kind === name);
};

/**
 * 将原始几何尺寸归一到渲染器的参数。保留其余字段供白名单和范围校验。
 */
export const normalizeNodeGeometry = (
  kind: Custom3DGeometryKind,
  source: Record<string, unknown>,
  isMesh: boolean
): Record<string, unknown> => {
  const parameters = { ...source };
  if (isMesh) {
    delete parameters.type;
    delete parameters.kind;
  }
  if ((kind === 'box' || kind === 'plane') && parameters.width !== undefined && parameters.height !== undefined) {
    const { width, height, depth, ...rest } = parameters;
    delete parameters.width;
    delete parameters.height;
    delete parameters.depth;
    parameters.size = rest.size ?? [width, height, depth ?? 1];
  }
  const size = parameters.size;
  if (kind === 'plane' && Array.isArray(size) && size.length === 2) parameters.size = [...size, 1];
  if ((kind === 'box' || kind === 'plane') && Array.isArray(size) && size.length === 3) {
    const depth: unknown = size[2];
    if (typeof depth === 'number' && depth >= 0 && depth < 0.005) {
      parameters.size = [size[0], size[1], kind === 'plane' ? 1 : 0.005];
    }
  }
  if (kind === 'cylinder' && parameters.radius !== undefined) {
    const { radius, ...rest } = parameters;
    return { ...rest, radiusTop: rest.radiusTop ?? radius, radiusBottom: rest.radiusBottom ?? radius };
  }
  return parameters;
};

/**
 * 将可明确解释的镜头写法转换为引擎字段，未知类型和冲突字段继续交给白名单检查。
 */
export const normalizeCameraMotion = (raw: unknown): unknown => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const { type, speed, ...rest } = raw as Record<string, unknown>;
  const mode = typeof type === 'string' ? type.toLowerCase().replace(/[-_ ]/g, '') : '';
  if (['orbit', 'sloworbit', 'orbiting'].includes(mode) && speed !== undefined && rest.orbitSpeed === undefined)
    return { ...rest, orbitSpeed: speed };
  if (['sway', 'float', 'drift', 'slowdrift'].includes(mode) && speed !== undefined && rest.swayFreq === undefined)
    return { swayAmp: 0.12, ...rest, swayFreq: speed };
  if (mode === 'static' && (speed === 0 || speed === undefined)) return rest;
  return raw;
};

/**
 * 按几何类型收敛参数，避免派生实现接受未声明的资源或几何体。
 */
export const geometryKeys: Record<Custom3DGeometryKind, readonly string[]> = {
  group: [],
  box: ['size', 'bevel'],
  cylinder: ['radiusTop', 'radiusBottom', 'height', 'radialSegments'],
  sphere: ['radius', 'radialSegments'],
  torus: ['radius', 'tube', 'radialSegments', 'tubularSegments'],
  cone: ['radius', 'height', 'radialSegments'],
  plane: ['size'],
  ring: ['innerRadius', 'outerRadius', 'radialSegments'],
  icosahedron: ['radius'],
  octahedron: ['radius'],
  tube: ['points', 'radius', 'radialSegments', 'tubularSegments'],
  particles: ['count', 'spread', 'size', 'color', 'drift', 'beatBurst', 'riseSpeed'],
  'audio-bars': ['count', 'layout', 'radius', 'spacing', 'barWidth', 'maxHeight'],
};

/**
 * 校验器的通用输入来自 JSON 或 IPC。只读取有限长度数组和自有字段，收集带路径的诊断。
 */
export const makeSceneValidator = (): SceneValidator => {
  const diagnostics: string[] = [];
  const report = (path: string, reason: string): undefined => {
    if (diagnostics.length < 24) diagnostics.push(path + '：' + reason);
    return undefined;
  };
  const number =
    (min: number, max: number, integer = false) =>
    (raw: unknown, path: string): number | undefined => {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return report(path, '需要有限数值');
      if (raw < min || raw > max) report(path, '已限制在 ' + min + ' 至 ' + max);
      const clamped = Math.min(max, Math.max(min, raw));
      return integer ? Math.round(clamped) : clamped;
    };
  const choice =
    <T extends string>(values: readonly T[]) =>
    (raw: unknown, path: string): T | undefined =>
      values.find((item) => item === raw) ?? report(path, '允许值为 ' + values.join('、'));
  const boolean = (raw: unknown, path: string): boolean | undefined =>
    typeof raw === 'boolean' ? raw : report(path, '需要布尔值');
  const color = (raw: unknown, path: string): string | undefined =>
    typeof raw === 'string' && /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(raw) ? raw : report(path, '需要十六进制颜色');
  const vector =
    (count: number, min: number, max: number) =>
    (raw: unknown, path: string): number[] | undefined => {
      if (!Array.isArray(raw) || raw.length !== count) return report(path, '坐标维数不正确');
      const values = raw.map((entry, index) => number(min, max)(entry, path + '[' + index + ']'));
      return values.every((entry) => entry !== undefined) ? values : undefined;
    };
  const object = <T>(
    raw: unknown,
    path: string,
    fields: Record<string, (value: unknown, name: string) => unknown>
  ): T | undefined => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return report(path, '需要 JSON 对象');
    const source = raw as Record<string, unknown>;
    for (const field of Object.keys(source)) {
      if (!Object.hasOwn(fields, field)) report(path + '.' + field, '不支持此字段');
    }
    const result: Record<string, unknown> = {};
    for (const [field, validate] of Object.entries(fields)) {
      if (!Object.hasOwn(source, field) || source[field] === undefined) continue;
      const value = validate(source[field], path + '.' + field);
      if (value !== undefined) result[field] = value;
    }
    return result as T;
  };
  const array =
    <T>(limit: number, validate: (value: unknown, path: string) => T | undefined) =>
    (raw: unknown, path: string): T[] | undefined => {
      if (!Array.isArray(raw)) return report(path, '需要数组');
      if (raw.length > limit) report(path, '最多保留 ' + limit + ' 项');
      return raw.slice(0, limit).flatMap((entry, index) => {
        const value = validate(entry, path + '[' + index + ']');
        return value === undefined ? [] : [value];
      });
    };
  const position = vector(3, -100, 100);
  return { diagnostics, report, number, choice, boolean, color, vector, object, array, position };
};
