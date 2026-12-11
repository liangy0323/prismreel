/**
 * 应用界面主题。dark 使用深色界面，light 使用浅色界面。
 */
export type ThemeMode = 'dark' | 'light';

/**
 * 工作台品牌强调色预设标识。
 */
export type ThemeAccent = 'cyan' | 'cobalt' | 'violet' | 'amber' | 'rose' | 'graphite';

/**
 * 单套主题强调色的深浅双主题校准配置。
 */
export interface ThemeAccentPreset {
  /**
   * 预设唯一键，同步写入根节点 `data-accent` 与本地配置
   */
  id: ThemeAccent;

  /**
   * 中文展示名称
   */
  name: string;

  /**
   * 预设的视觉意象说明。
   */
  description: string;

  /**
   * 深色主题下使用的高明度强调色
   */
  dark: string;

  /**
   * 浅色主题下使用的高对比度强调色
   */
  light: string;

  /**
   * 深色模式下实心主按钮上的反色文字
   */
  darkContrast: string;

  /**
   * 浅色模式下实心主按钮上的反色文字
   */
  lightContrast: string;
}

/**
 * 统一主题变更下发事件载荷（供 Canvas / WebGL / 图表等非 DOM 消费者实时响应）。
 */
export interface ThemeChangeSnapshot {
  /**
   * 当前生效的深浅主题模式
   */
  mode: ThemeMode;

  /**
   * 当前生效的品牌强调色标识
   */
  accent: ThemeAccent;

  /**
   * 当前模式与强调色共同解析后的品牌主色 HEX
   */
  primaryColor: string;
}
