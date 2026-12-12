<template>
  <div class="stage-placeholder">
    <svg class="stage-placeholder__art" viewBox="0 0 600 200" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="stage-spectrum" x1="0" y1="0" x2="600" y2="0" gradientUnits="userSpaceOnUse">
          <stop stop-color="#38dcca" stop-opacity="0" />
          <stop offset=".32" stop-color="#4be4ce" />
          <stop offset=".5" stop-color="#eeffff" />
          <stop offset=".68" stop-color="#80baff" />
          <stop offset="1" stop-color="#ac84fa" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="stage-glass" x2="1" y2=".42">
          <stop stop-color="#dffff9" />
          <stop offset=".09" stop-color="#57efd6" stop-opacity=".85" />
          <stop offset=".47" stop-color="#28998e" stop-opacity=".15" />
          <stop offset=".9" stop-color="#87dfef" stop-opacity=".38" />
          <stop offset="1" stop-color="#e4ffff" />
        </linearGradient>
        <linearGradient id="stage-facet" x2=".84" y2="1">
          <stop stop-color="#ffffff" />
          <stop offset=".27" stop-color="#b4f3ff" stop-opacity=".65" />
          <stop offset=".6" stop-color="#4580bc" stop-opacity=".18" />
          <stop offset=".9" stop-color="#ae9bff" stop-opacity=".8" />
          <stop offset="1" stop-color="#e5e3ff" />
        </linearGradient>
        <radialGradient id="stage-caustic">
          <stop stop-color="#bafff8" />
          <stop offset=".25" stop-color="#56edd9" stop-opacity=".54" />
          <stop offset="1" stop-color="#36d4dc" stop-opacity="0" />
        </radialGradient>
      </defs>

      <!-- 音波穿过棱镜，两侧光线在远端渐隐。 -->
      <g stroke="url(#stage-spectrum)" stroke-width=".8">
        <path
          v-for="i in 22"
          :key="i"
          :d="`M0 ${102 + i} C108 ${140 - i * 4} 132 ${12 + i * 8} 196 104 S256 89 300 99 S364 ${140 - i * 4} 407 98 S484 ${192 - i * 8} 600 ${82 + i}`"
          :opacity="0.12 + i * 0.012"
        />
        <path d="M0 105H257L333 93 600 105" opacity=".6" />
      </g>
      <ellipse cx="300" cy="174" rx="88" ry="10" fill="url(#stage-caustic)" opacity=".42" />
      <ellipse cx="300" cy="174" rx="58" ry="1.6" fill="url(#stage-caustic)" />
      <g class="stage-placeholder__prism" stroke-linejoin="round">
        <path d="M300 22 235 130 314 151Z" fill="url(#stage-glass)" stroke="#adfff1" />
        <path d="M300 22 314 151 365 119Z" fill="url(#stage-facet)" stroke="#cae8ff" />
        <path d="M235 130 320 106 365 119 314 151Z" fill="url(#stage-glass)" opacity=".66" />
        <path d="M235 130 320 106 365 119M320 106 300 22 243 128Z" stroke="#dcfffa" opacity=".46" stroke-width=".7" />
        <path d="M235 130 300 22 314 151" stroke="white" stroke-width="1.3" />
        <path d="M256 95 300 22 320 106Z" fill="url(#stage-glass)" opacity=".45" />
        <path d="M300 22 356 118 314 151" stroke="#c3d5ff" stroke-width=".6" />
        <ellipse cx="254" cy="99" rx="28" ry="5" fill="url(#stage-caustic)" />
        <ellipse cx="300" cy="23" rx="22" ry="3" fill="url(#stage-caustic)" />
      </g>
    </svg>
    <div class="stage-placeholder__caption" :role="props.error ? 'alert' : 'status'">
      {{ props.error || props.loadingLabel || '尚未生成画面' }}
    </div>
    <div v-if="props.loadingLabel" class="stage-placeholder__loading" aria-hidden="true" />
    <button v-else type="button" class="stage-placeholder__choose" @click="emits('select-stage')">选择舞台</button>
  </div>
</template>

<script setup lang="ts">
interface Props {
  /**
   * 首帧加载或导演执行中的提示，任务结束时为空。
   */
  loadingLabel: string;

  /**
   * 舞台准备失败时保留手动选景入口。
   */
  error: string;
}

interface Emits {
  /**
   * 重新选择舞台
   */
  'select-stage': [];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();
</script>

<style lang="scss" src="./stage-placeholder.scss" scoped></style>
