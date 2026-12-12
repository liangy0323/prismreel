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

/**
 * 窗口或显示器工作区在虚拟桌面中的矩形，允许多屏产生负坐标。
 */
export interface WindowArea {
  /**
   * 左边界的桌面横坐标，左侧副屏可为负数
   */
  x: number;
  /**
   * 上边界的桌面纵坐标，上方副屏可为负数
   */
  y: number;
  /**
   * 可用区域或窗口的宽度
   */
  width: number;
  /**
   * 可用区域或窗口的高度
   */
  height: number;
}

/**
 * 按可用屏幕范围校正后的窗口布局
 */
export interface WindowPlacement extends WindowArea {
  /**
   * 限制在当前屏幕内的最小宽度
   */
  minWidth: number;
  /**
   * 限制在当前屏幕内的最小高度
   */
  minHeight: number;
  /**
   * 恢复后是否需要最大化
   */
  maximized: boolean;
}
