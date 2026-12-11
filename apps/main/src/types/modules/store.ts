/**
 * 主进程持久化服务使用的 electron-store 方法。显式声明调用面，避免依赖 pnpm 对基类 conf 的类型解析。
 */
export interface PersistentStore {
  /**
   * 读取指定键的值，键不存在时返回 undefined。
   */
  get(key: string): unknown;

  /**
   * 写入指定键的值，由底层存储执行序列化与落盘。
   */
  set(key: string, value: unknown): void;
}
