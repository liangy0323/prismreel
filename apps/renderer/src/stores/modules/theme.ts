import { DEFAULT_THEME_ACCENT, DEFAULT_THEME_MODE, isThemeAccent, resolveThemePrimaryColor } from '@prismreel/shared';
import type { ThemeMode, ThemeAccent } from '@prismreel/shared';
import { toast } from '@/composables';
import { getElectronApi } from '@/utils';

const readInitialTheme = (): ThemeMode => {
  const { theme } = document.documentElement.dataset;
  return theme === 'dark' || theme === 'light' ? theme : DEFAULT_THEME_MODE;
};

const readInitialAccent = (): ThemeAccent => {
  const current = document.documentElement.dataset.accent;
  return isThemeAccent(current) ? current : DEFAULT_THEME_ACCENT;
};

/**
 * 工作台外观主题与 6 席折射光谱强调色状态
 */
export const useThemeStore = defineStore('theme', () => {
  const mode = ref<ThemeMode>(readInitialTheme());
  const accent = ref<ThemeAccent>(readInitialAccent());
  const primaryColor = computed(() => resolveThemePrimaryColor(mode.value, accent.value));
  let accentRevision = 0;

  const applyMode = (nextMode: ThemeMode): void => {
    mode.value = nextMode;
    document.documentElement.dataset.theme = nextMode;
    void getElectronApi()
      ?.theme.setMode(nextMode)
      .catch(() => toast.warning('未能保存桌面主题设置。'));
    try {
      window.localStorage.setItem('prismreel:theme-mode', nextMode);
    } catch {
      // 忽略受限存储环境的写入异常。
    }
  };

  /**
   * 切换深浅外观，支持基于点击坐标的 View Transition 圆形扩散动效
   */
  const setMode = (nextMode: ThemeMode, event?: MouseEvent | KeyboardEvent): void => {
    if (mode.value === nextMode) {
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };

    if (!doc.startViewTransition || prefersReducedMotion) {
      applyMode(nextMode);
      return;
    }

    const originX =
      typeof MouseEvent !== 'undefined' && event instanceof MouseEvent ? event.clientX : window.innerWidth / 2;
    const originY = event instanceof MouseEvent ? event.clientY : window.innerHeight / 2;
    const maxRadius = Math.hypot(
      Math.max(originX, window.innerWidth - originX),
      Math.max(originY, window.innerHeight - originY)
    );

    const transition = doc.startViewTransition(() => {
      applyMode(nextMode);
    });

    void transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${originX}px ${originY}px)`,
              `circle(${maxRadius}px at ${originX}px ${originY}px)`,
            ],
          },
          {
            duration: 360,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      })
      .catch(() => {});
  };

  /**
   * 切换并持久化界面品牌强调色
   */
  const applyAccent = (nextAccent: ThemeAccent): void => {
    accent.value = nextAccent;
    document.documentElement.dataset.accent = nextAccent;
    try {
      window.localStorage.setItem('prismreel:theme-accent', nextAccent);
    } catch {
      // 忽略受限存储环境的写入异常。
    }
  };

  const setAccent = (nextAccent: ThemeAccent): void => {
    if (!isThemeAccent(nextAccent)) return;
    accentRevision += 1;
    applyAccent(nextAccent);
    void getElectronApi()
      ?.theme.setAccent(nextAccent)
      .catch(() => toast.warning('未能保存桌面强调色。'));
  };

  const initTheme = async (): Promise<void> => {
    syncDom();
    const revision = accentRevision;
    const stored = await getElectronApi()
      ?.theme.getAccent()
      .catch(() => undefined);
    if (revision === accentRevision && isThemeAccent(stored)) applyAccent(stored);
  };

  const syncDom = (): void => {
    document.documentElement.dataset.theme = mode.value;
    document.documentElement.dataset.accent = accent.value;
  };

  return {
    mode,
    accent,
    primaryColor,
    initTheme,
    setMode,
    setAccent,
    syncDom,
  };
});
