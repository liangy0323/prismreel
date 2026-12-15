/**
 * 舞台预览与导出的画幅。16:9 为横屏，9:16 为竖屏，1:1 为方形。
 */
export type AspectRatio = '16:9' | '9:16' | '1:1';

/**
 * 场景主题配色色板
 */
export interface ThemePalette {
  /**
   * 主弥散光颜色（HEX）
   */
  c1: string;

  /**
   * 次弥散光颜色（HEX）
   */
  c2: string;

  /**
   * 辅弥散光颜色（HEX）
   */
  c3: string;

  /**
   * 画布底层背景色（HEX）
   */
  bg: string;

  /**
   * 文本或强调元素高亮色（HEX）
   */
  accent: string;
}

/**
 * JSON 可序列化的三维坐标、旋转弧度或轴向缩放。
 */
export type Custom3DVector = [number, number, number];

/**
 * 本地几何白名单。group 只承担层级变换，particles 与 audio-bars 按音频逐帧求值。
 */
export type Custom3DGeometryKind =
  | 'group'
  | 'box'
  | 'cylinder'
  | 'sphere'
  | 'torus'
  | 'cone'
  | 'plane'
  | 'ring'
  | 'icosahedron'
  | 'octahedron'
  | 'tube'
  | 'particles'
  | 'audio-bars';

/**
 * 由本地画布生成的纹理类型，none 保持材质纯色。
 */
export type Custom3DTextureKind =
  | 'none'
  | 'vinyl-grooves'
  | 'walnut-wood'
  | 'brushed-metal'
  | 'carbon-grid'
  | 'frosted-glass'
  | 'neon-stripes'
  | 'album-label';

/**
 * 内置摄影棚反射环境，分别对应暖木、冷色、金色与柔光。
 */
export type Custom3DEnvPreset = 'warm-vinyl' | 'cool-neon' | 'obsidian-gold' | 'soft-dusk';

/**
 * 音频响应信号，pan 为带正负方向的声像。
 */
export type Custom3DAudioSignal = 'bass' | 'mid' | 'high' | 'beat' | 'pan';

/**
 * 仅依据播放时刻和音频计算的相机运动。
 */
export interface Custom3DCameraMotion {
  /**
   * 环绕速度，单位为弧度每秒。
   */
  orbitSpeed?: number;

  /**
   * 附加环绕的半径。
   */
  orbitRadius?: number;

  /**
   * 垂直摆动幅度。
   */
  swayAmp?: number;

  /**
   * 摆动频率，单位为赫兹。
   */
  swayFreq?: number;

  /**
   * 强拍造成的视野收缩比例。
   */
  beatZoom?: number;

  /**
   * 声像对镜头横向位置的影响。
   */
  panOffset?: number;
}

/**
 * 分镜段落对场景相机和整体环境亮度的非破坏性增量。
 */
export interface Custom3DCameraPatch {
  /**
   * 透视垂直视角，单位为度。
   */
  fov?: number;

  /**
   * 相机空间位置。
   */
  position?: Custom3DVector;

  /**
   * 镜头注视目标。
   */
  lookAt?: Custom3DVector;

  /**
   * 覆盖对应字段的镜头运动。
   */
  motion?: Custom3DCameraMotion;

  /**
   * 当前段落灯光和环境光倍率。
   */
  lightIntensity?: number;
}

/**
 * 预设摄影棚反射、背景色和局部大气。
 */
export interface Custom3DEnvironment {
  /**
   * 背景色，采用十六进制。
   */
  bgColor?: string;

  /**
   * 内置摄影棚的反射灯箱组合。
   */
  envPreset?: Custom3DEnvPreset;

  /**
   * 环境光强度。
   */
  ambientIntensity?: number;

  /**
   * 线性雾颜色及可视距离区间。
   */
  fog?:
    | {
        /**
         * 线性雾的混合颜色
         */
        color: string;
        /**
         * 开始出现雾效的距离
         */
        near: number;
        /**
         * 完全被雾色覆盖的距离
         */
        far: number;
      }
    | {
        /**
         * 指数雾的混合颜色
         */
        color: string;
        /**
         * 指数雾的衰减密度
         */
        density: number;
      };

  /**
   * 半球光的天空色、地面色及强度。
   */
  hemisphere?: {
    /**
     * 来自上半球的光色
     */
    skyColor: string;
    /**
     * 来自下半球的反射光色
     */
    groundColor: string;
    /**
     * 半球光强度
     */
    intensity: number;
  };
}

/**
 * 舞台受控灯具与确定性光强、位置变化。
 */
export interface Custom3DLight {
  /**
   * 平行光、点光源或聚光灯。
   */
  type: 'directional' | 'point' | 'spot';

  /**
   * 灯光色温对应的十六进制色值。
   */
  color?: string;

  /**
   * 灯光基础强度。
   */
  intensity?: number;

  /**
   * 灯具空间位置。
   */
  position?: Custom3DVector;

  /**
   * 平行光或聚光灯的照射目标。
   */
  target?: Custom3DVector;

  /**
   * 聚光灯半锥角，单位为弧度。
   */
  angle?: number;

  /**
   * 聚光灯边缘的柔化幅度。
   */
  penumbra?: number;

  /**
   * 点光源和聚光灯的有效距离。
   */
  distance?: number;

  /**
   * 是否投射阴影，宿主最多启用两盏。
   */
  castShadow?: boolean;

  /**
   * 强拍对灯光亮度的增益。
   */
  beatPulse?: number;

  /**
   * 灯光绕舞台原点的角速度。
   */
  orbitSpeed?: number;
}

/**
 * 受节点 kind 约束的几何参数，缺省由渲染器补齐。
 */
export interface Custom3DGeometry {
  /**
   * 粒子点大小或几何体三轴尺寸。
   */
  size?: number | Custom3DVector;

  /**
   * 长方体边缘圆角。
   */
  bevel?: number;

  /**
   * 球体、圆环或曲线管的半径。
   */
  radius?: number;

  /**
   * 圆柱顶面半径。
   */
  radiusTop?: number;

  /**
   * 圆柱底面半径。
   */
  radiusBottom?: number;

  /**
   * 环形几何的内径。
   */
  innerRadius?: number;

  /**
   * 环形几何的外径。
   */
  outerRadius?: number;

  /**
   * 柱体或圆锥的高度。
   */
  height?: number;

  /**
   * 圆环截面的半径。
   */
  tube?: number;

  /**
   * 绕轴方向的网格细分。
   */
  radialSegments?: number;

  /**
   * 曲线或圆环沿路径的细分。
   */
  tubularSegments?: number;

  /**
   * 曲线管的控制点。
   */
  points?: Custom3DVector[];

  /**
   * 粒子或音频柱实例数量。
   */
  count?: number;

  /**
   * 粒子散布范围。
   */
  spread?: number;

  /**
   * 粒子的十六进制颜色。
   */
  color?: string;

  /**
   * 粒子的漂移幅度。
   */
  drift?: number;

  /**
   * 强拍时的粒子扩散幅度。
   */
  beatBurst?: number;

  /**
   * 粒子沿局部 Y 轴循环移动的速度，单位为场景单位每秒，负值向下。
   */
  riseSpeed?: number;

  /**
   * 频谱柱的排列方式。
   */
  layout?: 'line' | 'arc' | 'circle';

  /**
   * 频谱柱的间距。
   */
  spacing?: number;

  /**
   * 单根频谱柱的宽度。
   */
  barWidth?: number;

  /**
   * 频谱柱最大响应高度。
   */
  maxHeight?: number;
}

/**
 * 不引用外部资源的物理材质描述。
 */
export interface Custom3DMaterial {
  /**
   * 材质基色。
   */
  color?: string;

  /**
   * 金属度。
   */
  metalness?: number;

  /**
   * 基础表面粗糙度。
   */
  roughness?: number;

  /**
   * 自发光颜色。
   */
  emissive?: string;

  /**
   * 基础自发光强度。
   */
  emissiveIntensity?: number;

  /**
   * 表面清漆层强度。
   */
  clearcoat?: number;

  /**
   * 清漆层粗糙度。
   */
  clearcoatRoughness?: number;

  /**
   * 表面不透明度。
   */
  opacity?: number;

  /**
   * 是否允许透明混合。
   */
  transparent?: boolean;

  /**
   * 是否只绘制网格边线。
   */
  wireframe?: boolean;

  /**
   * 本地程序纹理。
   */
  texture?: Custom3DTextureKind;

  /**
   * 纹理在 UV 两轴的重复次数。
   */
  textureRepeat?: [number, number];
}

/**
 * 仅由时间轴与音频特征驱动的节点动画。
 */
export interface Custom3DMotion {
  /**
   * 绕各轴的匀速角速度。
   */
  rotateSpeed?: Custom3DVector;

  /**
   * 绕局部轴往复摇摆的最大角度，单位为度。
   */
  swayDeg?: number;

  /**
   * 摇摆频率，单位为赫兹。
   */
  swayFreq?: number;

  /**
   * 摇摆轴，默认绕 Z 轴。
   */
  swayAxis?: 'x' | 'y' | 'z';

  /**
   * 摇摆的起始相位，单位为弧度。
   */
  swayPhase?: number;

  /**
   * 沿单轴做确定性周期摆动。
   */
  bob?: {
    /**
     * 往复运动使用的坐标轴
     */
    axis: 'x' | 'y' | 'z';
    /**
     * 偏离基准位置的幅度
     */
    amp: number;
    /**
     * 控制往复周期的频率
     */
    freq: number;
    /**
     * 往复运动初相位
     */
    phase?: number;
  };

  /**
   * 绕节点基准位置的水平环绕。
   */
  orbit?: {
    /**
     * 环绕路径的半径
     */
    radius: number;
    /**
     * 环绕角速度
     */
    speed: number;
    /**
     * 环绕起始相位
     */
    phase?: number;
  };

  /**
   * 按指定频段缩放各轴或全轴。
   */
  audioScale?: {
    /**
     * 指定单轴或全轴缩放
     */
    axis: 'all' | 'x' | 'y' | 'z';
    /**
     * 驱动缩放的音频信号
     */
    source: Custom3DAudioSignal;
    /**
     * 音频引起的缩放幅度
     */
    amount: number;
  };

  /**
   * 按指定频段或声像旋转。
   */
  audioRotate?: {
    /**
     * 音频驱动的旋转轴
     */
    axis: 'x' | 'y' | 'z';
    /**
     * 驱动旋转的音频信号
     */
    source: Custom3DAudioSignal;
    /**
     * 音频引起的转角幅度
     */
    amount: number;
  };

  /**
   * 按指定频段或声像平移。
   */
  audioOffset?: {
    /**
     * 音频驱动的位移轴
     */
    axis: 'x' | 'y' | 'z';
    /**
     * 驱动位移的音频信号
     */
    source: Custom3DAudioSignal;
    /**
     * 音频引起的位移幅度
     */
    amount: number;
  };

  /**
   * 按频段提高自发光强度。
   */
  audioEmissive?: {
    /**
     * 驱动材质自发光的音频信号
     */
    source: Custom3DAudioSignal;
    /**
     * 自发光随音频变化的幅度
     */
    amount: number;
  };
}

/**
 * 纯数据场景节点，子节点继承父组的空间变换。
 */
export interface Custom3DNode {
  /**
   * 用于定位诊断的节点名称。
   */
  id?: string;

  /**
   * 宿主支持的网格、组或实例类型。
   */
  kind: Custom3DGeometryKind;

  /**
   * 相对父节点的位置。
   */
  position?: Custom3DVector;

  /**
   * 相对父节点的欧拉角，单位为弧度。
   */
  rotation?: Custom3DVector;

  /**
   * 相对父节点的三轴缩放。
   */
  scale?: Custom3DVector;

  /**
   * 是否投射阴影。
   */
  castShadow?: boolean;

  /**
   * 是否接受其他物体的阴影。
   */
  receiveShadow?: boolean;

  /**
   * 按节点类型解释的几何参数。
   */
  geometry?: Custom3DGeometry;

  /**
   * 几何表面的物理材质。
   */
  material?: Custom3DMaterial;

  /**
   * 时间与音频驱动的局部变换。
   */
  animate?: Custom3DMotion;

  /**
   * 按给定顺序渲染的受控子节点。
   */
  children?: Custom3DNode[];
}

/**
 * 可随项目及版本持久化的声明式 3D 舞台。
 */
export interface Custom3DSceneSpec {
  /**
   * 背景、反射环境及大气。
   */
  environment?: Custom3DEnvironment;

  /**
   * 全曲场景的基础相机。
   */
  camera?: Custom3DCameraPatch;

  /**
   * 受宿主上限约束的灯具。
   */
  lights?: Custom3DLight[];

  /**
   * 场景根节点，必须包含可渲染内容。
   */
  nodes: Custom3DNode[];
}

/**
 * 共享场景校验结果，诊断用于导演反思修复。
 */
export interface Custom3DSceneValidation {
  /**
   * 校验并限幅后的场景，缺少可绘制节点时为空。
   */
  scene: Custom3DSceneSpec | null;

  /**
   * 包含字段路径的非法参数或截断原因。
   */
  diagnostics: string[];
}

/**
 * 在指定字段路径校验场景数据，失败时记录诊断并返回空值。
 */
export type SceneFieldValidator<T> = (raw: unknown, path: string) => T | undefined;

/**
 * 自定义三维场景的逐字段校验器
 */
export interface SceneValidator {
  /**
   * 按校验顺序记录的错误
   */
  diagnostics: string[];
  /**
   * 记录问题所在路径与原因
   */
  report: (path: string, reason: string) => undefined;
  /**
   * 按区间和整数约束校验数值
   */
  number: (min: number, max: number, integer?: boolean) => SceneFieldValidator<number>;
  /**
   * 校验字符串是否在允许列表内
   */
  choice: <T extends string>(values: readonly T[]) => SceneFieldValidator<T>;
  /**
   * 校验布尔值
   */
  boolean: SceneFieldValidator<boolean>;
  /**
   * 校验颜色格式
   */
  color: SceneFieldValidator<string>;
  /**
   * 校验向量维度及各分量的取值范围
   */
  vector: (count: number, min: number, max: number) => SceneFieldValidator<number[]>;
  /**
   * 按字段定义校验对象
   */
  object: <T>(raw: unknown, path: string, fields: Record<string, SceneFieldValidator<unknown>>) => T | undefined;
  /**
   * 限制数组长度并逐项校验
   */
  array: <T>(limit: number, validate: SceneFieldValidator<T>) => SceneFieldValidator<T[]>;
  /**
   * 校验场景坐标
   */
  position: SceneFieldValidator<number[]>;
}

/**
 * 程序化 3D 作品暴露的单个可调参数定义（按稳定键名引用，供跨轮局部编辑与界面联动）。
 */
export interface Custom3DParameterDef {
  /**
   * 参数展示名称（可选）
   */
  label?: string;

  /**
   * 参数值类型
   */
  type: 'number' | 'color' | 'boolean';

  /**
   * 当前生效值
   */
  value: number | string | boolean;

  /**
   * 数值型参数下限（可选）
   */
  min?: number;

  /**
   * 数值型参数上限（可选）
   */
  max?: number;

  /**
   * 数值型参数建议步长（可选）
   */
  step?: number;

  /**
   * 物理或视觉语义单位（如 rad / m / x，可选）
   */
  unit?: string;
}

/**
 * 程序化 3D 作品的相机控制权模式：
 * - `host`：宿主可叠加 `camera3dPatch` 覆盖基础相机；
 * - `script`：相机姿态完全由脚本按帧控制，宿主镜头覆盖不生效。
 */
export type Custom3DCameraControlMode = 'host' | 'script';

/**
 * 可持久化、版本化的程序化开放 3D 舞台作品载荷（与旧版 `Custom3DSceneSpec` 互斥并存）。
 */
export interface Custom3DProgramSpec {
  /**
   * 作品数据结构版本（首版固定为 1）
   */
  formatVersion: 1;

  /**
   * 目标隔离脚本运行时版本标识
   */
  runtimeVersion: 'quickjs-three-v1';

  /**
   * 运行于隔离 QuickJS-NG 沙箱内的程序化建模脚本源码（导出 `build(api)` 与可选 `update(frame)`）
   */
  code: string;

  /**
   * 固定确定性随机种子（保证实时、回跳与离线导出逐帧一致）
   */
  seed: number;

  /**
   * 作品主动声明的稳定可调参数表（键为稳定参数 ID，支持局部热改）
   */
  parameters: Record<string, Custom3DParameterDef>;

  /**
   * 受控用户图片纹理槽位映射（`slotName -> project assetId`，严格禁止绑定 `reference` 角色图片）
   */
  textureSlots: Record<string, string>;

  /**
   * 相机控制权归属（默认 `host`，脚本逐帧驱动镜头时应设为 `script`）
   */
  cameraControl: Custom3DCameraControlMode;

  /**
   * 由宿主基于规范化内容计算的确定性内容摘要（用于缓存、修订版本校验与冲突检测）
   */
  digest: string;
}

/**
 * 程序化 3D 作品校验结果（纯数据校验，绝不执行脚本）。
 */
export interface Custom3DProgramValidation {
  /**
   * 规范化后的合法作品载荷，校验失败时为空
   */
  program: Custom3DProgramSpec | null;

  /**
   * 包含具体字段路径与原因的错误列表
   */
  diagnostics: string[];
}

/**
 * 基于版本的精确源码文本替换指令（旧片段必须在源码中唯一匹配）。
 */
export interface Custom3DProgramCodeEdit {
  /**
   * 待替换的原代码片段（必须在当前源码中唯一出现）
   */
  oldText: string;

  /**
   * 替换后的新代码片段
   */
  newText: string;
}

/**
 * 对已有程序化 3D 作品执行版本化局部修改的入参。
 */
export interface Custom3DProgramPatchInput {
  /**
   * 期望修改的基础版本摘要（与当前 `program.digest` 不一致时拒绝写入）
   */
  baseRevision: string;

  /**
   * 按稳定参数 ID 局部更新参数值（与 `codeEdits` 互斥）
   */
  parameters?: Record<string, number | string | boolean>;

  /**
   * 按唯一文本片段局部替换源码（与 `parameters` 互斥）
   */
  codeEdits?: Custom3DProgramCodeEdit[];

  /**
   * 局部更新或移除受控纹理槽位（值为空字符串或 null 表示解绑）
   */
  textureSlots?: Record<string, string | null>;

  /**
   * 显式切换相机控制权模式
   */
  cameraControl?: Custom3DCameraControlMode;
}

/**
 * 程序化 3D 试绘探针产出的客观执行与画面指标（不代替主观审美判定）。
 */
export interface Custom3DTrialDiagnostics {
  /**
   * 试绘结果状态
   */
  status: 'passed' | 'failed';

  /**
   * 实际参与试绘与回跳校验的时刻序列（秒）
   */
  sampledTimesSec: number[];

  /**
   * 确定性回跳对照最大通道像素差（0 表示逐像素一致）
   */
  backJumpMaxDiff: number;

  /**
   * 不同时刻帧间最大通道像素变化量
   */
  motionDelta: number;

  /**
   * 代表帧平均亮度（0~255）
   */
  meanLuma: number;

  /**
   * 代表帧非暗区像素占比（0~1）
   */
  nonDarkRatio: number;

  /**
   * 独立存储三角形总数
   */
  uniqueTriangles: number;

  /**
   * 单帧向 WebGL 提交的累计三角形数
   */
  submittedTriangles: number;

  /**
   * 单帧累计 Draw Calls 数
   */
  drawCalls: number;

  /**
   * 沙箱构建与可信 Three.js 装配总耗时（毫秒）
   */
  buildMs: number;

  /**
   * 试绘阶段单帧平均耗时（毫秒）
   */
  avgFrameMs: number;

  /**
   * 非阻断性客观观察提示（如单帧偏暗、静态镜头等，不自动判死刑）
   */
  notices: string[];

  /**
   * 失败时的阶段与诊断详情
   */
  error?: string;
}
