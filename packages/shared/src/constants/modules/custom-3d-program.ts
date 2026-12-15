/**
 * 程序化开放 3D 作品的格式版本号。
 */
export const CUSTOM_3D_PROGRAM_FORMAT_VERSION = 1 as const;

/**
 * 当前支持的程序化 3D 隔离脚本运行时标识（G0 实测选定路线：QuickJS-NG WASM + 可信 Three.js）。
 */
export const CUSTOM_3D_RUNTIME_VERSION = 'quickjs-three-v1' as const;

/**
 * 程序化 3D 作品的安全与资源预算常量（依据 Stage G0 旗舰标定与双原型实测制定）。
 */
export const CUSTOM_3D_PROGRAM_LIMITS = {
  /**
   * 单作品脚本源码最大字符数
   */
  maxCodeLength: 48_000,
  /**
   * 单个作品最多声明的可调参数数量
   */
  maxParameters: 48,
  /**
   * 单个作品最多绑定的受控图片纹理槽位数量
   */
  maxTextureSlots: 8,
  /**
   * 独立几何存储三角形上限（高于内置水母 183,904 独立三角形基线）
   */
  maxUniqueTriangles: 300_000,
  /**
   * 单帧允许向 WebGL 提交的累计三角形上限（高于内置水母 272,228 提交三角形基线）
   */
  maxSubmittedTriangles: 450_000,
  /**
   * 单帧最大 Draw Calls 上限
   */
  maxDrawCalls: 320,
  /**
   * 单个几何/纹理二进制缓冲上限（24 MiB）
   */
  maxSingleBufferBytes: 24 * 1024 * 1024,
  /**
   * 单场景全部二进制缓冲总量上限（48 MiB）
   */
  maxTotalBinaryBytes: 48 * 1024 * 1024,
  /**
   * 单场景允许创建的程序纹理与受控纹理总数上限
   */
  maxTextures: 16,
  /**
   * 单个程序化 DataTexture 最长边像素上限
   */
  maxProceduralTextureEdge: 1024,
  /**
   * 单个 InstancedMesh 最大实例数上限
   */
  maxInstancesPerMesh: 20_000,
  /**
   * 单场景最多创建的场景节点（Mesh / Group / Points / Line / InstancedMesh）数量
   */
  maxNodes: 256,
  /**
   * 单场景最多创建的材质数量
   */
  maxMaterials: 64,
  /**
   * 单场景最多创建的几何体数量
   */
  maxGeometries: 64,
  /**
   * 单场景最多创建的灯具数量
   */
  maxLights: 12,
  /**
   * QuickJS-NG 隔离堆内存硬上限（64 MiB）
   */
  memoryLimitBytes: 64 * 1024 * 1024,
  /**
   * QuickJS-NG 调用栈硬上限（512 KiB）
   */
  stackLimitBytes: 512 * 1024,
  /**
   * 脚本构建阶段 `build(api)` 超时上限（毫秒）
   */
  buildTimeoutMs: 2_500,
  /**
   * 单帧动态求值 `update(frame)` 超时上限（毫秒）
   */
  frameTimeoutMs: 80,
} as const;
