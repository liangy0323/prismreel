<template>
  <div class="controls-visual">
    <!-- 1. 光影与律动 -->
    <section class="controls-visual__section" aria-label="光影与律动">
      <div class="controls-visual__head">
        <span class="controls-visual__title">光影与律动</span>
        <base-button variant="ghost" size="xs" @click="emits('reset-all')">恢复默认</base-button>
      </div>

      <div class="controls-visual__field">
        <span class="controls-visual__label">视觉流派</span>
        <base-select
          :model-value="props.params.shaderId ?? undefined"
          :options="availableShaders"
          placeholder="选择视觉流派"
          @update:model-value="handleChooseShader"
        />
        <base-button variant="ghost" size="xs" @click="backgroundInput?.click()">导入背景图片</base-button>
        <input
          ref="backgroundInput"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          @change="handleChooseBackgroundImage"
        />
      </div>

      <base-slider
        :model-value="props.params.intensity"
        label="音画律动强度"
        :min="0.2"
        :max="1.6"
        :step="0.05"
        :readout="`${props.params.intensity.toFixed(2)}x`"
        :reset-value="1"
        @update:model-value="patchParams('intensity', $event)"
      />

      <base-slider
        :model-value="props.params.speed"
        label="背景光影流速"
        :min="0.3"
        :max="2.0"
        :step="0.05"
        :readout="`${props.params.speed.toFixed(2)}x`"
        :reset-value="1"
        @update:model-value="patchParams('speed', $event)"
      />

      <label class="controls-visual__switch-row">
        <span class="controls-visual__switch-copy">
          <span class="controls-visual__switch-title">声场光轨</span>
          <span class="controls-visual__switch-desc">在画面底部叠加实时音频频谱律动条</span>
        </span>
        <base-switch
          :model-value="props.params.enableSoundRail"
          aria-label="底部声场光轨"
          @update:model-value="patchParams('enableSoundRail', $event)"
        />
      </label>

      <div class="controls-visual__field">
        <div class="controls-visual__head">
          <span class="controls-visual__label">氛围色板</span>
          <base-button variant="ghost" size="xs" @click="emits('reset-palette')">还原默认色</base-button>
        </div>

        <div class="controls-visual__palette-grid">
          <label v-for="slot in paletteSlots" :key="slot.key" class="controls-visual__swatch">
            <span class="controls-visual__swatch-dot" :style="{ backgroundColor: props.params.palette[slot.key] }" />
            <span class="controls-visual__swatch-meta">
              <span class="controls-visual__swatch-name">{{ slot.label }}</span>
              <span class="controls-visual__swatch-hex u-tabular">{{ props.params.palette[slot.key] }}</span>
            </span>
            <input
              type="color"
              class="controls-visual__color-input"
              :aria-label="`调整${slot.label}`"
              :value="props.params.palette[slot.key]"
              @input="handleColorInput(slot.key, $event)"
            />
          </label>
        </div>
      </div>
    </section>

    <!-- 2. 电影后期与镜头 -->
    <section class="controls-visual__section" aria-label="电影后期与镜头">
      <div class="controls-visual__head">
        <span class="controls-visual__title">电影后期与镜头</span>
      </div>

      <div class="controls-visual__preset-grid" role="radiogroup" aria-label="电影后期档位">
        <div
          v-for="item in POST_FX_PRESETS"
          :key="item.id"
          role="radio"
          tabindex="0"
          class="controls-visual__preset-card"
          :class="{ 'controls-visual__preset-card--active': props.params.postFx.preset === item.id }"
          :aria-checked="props.params.postFx.preset === item.id"
          @click="emits('select-post-fx-preset', item.id)"
          @keydown.enter.prevent="emits('select-post-fx-preset', item.id)"
        >
          <span class="controls-visual__preset-name">{{ item.label }}</span>
          <span class="controls-visual__preset-desc">{{ item.subtitle }}</span>
        </div>
      </div>

      <base-slider
        :model-value="props.params.exposure"
        label="画面曝光微调"
        :min="-30"
        :max="30"
        :step="1"
        :readout="exposureReadout"
        :reset-value="0"
        @update:model-value="patchParams('exposure', $event)"
      />

      <base-slider
        :model-value="props.params.vignette"
        label="影院暗角压边"
        :min="0"
        :max="100"
        :step="1"
        :readout="`${props.params.vignette}%`"
        :reset-value="36"
        @update:model-value="patchParams('vignette', $event)"
      />

      <template v-if="props.params.postFx.preset !== 'clean'">
        <base-slider
          :model-value="props.params.postFx.grain"
          label="35mm 胶片颗粒"
          :min="0"
          :max="1"
          :step="0.02"
          :readout="`${Math.round(props.params.postFx.grain * 100)}%`"
          :reset-value="0.28"
          @update:model-value="emits('update-post-fx', { grain: $event })"
        />

        <base-slider
          :model-value="props.params.postFx.bloom"
          label="光学泛光"
          :min="0"
          :max="1"
          :step="0.02"
          :readout="`${Math.round(props.params.postFx.bloom * 100)}%`"
          :reset-value="0.44"
          @update:model-value="emits('update-post-fx', { bloom: $event })"
        />

        <base-slider
          :model-value="props.params.postFx.chromaticOnBeat"
          label="强拍色散"
          :min="0"
          :max="1"
          :step="0.02"
          :readout="`${Math.round(props.params.postFx.chromaticOnBeat * 100)}%`"
          :reset-value="0.24"
          @update:model-value="emits('update-post-fx', { chromaticOnBeat: $event })"
        />

        <base-slider
          :model-value="props.params.postFx.cameraPunch"
          label="镜头脉冲"
          :min="0"
          :max="1"
          :step="0.02"
          :readout="`${Math.round(props.params.postFx.cameraPunch * 100)}%`"
          :reset-value="0.4"
          @update:model-value="emits('update-post-fx', { cameraPunch: $event })"
        />
      </template>
    </section>

    <!-- 3. 整曲情绪分镜 -->
    <section class="controls-visual__section" aria-label="整曲情绪分镜">
      <div class="controls-visual__head">
        <span class="controls-visual__title">整曲情绪分镜</span>
        <base-switch
          :model-value="props.storyboardEnabled"
          aria-label="开启整曲情绪分镜"
          @update:model-value="emits('toggle-storyboard', $event)"
        />
      </div>

      <p v-if="!props.storyboardEnabled" class="controls-visual__hint">
        开启后按音频能量起伏自动切分前奏 / 主歌 / 副歌爆发 / 桥段 / 尾声，并联动底部时间轴分镜轨。
      </p>

      <div v-else class="controls-visual__sb-list">
        <div
          v-for="(sec, idx) in props.storyboardSections"
          :key="sec.id"
          class="controls-visual__sb-row"
          :class="{ 'controls-visual__sb-row--active': sec.id === props.activeSectionId }"
        >
          <div
            role="button"
            tabindex="0"
            class="controls-visual__sb-jump"
            @click="emits('seek-section', sec)"
            @keydown.enter.prevent="emits('seek-section', sec)"
          >
            <span class="controls-visual__sb-dot" :style="{ backgroundColor: sec.color }" aria-hidden="true" />
            <div class="controls-visual__sb-info">
              <div class="controls-visual__sb-top">
                <span class="controls-visual__sb-name">{{ sec.label }}</span>
                <span class="controls-visual__sb-time u-tabular">
                  {{ formatTimecode(sec.startSec) }}–{{ formatTimecode(sec.endSec) }}
                </span>
              </div>
              <span class="controls-visual__sb-style">{{
                availableShaders.find((item) => item.value === sec.visualStyle)?.label ?? '延续当前舞台'
              }}</span>
            </div>
          </div>

          <base-button
            v-if="idx > 0"
            variant="secondary"
            size="xs"
            title="切换入段转场（溶解 / 闪切 / 推拉）"
            @click="emits('cycle-transition', sec.id)"
          >
            {{ TRANSITION_LABELS[sec.transition] }}
          </base-button>
          <span v-else class="controls-visual__sb-start">起势</span>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import {
  MUSIC_VISUAL_FLAGSHIPS,
  MUSIC_VISUAL_FLAGSHIP_SHADER_IDS,
  MUSIC_VISUAL_ARCHIVED_SHADER_IDS,
} from '@prismreel/shared';
import type { MusicVisualShaderId } from '@prismreel/shared';
import { selectMusicShader } from '../domain/scene-reducer';
import type {
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicScenePalette,
  MusicStageParams,
  MusicStoryboardSection,
  MusicTransitionStyle,
} from '@/types';

import { POST_FX_PRESETS, formatTimecode } from '../data/preview';

interface Props {
  /**
   * 当前舞台参数快照
   */
  params: MusicStageParams;

  /**
   * 整曲情绪分镜是否开启
   */
  storyboardEnabled: boolean;

  /**
   * 整曲分镜段落列表
   */
  storyboardSections: readonly MusicStoryboardSection[];

  /**
   * 当前命中分镜段落 ID
   */
  activeSectionId: string | null;
}

interface Emits {
  /**
   * 提交舞台参数变更
   */
  'update:params': [next: MusicStageParams];
  /**
   * 选择画面后期预设
   */
  'select-post-fx-preset': [preset: MusicPostFxPreset];
  /**
   * 更新画面后期参数
   */
  'update-post-fx': [patch: Partial<MusicPostFxConfig>];
  /**
   * 切换分镜模式
   */
  'toggle-storyboard': [enabled: boolean];
  /**
   * 跳转到指定分镜
   */
  'seek-section': [section: MusicStoryboardSection];
  /**
   * 切换分镜转场
   */
  'cycle-transition': [sectionId: string];
  /**
   * 还原舞台配色
   */
  'reset-palette': [];
  /**
   * 还原全部精调参数
   */
  'reset-all': [];
  /**
   * 选择背景素材
   */
  'upload-background': [file: File];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();
const backgroundInput = useTemplateRef<HTMLInputElement>('backgroundInput');
const shaderOptions = [
  { value: 'neon-stage', label: '霓虹舞台' },
  { value: 'velvet-bokeh', label: '天鹅绒散景' },
  { value: 'molten-obsidian', label: '熔融黑曜石' },
  { value: 'golden-dusk', label: '金色暮光' },
  { value: 'cosmic-nebula', label: '深空星云' },
  { value: 'ink-landscape', label: '水墨山水' },
  { value: 'neon-rain-street', label: '霓虹雨街' },
] satisfies { value: MusicVisualShaderId; label: string }[];

const flagshipOptions = MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.map((value) => ({
  value,
  label: MUSIC_VISUAL_FLAGSHIPS[value].label,
}));

const handleChooseShader = (value: unknown): void => {
  const shader = availableShaders.value.find((option) => option.value === value);
  if (shader) emits('update:params', { ...props.params, ...selectMusicShader(props.params, shader.value) });
};

// 只在打开历史工程时显示它正在使用的旧舞台。
const legacyOptions = (['cassette-deck-3d', ...MUSIC_VISUAL_ARCHIVED_SHADER_IDS] as const).map((value) => ({
  value,
  label: MUSIC_VISUAL_FLAGSHIPS[value].label,
}));

const availableShaders = computed(() => [
  ...flagshipOptions,
  ...legacyOptions.filter(({ value }) => value === props.params.shaderId),
  ...shaderOptions,
  ...(props.params.backgroundImage ? [{ value: 'image-backdrop' as const, label: '本地背景图片' }] : []),
  ...(props.params.custom3dScene ? [{ value: 'custom-3d' as const, label: 'AI 原创三维场景' }] : []),
  ...(props.params.customFragmentShader ? [{ value: 'custom' as const, label: 'AI 原创着色器' }] : []),
]);

const handleChooseBackgroundImage = (event: Event): void => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) emits('upload-background', file);
  input.value = '';
};

const paletteSlots: readonly { key: keyof MusicScenePalette; label: string }[] = [
  { key: 'bg', label: '深底色' },
  { key: 'c1', label: '中调色' },
  { key: 'c2', label: '辉光色' },
  { key: 'accent', label: '强调色' },
];

const TRANSITION_LABELS: Record<MusicTransitionStyle, string> = {
  crossfade: '溶解',
  'beat-flash': '闪切',
  'zoom-cut': '推拉',
};

const patchParams = <K extends keyof MusicStageParams>(key: K, value: MusicStageParams[K]): void => {
  emits('update:params', {
    ...props.params,
    [key]: value,
  });
};

const handleColorInput = (key: keyof MusicScenePalette, event: Event): void => {
  const value = (event.target as HTMLInputElement | null)?.value;
  if (!value) return;
  emits('update:params', {
    ...props.params,
    palette: {
      ...props.params.palette,
      [key]: value,
    },
  });
};

const exposureReadout = computed(() => {
  const val = props.params.exposure;
  return val > 0 ? `+${val}` : `${val}`;
});
</script>

<style lang="scss" src="./controls-visual.scss" scoped></style>
