<template>
  <canvas ref="canvas" class="studio-aurora" aria-hidden="true" />
</template>

<script setup lang="ts">
import { THEME_BACKGROUND_COLORS } from '@prismreel/shared';
import { useThemeStore } from '@/stores';
import { mountAurora } from './renderer';

const { primaryColor, mode } = storeToRefs(useThemeStore());
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
let aurora: ReturnType<typeof mountAurora>;

watch([primaryColor, mode], () => {
  aurora?.setColors(primaryColor.value, THEME_BACKGROUND_COLORS[mode.value]);
});

onMounted(() => {
  if (!canvas.value) return;
  try {
    aurora = mountAurora(canvas.value, primaryColor.value, THEME_BACKGROUND_COLORS[mode.value]);
  } catch {
    // 装饰层初始化失败时不影响提示词和文件输入。
    canvas.value.hidden = true;
  }
});

onBeforeUnmount(() => aurora?.dispose());
</script>

<style lang="scss" scoped>
.studio-aurora {
  position: absolute;
  z-index: -1;
  top: 0;
  right: 0;
  width: min(100%, 1360px);
  height: min(72%, 660px);
  pointer-events: none;
  mask-image: radial-gradient(ellipse 90% 96% at 90% 3%, black, rgb(0 0 0 / 48%) 48%, transparent 100%);
}
</style>
