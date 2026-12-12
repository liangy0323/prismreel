import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from '@rstest/core';
import { DEFAULT_THEME_ACCENT, DEFAULT_THEME_MODE, THEME_BACKGROUND_COLORS } from '@prismreel/shared';

const init = readFileSync('public/theme-init.js', 'utf8');
const html = readFileSync('index.html', 'utf8');
const theme = readFileSync('src/assets/styles/modules/theme.scss', 'utf8');

const firstFrame = (desktop: boolean, saved?: string) => {
  const dataset: Record<string, string> = {};
  runInNewContext(init, {
    document: { documentElement: { dataset } },
    window: {
      electronAPI: desktop ? {} : undefined,
      matchMedia: () => ({ matches: true }),
      localStorage: { getItem: (key: string) => (key === 'prismreel:theme-mode' ? saved : null) },
    },
  });
  return dataset;
};

it('冷启动时页面和 Electron 窗口的两套底色一致', () => {
  const canvas = (block?: string) => block?.match(/--bg-canvas:\s*(#[\da-f]+)/i)?.[1]?.toLowerCase();
  expect(canvas(theme.match(/:root\s*\{([^}]+)\}/)?.[1])).toBe(THEME_BACKGROUND_COLORS.dark);
  expect(canvas(theme.match(/html\[data-theme=['"]light['"]\]\s*\{([^}]+)\}/)?.[1])).toBe(
    THEME_BACKGROUND_COLORS.light
  );
});

it('首帧脚本尊重桌面主题和本地偏好，无桌面环境时与页面默认主题一致', () => {
  expect(html.match(/<html[^>]*data-theme="([^"]+)"/)?.[1]).toBe(DEFAULT_THEME_MODE);
  expect(html.match(/<head>[\s\S]*?theme-init\.js[\s\S]*?<\/head>/)).toBeTruthy();
  expect(firstFrame(false)).toEqual({ theme: DEFAULT_THEME_MODE, accent: DEFAULT_THEME_ACCENT });
  expect(firstFrame(true).theme).toBe('dark');
  expect(firstFrame(true, 'light').theme).toBe('light');
  expect(firstFrame(false, 'dark').theme).toBe('dark');
  expect(firstFrame(false, 'unknown').theme).toBe(DEFAULT_THEME_MODE);
});
