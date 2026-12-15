import type { QuickJSContext, QuickJSHandle, QuickJSRuntime } from 'quickjs-emscripten-core';
import type { ThreeSandboxBinaryChunk, ThreeSandboxRequest, ThreeSandboxResponse } from '@prismreel/shared';

/**
 * 单个隔离 QuickJS-NG 3D 场景会话的运行态句柄。
 */
export interface ThreeSandboxActiveSession {
  /**
   * 会话标识（如 preview / from / trial / export）
   */
  sessionId: string;

  /**
   * 所属 QuickJS 运行时（独立堆与中断控制）
   */
  runtime: QuickJSRuntime;

  /**
   * 所属 QuickJS 执行上下文
   */
  context: QuickJSContext;

  /**
   * `build(api)` 返回的逐帧更新函数句柄（静态场景可为空）
   */
  updateFn: QuickJSHandle | null;

  /**
   * 重置当帧二进制输出缓冲区的回调
   */
  resetFrameBinaries: () => void;

  /**
   * 读取当帧新增二进制块集合的回调
   */
  getFrameBinaries: () => ThreeSandboxBinaryChunk[];

  /**
   * 设定当前同步调用中断截止时间（`performance.now()` 毫秒时间戳）
   */
  setDeadline: (deadlineMs: number) => void;

  /**
   * 最近访问时间戳，供超限会话 LRU 淘汰使用
   */
  lastUsedAt: number;
}

/**
 * 可被 UtilityProcess 与主进程单元测试复用的 QuickJS-NG 3D 沙箱会话管理器接口。
 */
export interface ThreeSandboxSessionManager {
  /**
   * 处理单条沙箱请求并返回结构化响应
   */
  handleRequest: (request: ThreeSandboxRequest) => Promise<ThreeSandboxResponse>;

  /**
   * 释放全部活跃 QuickJS 会话并回收内存
   */
  disposeAll: () => void;
}
