import { BrowserWindow, nativeTheme } from 'electron';
import { DEFAULT_THEME_ACCENT, DEFAULT_THEME_MODE, isThemeAccent, THEME_BACKGROUND_COLORS } from '@prismreel/shared';
import type { ThemeAccent, ThemeMode } from '@prismreel/shared';

import { persistThemeAccent, persistThemeMode, readThemeAccent, readThemeMode } from './store-service';

/**
 * 读取上次保存的桌面主题。未设置或遇到无效值时使用默认浅色主题。
 */
export const getThemeMode = (): ThemeMode => {
  const mode = readThemeMode();
  return mode === 'light' || mode === 'dark' ? mode : DEFAULT_THEME_MODE;
};

/**
 * 读取上次保存的品牌强调色。未设置或遇到无效值时回退默认棱镜青。
 */
export const getThemeAccent = (): ThemeAccent => {
  const accent = readThemeAccent();
  return isThemeAccent(accent) ? accent : DEFAULT_THEME_ACCENT;
};

/**
 * 先保存偏好，再更新 Chromium 的主题和已经打开的窗口底色。
 *
 * @param mode 来自渲染端的主题值，只有深色与浅色可写入。写入失败时保留当前外观。
 */
export const setThemeMode = (mode: unknown): void => {
  if (mode !== 'dark' && mode !== 'light') {
    throw new Error('不支持的界面主题。');
  }

  persistThemeMode(mode);
  nativeTheme.themeSource = mode;
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.setBackgroundColor(THEME_BACKGROUND_COLORS[mode]);
    }
  }
};

/**
 * 校验并持久化工作台品牌强调色。
 *
 * @param accent 来自渲染端的强调色标识。
 */
export const setThemeAccent = (accent: unknown): ThemeAccent => {
  if (!isThemeAccent(accent)) {
    throw new Error('不支持的品牌强调色。');
  }
  persistThemeAccent(accent);
  return accent;
};
