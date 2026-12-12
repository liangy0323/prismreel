<template>
  <section class="appearance-panel" aria-labelledby="settings-appearance-title">
    <header class="appearance-panel__header">
      <h2 id="settings-appearance-title" class="appearance-panel__title">外观与主题</h2>
      <p class="appearance-panel__subtitle">
        保持 95% 纯中性暗房/美术纸外壳，已创建视频的场景色板与渲染画面不受工作台外观影响。
      </p>
    </header>

    <div class="appearance-panel__group">
      <h3 class="appearance-panel__group-title">视觉风格</h3>

      <div class="appearance-panel__row appearance-panel__row--stacked">
        <div class="appearance-panel__row-meta">
          <span class="appearance-panel__row-label">颜色模式</span>
          <span class="appearance-panel__row-desc">在深色暗房与浅色美术纸之间自由切换，偏好自动持久化。</span>
        </div>

        <base-segmented
          class="appearance-panel__modes"
          label="界面颜色模式"
          layout="tiles"
          :options="themeOptions"
          :model-value="mode"
          @select="handleSelectMode"
        >
          <template #option="{ option }">
            <span class="appearance-panel__preview-option">
              <span
                class="appearance-panel__preview"
                :class="`appearance-panel__preview--${option.value}`"
                aria-hidden="true"
              >
                <span class="appearance-panel__preview-side">
                  <span class="appearance-panel__preview-dot" />
                  <span class="appearance-panel__preview-bar appearance-panel__preview-bar--active" />
                  <span class="appearance-panel__preview-bar" />
                  <span class="appearance-panel__preview-bar appearance-panel__preview-bar--short" />
                </span>
                <span class="appearance-panel__preview-main">
                  <span class="appearance-panel__preview-cards">
                    <span class="appearance-panel__preview-card" />
                    <span class="appearance-panel__preview-card" />
                  </span>
                  <span class="appearance-panel__preview-line appearance-panel__preview-line--accent" />
                  <span class="appearance-panel__preview-line appearance-panel__preview-line--short" />
                </span>
              </span>
              <span class="appearance-panel__mode-name">{{ option.label }}</span>
            </span>
          </template>
        </base-segmented>
      </div>

      <div class="appearance-panel__row">
        <div class="appearance-panel__row-meta">
          <span class="appearance-panel__row-label">折射光谱强调色</span>
          <span class="appearance-panel__row-desc">
            仅点亮 5% 核心信号位（主行动按钮、激活图标、聚焦细边与时间轴播放头）。
          </span>
        </div>

        <div class="appearance-panel__accent-control">
          <div
            class="appearance-panel__accent-list"
            role="radiogroup"
            @keydown="handleChoiceKeydown"
            aria-label="界面品牌强调色"
          >
            <button
              type="button"
              v-for="preset in THEME_ACCENT_PRESETS"
              :key="preset.id"
              role="radio"
              :tabindex="accent === preset.id ? 0 : -1"
              class="appearance-panel__accent-dot"
              :class="{ 'appearance-panel__accent-dot--active': accent === preset.id }"
              :style="{ '--swatch-color': mode === 'light' ? preset.light : preset.dark }"
              :aria-checked="accent === preset.id"
              :aria-label="preset.name"
              :title="`${preset.name} · ${preset.description}`"
              @click="handleSelectAccent(preset.id)"
            >
              <base-icon
                v-if="accent === preset.id"
                icon="Check"
                :size="12"
                :stroke-width="2.6"
                class="appearance-panel__accent-check"
                aria-hidden="true"
              />
            </button>
          </div>
          <span class="appearance-panel__accent-name">
            {{ activeAccentPreset.name }} · {{ activeAccentPreset.description }}
          </span>
        </div>
      </div>

      <div class="appearance-panel__row appearance-panel__row--last">
        <div class="appearance-panel__row-meta">
          <span class="appearance-panel__row-label">主题切换动效</span>
          <span class="appearance-panel__row-desc">
            切换深浅外观时从点击位置圆形扩散过渡，系统开启减少动效时自动直切。
          </span>
        </div>
        <span class="appearance-panel__tag">已随系统适配</span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { handleChoiceKeydown } from '@/utils';
import { THEME_ACCENT_PRESETS } from '@prismreel/shared';
import type { ThemeMode, ThemeAccent } from '@prismreel/shared';
import { useThemeStore } from '@/stores';
import type { SegmentedOption } from '@/types';

const themeStore = useThemeStore();
const { mode, accent } = storeToRefs(themeStore);
const { setMode, setAccent } = themeStore;

const themeOptions: readonly SegmentedOption<ThemeMode>[] = [
  { value: 'light', label: '浅色美术纸' },
  { value: 'dark', label: '深色暗房' },
];

const activeAccentPreset = computed(() => {
  return THEME_ACCENT_PRESETS.find((item) => item.id === accent.value) ?? THEME_ACCENT_PRESETS[0]!;
});

const handleSelectMode = (targetMode: ThemeMode, event: MouseEvent | KeyboardEvent): void => {
  setMode(targetMode, event);
};

const handleSelectAccent = (targetAccent: ThemeAccent): void => {
  setAccent(targetAccent);
};
</script>

<style lang="scss" src="./appearance-panel.scss" scoped></style>
