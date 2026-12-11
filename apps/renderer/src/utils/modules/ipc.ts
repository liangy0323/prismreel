import type { IpcBridge } from '@prismreel/shared';

/**
 * 获取 Preload 暴露的桌面 API。独立网页预览和 Node 测试可不提供此对象。
 */
export const getElectronApi = (): IpcBridge | undefined => globalThis.window?.electronAPI;

/**
 * 将 JSON 兼容的界面状态复制成 IPC 可序列化的普通值。
 */
export const toIpcPayload = <T>(payload: T): T =>
  payload && typeof payload === 'object' ? (JSON.parse(JSON.stringify(payload)) as T) : payload;
