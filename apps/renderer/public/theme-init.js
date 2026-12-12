/**
 * 在首帧前应用本机主题偏好，桌面端窗口已由主进程应用主题，浏览器默认浅色。
 */
const themeRoot = document.documentElement;
let accent = 'cyan';
let mode = window.electronAPI && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
try {
  const savedMode = window.localStorage.getItem('prismreel:theme-mode');
  const savedAccent = window.localStorage.getItem('prismreel:theme-accent');
  if (savedMode === 'dark' || savedMode === 'light') mode = savedMode;
  if (['cyan', 'cobalt', 'violet', 'amber', 'rose', 'graphite'].includes(savedAccent)) accent = savedAccent;
} catch {
  // 受限存储环境仍应用首帧默认值。
}
themeRoot.dataset.theme = mode;
themeRoot.dataset.accent = accent;
