import type {
  Custom3DCameraPatch,
  Custom3DLight,
  Custom3DNode,
  Custom3DSceneSpec,
  Custom3DSceneValidation,
} from '../../types/modules/scene';

import {
  geometryKinds,
  geometryKeys,
  makeSceneValidator,
  normalizeCameraMotion,
  normalizeNodeGeometry,
  readNodeKind,
} from './custom-3d-constraints';

/**
 * 过滤分镜相机字段。分镜只覆盖镜头与灯光倍率，场景模型和素材持续复用。
 */
const checkCamera = (
  validator: ReturnType<typeof makeSceneValidator>,
  value: unknown,
  path: string
): Custom3DCameraPatch | undefined => {
  const { object, number, position } = validator;
  return object<Custom3DCameraPatch>(value, path, {
    fov: number(24, 75),
    position,
    lookAt: position,
    lightIntensity: number(0, 3),
    motion: (motion, key) =>
      object(normalizeCameraMotion(motion), key, {
        orbitSpeed: number(-5, 5),
        orbitRadius: number(0, 25),
        swayAmp: number(0, 8),
        swayFreq: number(0, 8),
        beatZoom: number(0, 0.5),
        panOffset: number(-8, 8),
      }),
  });
};

/**
 * 为段落相机保留有效 JSON 参数，非法或缺省输入留给基础相机。
 */
export const sanitizeCustom3DCameraPatch = (raw: unknown): Custom3DCameraPatch | undefined =>
  raw === undefined ? undefined : checkCamera(makeSceneValidator(), raw, 'camera3dPatch');

/**
 * 在 Worker、存储与渲染器之间共享场景约束。拒绝未知内容并限制网格、嵌套、灯光和实例预算。
 *
 * @param raw 不受信任的场景描述。
 * @returns 可以渲染和持久化的纯 JSON 场景及用于反思的诊断。
 */
export const sanitizeCustom3DScene = (raw: unknown): Custom3DSceneValidation => {
  const validator = makeSceneValidator();
  const { diagnostics, report, number, choice, boolean, color, vector, object, array, position } = validator;
  const axis = choice(['x', 'y', 'z'] as const);
  const signal = choice(['bass', 'mid', 'high', 'beat', 'pan'] as const);
  const small = number(0.005, 60);
  let nodeCount = 0;
  let shadows = 0;

  const readNode = (rawNode: unknown, path: string, depth: number): Custom3DNode | undefined => {
    if (depth > 6 || nodeCount >= 120) return report(path, '超过场景树深度或节点上限');
    nodeCount += 1;
    if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) return report(path, '需要 JSON 对象');
    const { type, name, ...source } = rawNode as Record<string, unknown>;
    const rawKind = source.kind ?? type;
    const isMesh = typeof rawKind === 'string' && rawKind.trim().toLowerCase() === 'mesh';
    const geometry =
      source.geometry && typeof source.geometry === 'object' && !Array.isArray(source.geometry)
        ? (source.geometry as Record<string, unknown>)
        : undefined;
    const geometryType = geometry?.type ?? geometry?.kind;
    const declaredKind = readNodeKind(isMesh ? geometryType : rawKind);
    const namedGroup =
      !isMesh &&
      (rawKind === undefined || typeof rawKind === 'string') &&
      Array.isArray(source.children) &&
      source.children.length > 0 &&
      !['geometry', 'material', 'castShadow', 'receiveShadow'].some((key) => Object.hasOwn(source, key));
    const kind = declaredKind ?? (namedGroup ? 'group' : undefined);
    if (!kind || (isMesh && kind === 'group')) {
      const received = isMesh ? geometryType : rawKind;
      const detail = typeof received === 'string' ? '收到「' + received.slice(0, 64) + '」，' : '';
      return report(isMesh ? path + '.geometry.type' : path + '.kind', detail + '允许值为 ' + geometryKinds.join('、'));
    }
    if (geometry) source.geometry = normalizeNodeGeometry(kind, geometry, isMesh);
    if (Object.hasOwn(source, 'motion') && !Object.hasOwn(source, 'animate')) {
      source.animate = source.motion;
      delete source.motion;
    }
    // 部分模型将粒子运动写到 animate。仅在几何参数未指定该字段时迁移，冲突仍报错。
    if (
      kind === 'particles' &&
      source.animate &&
      typeof source.animate === 'object' &&
      !Array.isArray(source.animate) &&
      (geometry || source.geometry === undefined)
    ) {
      const animate = { ...(source.animate as Record<string, unknown>) };
      const parameters = { ...(source.geometry as Record<string, unknown> | undefined) };
      for (const key of ['riseSpeed', 'beatBurst', 'drift']) {
        if (!Object.hasOwn(animate, key) || Object.hasOwn(parameters, key)) continue;
        parameters[key] = animate[key];
        delete animate[key];
      }
      source.geometry = parameters;
      if (Object.keys(animate).length) source.animate = animate;
      else delete source.animate;
    }
    if (source.id === undefined && (name !== undefined || (!declaredKind && rawKind !== undefined))) {
      source.id = name ?? rawKind;
    }
    const node = object<Custom3DNode>({ ...source, kind }, path, {
      kind: () => kind,
      id: (id, name) => (typeof id === 'string' ? id.slice(0, 64) : report(name, '需要节点名称')),
      position,
      rotation: vector(3, -100, 100),
      scale: vector(3, 0.005, 40),
      castShadow: boolean,
      receiveShadow: boolean,
      geometry: (geo, key) => {
        const rules = {
          size: kind === 'particles' ? number(0.005, 5) : vector(3, 0.005, 60),
          bevel: number(0, 3),
          radius: small,
          radiusTop: number(0, 60),
          radiusBottom: number(0, 60),
          innerRadius: number(0, 59),
          outerRadius: small,
          height: small,
          tube: small,
          radialSegments: number(3, 64, true),
          tubularSegments: number(3, 96, true),
          points: array(24, position),
          count: kind === 'particles' ? number(1, 800, true) : number(8, 32, true),
          spread: small,
          color,
          drift: number(0, 8),
          beatBurst: number(0, 8),
          riseSpeed: number(-8, 8),
          layout: choice(['line', 'arc', 'circle'] as const),
          spacing: small,
          barWidth: small,
          maxHeight: small,
        };
        return object(
          geo,
          key,
          Object.fromEntries(Object.entries(rules).filter(([field]) => geometryKeys[kind].includes(field)))
        );
      },
      material: (mat, key) =>
        object(mat, key, {
          color,
          emissive: color,
          metalness: number(0, 1),
          roughness: number(0.04, 1),
          emissiveIntensity: number(0, 4),
          clearcoat: number(0, 1),
          clearcoatRoughness: number(0, 1),
          opacity: number(0.05, 1),
          transparent: boolean,
          wireframe: boolean,
          textureRepeat: vector(2, 0.1, 16),
          texture: choice([
            'none',
            'vinyl-grooves',
            'walnut-wood',
            'brushed-metal',
            'carbon-grid',
            'frosted-glass',
            'neon-stripes',
            'album-label',
          ] as const),
        }),
      animate: (motion, key) =>
        object(motion, key, {
          rotateSpeed: vector(3, -20, 20),
          swayDeg: number(-180, 180),
          swayFreq: number(0, 8),
          swayAxis: axis,
          swayPhase: number(-20, 20),
          bob: (part, name) => {
            const value = object<{ axis?: 'x' | 'y' | 'z'; amp?: number; freq?: number; phase?: number }>(part, name, {
              axis,
              amp: number(0, 12),
              freq: number(0, 12),
              phase: number(-20, 20),
            });
            return value
              ? { axis: value.axis ?? 'y', amp: value.amp ?? 0, freq: value.freq ?? 1, phase: value.phase }
              : undefined;
          },
          orbit: (part, name) => {
            const value = object<{ radius?: number; speed?: number; phase?: number }>(part, name, {
              radius: number(0, 20),
              speed: number(-12, 12),
              phase: number(-20, 20),
            });
            return value ? { radius: value.radius ?? 0, speed: value.speed ?? 1, phase: value.phase } : undefined;
          },
          ...Object.fromEntries(
            ['audioScale', 'audioRotate', 'audioOffset', 'audioEmissive'].map((name) => [
              name,
              (part: unknown, keyPath: string) => {
                // 单个缩放系数约定为跟随强拍的等比缩放。其他输入必须遵循对象契约。
                if (name === 'audioScale' && typeof part === 'number')
                  part = { axis: 'all', source: 'beat', amount: part };
                if (name === 'audioScale' && (!part || typeof part !== 'object' || Array.isArray(part)))
                  return report(keyPath, '需要缩放对象，例如 {"axis":"all","source":"beat","amount":0.12}');
                const value = object<Record<string, unknown>>(part, keyPath, {
                  ...(name === 'audioEmissive'
                    ? {}
                    : {
                        axis: name === 'audioScale' ? choice(['all', 'x', 'y', 'z'] as const) : axis,
                      }),
                  source: signal,
                  amount: number(-8, 8),
                });
                return value
                  ? { ...(name === 'audioEmissive' ? {} : { axis: 'y' }), source: 'beat', amount: 0, ...value }
                  : undefined;
              },
            ])
          ),
        }),
      children: array(120, (child, name) => readNode(child, name, depth + 1)),
    });
    if (!node) return undefined;
    if (
      node.animate &&
      node.animate.swayDeg === undefined &&
      (node.animate.swayFreq !== undefined ||
        node.animate.swayAxis !== undefined ||
        node.animate.swayPhase !== undefined)
    ) {
      report(path + '.animate.swayDeg', '摇摆需要提供角度，例如 swayDeg: 6');
    }
    if (kind === 'tube' && (!node.geometry?.points || node.geometry.points.length < 2)) {
      return report(path + '.geometry.points', '曲线至少需要两个有效点');
    }
    return node;
  };

  const normalizeEnvironment = (value: unknown): unknown => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    if (!Object.hasOwn(value, 'preset') || Object.hasOwn(value, 'envPreset')) return value;
    const { preset, ...rest } = value as Record<string, unknown>;
    return { ...rest, envPreset: preset };
  };
  const scene = object<Custom3DSceneSpec>(raw, 'scene-3d', {
    environment: (environment, path) =>
      object(normalizeEnvironment(environment), path, {
        bgColor: color,
        ambientIntensity: number(0, 4),
        envPreset: choice(['warm-vinyl', 'cool-neon', 'obsidian-gold', 'soft-dusk'] as const),
        fog: (fog, key) => {
          if (fog && typeof fog === 'object' && Object.hasOwn(fog, 'density')) {
            const exponential = object<{ color?: string; density?: number }>(fog, key, {
              color,
              density: number(0, 1),
            });
            if (exponential?.density === undefined) return undefined;
            return { color: exponential.color ?? '#13121a', density: exponential.density };
          }
          const value = object<{ color?: string; near?: number; far?: number }>(fog, key, {
            color,
            near: number(0.1, 90),
            far: number(0.2, 150),
          });
          if (!value) return undefined;
          const near = value.near ?? 5;
          return { color: value.color ?? '#13121a', near, far: Math.max(near + 0.1, value.far ?? 30) };
        },
        hemisphere: (hemisphere, key) => {
          const value = object<{ skyColor?: string; groundColor?: string; intensity?: number }>(hemisphere, key, {
            skyColor: color,
            groundColor: color,
            intensity: number(0, 6),
          });
          return value ? { skyColor: '#f7e5d1', groundColor: '#201917', intensity: 0.5, ...value } : undefined;
        },
      }),
    camera: (camera, key) => checkCamera(validator, camera, key),
    lights: array(6, (light, path) => {
      const item = object<Custom3DLight>(light, path, {
        type: choice(['directional', 'point', 'spot'] as const),
        color,
        position,
        target: position,
        intensity: number(0, 150),
        angle: number(0.05, 1.56),
        penumbra: number(0, 1),
        distance: number(0, 100),
        castShadow: boolean,
        beatPulse: number(0, 4),
        orbitSpeed: number(-8, 8),
      });
      if (!item?.type) return report(path + '.type', '需要合法灯光类型');
      if (item.castShadow) {
        shadows += 1;
        if (shadows > 2) {
          report(path + '.castShadow', '最多允许两盏投射阴影的灯');
          item.castShadow = false;
        }
      }
      return item;
    }),
    nodes: array(120, (node, path) => readNode(node, path, 1)),
  });
  const hasDrawable = (nodes: readonly Custom3DNode[]): boolean =>
    nodes.some((node) => node.kind !== 'group' || hasDrawable(node.children ?? []));
  if (!scene?.nodes || !hasDrawable(scene.nodes)) {
    report('scene-3d.nodes', '至少需要一个可绘制的节点');
    return { scene: null, diagnostics };
  }
  return { scene, diagnostics };
};
