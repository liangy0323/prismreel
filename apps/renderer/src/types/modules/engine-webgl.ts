import type {
  Custom3DTrialDiagnostics,
  DedicatedMusicShaderId,
  MusicTransitionStyle,
  MusicVisualScene,
  MusicVisualShaderId,
  ThreeSandboxRequest,
  ThreeSandboxResponse,
} from '@prismreel/shared';

/**
 * 归一化 RGB 三元组（每通道范围 0~1），供 WebGL2 vec3 uniform 直接消费
 */
export type RgbTuple = [number, number, number];

/**
 * 内置程序化着色器键名联合类型（排除自定义 AI GLSL 与本地图片背景模式）
 */
export type BuiltinMusicShaderId = Exclude<
  MusicVisualShaderId,
  DedicatedMusicShaderId | 'custom' | 'custom-3d' | 'image-backdrop'
>;

/**
 * 单帧音频能量与声场特征，供确定性 renderAt(t) 与离屏封面截帧共用
 */
export interface ShaderAudioSample {
  /**
   * 可选的归一化频谱，逐键响应时复用音频引擎已计算的频带。
   */
  spectrum?: readonly number[];
  /**
   * 低频鼓点能量（0~1）
   */
  bass: number;

  /**
   * 中频人声与旋律能量（0~1）
   */
  mid: number;

  /**
   * 高频泛音与细节能量（0~1）
   */
  high: number;

  /**
   * 当前帧鼓点瞬态冲击（0~1）
   */
  beat: number;

  /**
   * 8D 环绕左右方位（-1 左声道 ~ 1 右声道）
   */
  pan: number;
}

/**
 * 双着色器转场描述符（用于切景平滑溶解与 V2-5 整曲情绪分镜段落转场）
 */
export interface ShaderTransitionSpec {
  /**
   * 转场起始（前一个）场景快照
   */
  fromScene: MusicVisualScene;

  /**
   * 归一化转场进度（0 = 完全为 fromScene，1 = 完全为目标 scene）
   */
  progress: number;

  /**
   * 转场动效风格
   */
  style: MusicTransitionStyle;

  /**
   * 转场起始场景对应的本地背景图片位图（用于双图交叉溶解或图片↔着色器转场，避免串用目标图纹理）
   */
  fromBackgroundImage?: TexImageSource | null;
}

/**
 * 单个编译完成的 WebGL2 场景着色器程序及全部 Uniform 句柄
 */
export interface CompiledShaderProgram {
  /**
   * 链接完成的着色器程序
   */
  program: WebGLProgram;
  /**
   * 缓存命中的片段着色器源码
   */
  fragmentSource: string;
  /**
   * 滤色增益。普通程序不含此字段，纯黑等常量输出可能被驱动优化为 null。
   */
  uScreenGain?: WebGLUniformLocation | null;
  /**
   * 画面像素尺寸
   */
  uRes: WebGLUniformLocation | null;
  /**
   * 场景时间
   */
  uTime: WebGLUniformLocation | null;
  /**
   * 低频能量
   */
  uBass: WebGLUniformLocation | null;
  /**
   * 中频能量
   */
  uMid: WebGLUniformLocation | null;
  /**
   * 高频能量
   */
  uHigh: WebGLUniformLocation | null;
  /**
   * 节拍强度
   */
  uBeat: WebGLUniformLocation | null;
  /**
   * 声像偏移
   */
  uPan: WebGLUniformLocation | null;
  /**
   * 曝光亮度
   */
  uBright: WebGLUniformLocation | null;
  /**
   * 场景底色
   */
  uC0: WebGLUniformLocation | null;
  /**
   * 场景主色
   */
  uC1: WebGLUniformLocation | null;
  /**
   * 场景辅助色
   */
  uC2: WebGLUniformLocation | null;
  /**
   * 封面纹理采样器
   */
  uCoverTex: WebGLUniformLocation | null;
  /**
   * 背景图片采样器
   */
  uBgImageTex: WebGLUniformLocation | null;
  /**
   * 背景原图尺寸
   */
  uBgImageSize: WebGLUniformLocation | null;
  /**
   * 背景适配方式
   */
  uBgImageLayout: WebGLUniformLocation | null;
  /**
   * 背景运动方式
   */
  uBgImageMotion: WebGLUniformLocation | null;
  /**
   * 背景视差强度
   */
  uBgImageParallax: WebGLUniformLocation | null;
}

/**
 * Pass 2 统一电影后期与双着色器混合程序句柄
 */
export interface CompiledPostFxProgram {
  /**
   * 链接完成的着色器程序
   */
  program: WebGLProgram;
  /**
   * 转场起始画面
   */
  uTexA: WebGLUniformLocation | null;
  /**
   * 转场目标画面
   */
  uTexB: WebGLUniformLocation | null;
  /**
   * 画面像素尺寸
   */
  uRes: WebGLUniformLocation | null;
  /**
   * 场景时间
   */
  uTime: WebGLUniformLocation | null;
  /**
   * 转场混合比例
   */
  uMix: WebGLUniformLocation | null;
  /**
   * 转场闪光强度
   */
  uTransFlash: WebGLUniformLocation | null;
  /**
   * 转场缩放量
   */
  uTransZoom: WebGLUniformLocation | null;
  /**
   * 高光辉光强度
   */
  uBloom: WebGLUniformLocation | null;
  /**
   * 胶片颗粒强度
   */
  uGrain: WebGLUniformLocation | null;
  /**
   * 额外暗角强度
   */
  uVignetteExtra: WebGLUniformLocation | null;
}

/**
 * 离屏 FBO 颜色纹理渲染目标
 */
export interface OffscreenRenderTarget {
  /**
   * 写入离屏画面的帧缓冲
   */
  framebuffer: WebGLFramebuffer;
  /**
   * 可供下一遍渲染采样的颜色纹理
   */
  texture: WebGLTexture;
  /**
   * 像素宽度
   */
  width: number;
  /**
   * 像素高度
   */
  height: number;
}

/**
 * 自定义 GLSL 编译校验结果
 */
export interface ShaderCompileResult {
  /**
   * 是否成功通过编译与链接
   */
  ok: boolean;

  /**
   * 失败时返回的 GLSL 或程序化 3D 诊断信息
   */
  error?: string;

  /**
   * 程序化 3D 试绘探针产出的客观指标与非阻断观察提示
   */
  trialDiagnostics?: Custom3DTrialDiagnostics;
}

/**
 * 渲染端工作台注入的隔离 3D 沙箱 MessagePort 连接函数（保持渲染内核零 Electron 依赖）
 */
export type ThreeSandboxPortConnector = () => Promise<MessagePort>;

/**
 * 单测或离屏测试可注入的进程内沙箱直接处理器
 */
export type ThreeSandboxDirectHandler = (request: ThreeSandboxRequest) => Promise<ThreeSandboxResponse>;

/**
 * 双着色器转场帧的确定性混合曲线参数
 */
export interface TransitionBlendParams {
  /**
   * 目标着色器混合权重（0~1）
   */
  mixWeight: number;

  /**
   * 高潮闪切转场时的瞬时柔光提亮强度（0~0.35）
   */
  flashIntensity: number;

  /**
   * 推拉穿梭转场时的附加镜头推进量（0~0.1）
   */
  zoomBoost: number;
}

/**
 * 首页图形硬件探测结果（通过离屏短生命周期 WebGL2 上下文读取并立即释放）
 */
export interface WebGLDeviceInfo {
  /**
   * 当前渲染环境是否支持 WebGL2
   */
  webgl2Supported: boolean;

  /**
   * 清洗后的 GPU 显卡名称（无法识别时回退通用标识）
   */
  gpuRenderer: string;

  /**
   * WebGL2 最大纹理边长（像素），用于反映显卡渲染规格
   */
  maxTextureSize: number;
}
