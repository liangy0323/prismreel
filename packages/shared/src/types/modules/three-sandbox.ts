import type { Custom3DCameraControlMode, Custom3DEnvPreset, Custom3DVector, ThemePalette } from './scene';

/**
 * 隔离沙箱与渲染端可信 Three.js 之间的二进制块载荷（几何顶点/索引/实例矩阵/程序纹理字节）。
 */
export interface ThreeSandboxBinaryChunk {
  /**
   * 本次消息内的二进制块索引编号
   */
  id: number;

  /**
   * 元素数值类型标识
   */
  type: 'f32' | 'u32' | 'u16' | 'u8';

  /**
   * 原始小端字节数组（通过结构化克隆跨 MessagePort 传输）
   */
  bytes: Uint8Array;
}

/**
 * 沙箱产出的单属性缓冲区引用。
 */
export interface ThreeSandboxAttributeRef {
  /**
   * 二进制块编号
   */
  binId: number;

  /**
   * 缓冲区元素类型
   */
  type: 'f32' | 'u32' | 'u16' | 'u8';

  /**
   * 每顶点分量数（如 position=3、uv=2）
   */
  itemSize: number;

  /**
   * 元素总数
   */
  count: number;
}

/**
 * 沙箱产出的几何定义（开放自定义 BufferGeometry 或参数化几何构造器）。
 */
export interface ThreeSandboxGeometryIR {
  /**
   * 几何体唯一句柄
   */
  id: string;

  /**
   * 几何体类别
   */
  kind:
    | 'buffer'
    | 'box'
    | 'sphere'
    | 'cylinder'
    | 'cone'
    | 'torus'
    | 'plane'
    | 'ring'
    | 'icosahedron'
    | 'octahedron'
    | 'lathe'
    | 'tube'
    | 'extrude';

  /**
   * `kind === 'buffer'` 时的自定义顶点属性映射
   */
  attributes?: Record<string, ThreeSandboxAttributeRef>;

  /**
   * `kind === 'buffer'` 时的可选索引缓冲
   */
  index?: {
    /**
     * 二进制块编号
     */
    binId: number;
    /**
     * 索引整数类型
     */
    type: 'u16' | 'u32';
    /**
     * 索引数量
     */
    count: number;
  };

  /**
   * 非 buffer 构造器的参数字典
   */
  opts?: Record<string, unknown>;
}

/**
 * 沙箱产出的纹理定义（程序化 DataTexture 或受控用户图片槽位引用）。
 */
export interface ThreeSandboxTextureIR {
  /**
   * 纹理句柄
   */
  id: string;

  /**
   * 程序生成字节纹理或受控工程槽位纹理
   */
  kind: 'data' | 'slot';

  /**
   * `kind === 'slot'` 时的槽位名（必须位于 `program.textureSlots` 白名单内）
   */
  slot?: string;

  /**
   * `kind === 'data'` 时的纹理宽度（像素）
   */
  width?: number;

  /**
   * `kind === 'data'` 时的纹理高度（像素）
   */
  height?: number;

  /**
   * `kind === 'data'` 时的像素通道格式
   */
  format?: 'rgba' | 'red';

  /**
   * `kind === 'data'` 时的二进制块编号
   */
  binId?: number;

  /**
   * 水平/垂直平铺方式
   */
  wrap?: 'clamp' | 'repeat' | 'mirror';

  /**
   * 采样滤波方式
   */
  filter?: 'linear' | 'nearest';
}

/**
 * 沙箱产出的材质定义（含自定义 GLSL ShaderMaterial、标准/物理 PBR、点云与线段材质）。
 */
export interface ThreeSandboxMaterialIR {
  /**
   * 材质句柄
   */
  id: string;

  /**
   * 材质类别
   */
  kind: 'shader' | 'standard' | 'physical' | 'points' | 'line';

  /**
   * 材质配置参数与初始 Uniform 字典
   */
  opts: Record<string, unknown>;
}

/**
 * 沙箱产出的场景图节点定义。
 */
export interface ThreeSandboxNodeIR {
  /**
   * 节点稳定标识
   */
  id: string;

  /**
   * 节点类型
   */
  kind: 'group' | 'mesh' | 'instanced' | 'points' | 'line';

  /**
   * 可选父节点标识（缺省挂载到场景根节点）
   */
  parent?: string;

  /**
   * 引用的几何句柄（`group` 无需）
   */
  geometry?: string;

  /**
   * 引用的材质句柄（`group` 无需）
   */
  material?: string;

  /**
   * `instanced` 节点实例总数
   */
  count?: number;

  /**
   * 初始位置
   */
  position?: Custom3DVector;

  /**
   * 初始欧拉角（弧度）
   */
  rotation?: Custom3DVector;

  /**
   * 初始三轴缩放
   */
  scale?: Custom3DVector;

  /**
   * 渲染排序权重
   */
  renderOrder?: number;

  /**
   * 是否投射阴影
   */
  castShadow?: boolean;

  /**
   * 是否接收阴影
   */
  receiveShadow?: boolean;

  /**
   * 初始可见性
   */
  visible?: boolean;
}

/**
 * 沙箱产出的灯光定义。
 */
export interface ThreeSandboxLightIR {
  /**
   * 灯光句柄
   */
  id: string;

  /**
   * 灯具类型
   */
  type: 'ambient' | 'hemisphere' | 'directional' | 'point' | 'spot';

  /**
   * 主光颜色（HEX）
   */
  color?: string;

  /**
   * 半球光地面颜色（HEX）
   */
  groundColor?: string;

  /**
   * 灯光强度
   */
  intensity?: number;

  /**
   * 灯具位置
   */
  position?: Custom3DVector;

  /**
   * 照射目标
   */
  target?: Custom3DVector;

  /**
   * 点光源 / 聚光灯衰减距离
   */
  distance?: number;

  /**
   * 聚光灯半锥角（弧度）
   */
  angle?: number;

  /**
   * 聚光灯边缘柔化度
   */
  penumbra?: number;

  /**
   * 是否投射阴影
   */
  castShadow?: boolean;
}

/**
 * 沙箱产出的基础相机与环境描述。
 */
export interface ThreeSandboxSceneIR {
  /**
   * 几何体定义清单
   */
  geometries: ThreeSandboxGeometryIR[];

  /**
   * 纹理定义清单
   */
  textures: ThreeSandboxTextureIR[];

  /**
   * 材质定义清单
   */
  materials: ThreeSandboxMaterialIR[];

  /**
   * 场景树节点清单
   */
  nodes: ThreeSandboxNodeIR[];

  /**
   * 灯光清单
   */
  lights: ThreeSandboxLightIR[];

  /**
   * 场景背景、雾效与反射环境
   */
  environment: {
    /**
     * 背景十六进制色
     */
    background?: string;
    /**
     * 内置摄影棚反射环境
     */
    envPreset?: Custom3DEnvPreset;
    /**
     * 线性雾颜色
     */
    fogColor?: string;
    /**
     * 线性雾起始距离
     */
    fogNear?: number;
    /**
     * 线性雾结束距离
     */
    fogFar?: number;
    /**
     * 指数雾密度（存在时使用 FogExp2）
     */
    fogDensity?: number;
  };

  /**
   * 基础相机设置
   */
  camera: {
    /**
     * 相机位置
     */
    position: Custom3DVector;
    /**
     * 相机注视目标
     */
    lookAt: Custom3DVector;
    /**
     * 垂直视角（度）
     */
    fov: number;
    /**
     * 近裁剪面
     */
    near?: number;
    /**
     * 远裁剪面
     */
    far?: number;
  };

  /**
   * 相机控制权归属
   */
  cameraControl?: Custom3DCameraControlMode;
}

/**
 * 沙箱 `update(frame)` 接收的纯数据确定性帧上下文（零宿主引用、零路径、零系统时间）。
 */
export interface ThreeSandboxFrameInput {
  /**
   * 经速度倍率缩放后的动画时间（秒，仅应用一次 speed）
   */
  time: number;

  /**
   * 原始绝对源时间（秒）
   */
  rawTime: number;

  /**
   * 当前画布宽度（像素）
   */
  width: number;

  /**
   * 当前画布高度（像素）
   */
  height: number;

  /**
   * 宽高比（`width / height`）
   */
  aspect: number;

  /**
   * 舞台节奏速度倍率
   */
  speed: number;

  /**
   * 舞台视觉强度倍率
   */
  intensity: number;

  /**
   * 固定作品随机种子
   */
  seed: number;

  /**
   * 当前舞台五色色板
   */
  palette: ThemePalette;

  /**
   * 当前帧脱敏音频特征（无音轨时全 0）
   */
  audio: {
    /**
     * 低频能量（0~1）
     */
    bass: number;
    /**
     * 中频能量（0~1）
     */
    mid: number;
    /**
     * 高频能量（0~1）
     */
    high: number;
    /**
     * 鼓点瞬态包络（0~1）
     */
    beat: number;
    /**
     * 当前声像位置（-1~1）
     */
    pan: number;
    /**
     * 32 段归一化频谱
     */
    spectrum: number[];
  };

  /**
   * 作品声明的可调参数当前值字典（键为参数 ID，值为标量）
   */
  params: Record<string, number | string | boolean>;
}

/**
 * 沙箱单帧 `update(frame)` 返回给可信 Three.js 的增量更新指令集。
 */
export interface ThreeSandboxFrameCommands {
  /**
   * 按节点 ID 更新的变换与可见性
   */
  transforms: Record<
    string,
    {
      /**
       * 目标位置
       */
      position?: Custom3DVector;
      /**
       * 目标欧拉角（弧度）
       */
      rotation?: Custom3DVector;
      /**
       * 目标缩放
       */
      scale?: Custom3DVector;
      /**
       * 是否可见
       */
      visible?: boolean;
    }
  >;

  /**
   * 按材质 ID 更新的 ShaderMaterial Uniform 值
   */
  uniforms: Record<string, Record<string, unknown>>;

  /**
   * 按材质 ID 更新的 PBR / 标准材质动态属性（如 emissiveIntensity / opacity / color）
   */
  materials: Record<string, Record<string, unknown>>;

  /**
   * 按灯光 ID 更新的动态光强、颜色或位置
   */
  lights: Record<
    string,
    {
      /**
       * 灯光强度
       */
      intensity?: number;
      /**
       * 灯光颜色
       */
      color?: string;
      /**
       * 灯光位置
       */
      position?: Custom3DVector;
    }
  >;

  /**
   * 按 InstancedMesh ID 更新的批量实例矩阵缓冲引用
   */
  instances: Record<
    string,
    {
      /**
       * 矩阵 Float32Array 对应的二进制块编号
       */
      binId: number;
      /**
       * 更新实例数量
       */
      count: number;
    }
  >;

  /**
   * 按 InstancedMesh ID 更新的批量实例颜色缓冲引用（RGB Float32Array）
   */
  instanceColors: Record<
    string,
    {
      /**
       * 颜色 Float32Array 对应的二进制块编号
       */
      binId: number;
      /**
       * 更新实例数量
       */
      count: number;
    }
  >;

  /**
   * 按几何句柄 + 属性名更新的动态顶点缓冲引用
   */
  geometryAttributes: Array<{
    /**
     * 目标几何句柄
     */
    geometryId: string;
    /**
     * 目标属性名（如 position / normal / color）
     */
    attribute: string;
    /**
     * Float32Array 二进制块编号
     */
    binId: number;
  }>;

  /**
   * 脚本覆盖的当帧相机姿态（可选）
   */
  camera: {
    /**
     * 相机位置
     */
    position?: Custom3DVector;
    /**
     * 相机注视目标
     */
    lookAt?: Custom3DVector;
    /**
     * 垂直视角（度）
     */
    fov?: number;
  } | null;
}

/**
 * 渲染端发往 QuickJS-NG 3D 沙箱进程的消息协议。
 */
export type ThreeSandboxRequest =
  | {
      /**
       * 请求序号
       */
      id: number;
      /**
       * 连通性探测
       */
      type: 'ping';
    }
  | {
      /**
       * 请求序号
       */
      id: number;
      /**
       * 在指定隔离会话内编译并运行 `build(api)`
       */
      type: 'build';
      /**
       * 会话槽位标识（如 preview / from / trial / export-xxx）
       */
      sessionId: string;
      /**
       * 模型脚本源码
       */
      code: string;
      /**
       * 作品固定种子
       */
      seed: number;
      /**
       * 可调参数标量表
       */
      params: Record<string, number | string | boolean>;
      /**
       * 当前授权可用纹理槽名列表（仅传槽名，不传路径或 URL）
       */
      allowedTextureSlots: string[];
      /**
       * 舞台五色色板
       */
      palette: ThemePalette;
    }
  | {
      /**
       * 请求序号
       */
      id: number;
      /**
       * 在指定会话内运行一帧确定性 `update(frame)`
       */
      type: 'update';
      /**
       * 会话槽位标识
       */
      sessionId: string;
      /**
       * 帧输入上下文
       */
      frame: ThreeSandboxFrameInput;
    }
  | {
      /**
       * 请求序号
       */
      id: number;
      /**
       * 释放指定会话的 QuickJS 运行时与堆内存
       */
      type: 'dispose';
      /**
       * 会话槽位标识
       */
      sessionId: string;
    };

/**
 * QuickJS-NG 3D 沙箱进程返回渲染端的响应协议。
 */
export interface ThreeSandboxResponse {
  /**
   * 对应的请求序号
   */
  id: number;

  /**
   * 执行是否成功
   */
  ok: boolean;

  /**
   * 沙箱内耗时（毫秒）
   */
  ms?: number;

  /**
   * `ping` 返回的 WASM 初始化耗时（毫秒）
   */
  wasmInitMs?: number;

  /**
   * `build` 成功时返回的纯数据场景描述
   */
  sceneIR?: ThreeSandboxSceneIR;

  /**
   * `build` 是否注册了动态 `update(frame)` 回调
   */
  hasUpdate?: boolean;

  /**
   * `update` 成功时返回的当帧增量更新指令
   */
  commands?: ThreeSandboxFrameCommands;

  /**
   * `build` 或 `update` 随附的二进制块集合
   */
  binaries?: ThreeSandboxBinaryChunk[];

  /**
   * 失败阶段与脱敏可读诊断信息
   */
  error?: string;
}
