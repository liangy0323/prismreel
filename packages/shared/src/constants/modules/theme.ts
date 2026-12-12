import type { ThemeAccent, ThemeAccentPreset, ThemeMode } from '../../types/modules/theme';

/**
 * 未保存外观偏好时使用的界面主题。
 */
export const DEFAULT_THEME_MODE: ThemeMode = 'light';

/**
 * 未保存强调色偏好时使用的默认品牌强调色。
 */
export const DEFAULT_THEME_ACCENT: ThemeAccent = 'cyan';

/**
 * Electron 深色窗口底色，与渲染端 theme.scss 的深色页面底色同步。
 */
export const APP_DARK_BG = '#161618' as const;

/**
 * Electron 窗口外壳使用的底色，与渲染端 theme.scss 的 --body-bg-color 保持一致。
 */
export const THEME_BACKGROUND_COLORS: Record<ThemeMode, string> = {
  dark: APP_DARK_BG,
  light: '#ffffff',
};

/**
 * 6 套深浅双校准品牌强调色预设表，供外观设置、CSS 令牌校对及 Canvas/WebGL 统一订阅解析使用。
 */
export const THEME_ACCENT_PRESETS: readonly ThemeAccentPreset[] = [
  {
    id: 'cyan',
    name: '棱镜青',
    description: '默认 · 光学棱镜折射冷青',
    dark: '#2dd4bf',
    light: '#0d8a7e',
    darkContrast: '#06211d',
    lightContrast: '#ffffff',
  },
  {
    id: 'cobalt',
    name: '镀膜蓝',
    description: '精密镜头增透膜蓝',
    dark: '#5b9bff',
    light: '#2563eb',
    darkContrast: '#07162d',
    lightContrast: '#ffffff',
  },
  {
    id: 'violet',
    name: '星云紫',
    description: '深空声场频谱暮紫',
    dark: '#9b87f5',
    light: '#6d4aff',
    darkContrast: '#140d2e',
    lightContrast: '#ffffff',
  },
  {
    id: 'amber',
    name: '胶片金',
    description: '35mm 放映机暖光琥珀',
    dark: '#e8ae4c',
    light: '#b56c10',
    darkContrast: '#211504',
    lightContrast: '#ffffff',
  },
  {
    id: 'rose',
    name: '绯红',
    description: '暗房录影指示灯绯红',
    dark: '#f06a7e',
    light: '#c93752',
    darkContrast: '#26090e',
    lightContrast: '#ffffff',
  },
  {
    id: 'graphite',
    name: '极简石墨',
    description: '零色偏纯中性黑白对比',
    dark: '#f4f4f5',
    light: '#18181b',
    darkContrast: '#111113',
    lightContrast: '#ffffff',
  },
];

/**
 * 按标识索引的强调色查找表。
 */
export const THEME_ACCENT_MAP: Record<ThemeAccent, ThemeAccentPreset> = THEME_ACCENT_PRESETS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ThemeAccent, ThemeAccentPreset>
);

/**
 * 校验未知输入是否为合法的内置强调色标识。
 */
export const isThemeAccent = (value: unknown): value is ThemeAccent =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEME_ACCENT_MAP, value);

/**
 * 按当前深浅模式与强调色预设直接解析品牌主色 HEX，避免渲染端重复读取 DOM 样式。
 *
 * @param mode 当前界面深浅模式。
 * @param accent 当前界面强调色标识。
 */
export const resolveThemePrimaryColor = (mode: ThemeMode, accent: ThemeAccent): string => {
  const preset = THEME_ACCENT_MAP[accent] ?? THEME_ACCENT_MAP[DEFAULT_THEME_ACCENT];
  return mode === 'light' ? preset.light : preset.dark;
};
