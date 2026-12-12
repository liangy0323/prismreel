<template>
  <div class="controls-lyrics">
    <input ref="lrcInputRef" type="file" accept=".lrc,.txt,text/plain" hidden @change="handleLrcFileChange" />

    <section class="controls-lyrics__section" aria-label="曲目文案信息">
      <span class="controls-lyrics__title">曲目与文案</span>

      <div class="controls-lyrics__row">
        <div class="controls-lyrics__field">
          <label class="controls-lyrics__label" for="lyrics-track-title">主标题 / 歌名</label>
          <base-input
            id="lyrics-track-title"
            :model-value="props.params.trackTitle"
            size="sm"
            placeholder="画面展示歌名"
            maxlength="48"
            @update:model-value="patchParams('trackTitle', $event)"
          />
        </div>

        <div class="controls-lyrics__field">
          <label class="controls-lyrics__label" for="lyrics-track-artist">歌手 / 创作者</label>
          <base-input
            id="lyrics-track-artist"
            :model-value="props.params.artist"
            size="sm"
            placeholder="选填"
            maxlength="48"
            @update:model-value="patchParams('artist', $event)"
          />
        </div>
      </div>

      <div class="controls-lyrics__field">
        <label class="controls-lyrics__label" for="lyrics-channel-mark">左上角频道印记（选填）</label>
        <base-input
          id="lyrics-channel-mark"
          :model-value="props.params.channelWatermark"
          size="sm"
          placeholder="例如：深夜电台 · Vol.14"
          maxlength="36"
          @update:model-value="patchParams('channelWatermark', $event)"
        />
      </div>
    </section>

    <!-- 2. 字幕排版与护眼 -->
    <section class="controls-lyrics__section" aria-label="歌词排版设置">
      <span class="controls-lyrics__title">字幕排版</span>

      <base-segmented
        :model-value="props.params.lyricStyle"
        :options="lyricStyleOptions"
        label="歌词排版模式"
        layout="tiles"
        size="sm"
        class="controls-lyrics__style-grid"
        @update:model-value="setLyricStyle"
      />

      <base-slider
        :model-value="props.params.lyricScale"
        label="歌词字号缩放"
        :min="0.7"
        :max="1.6"
        :step="0.05"
        :disabled="props.params.lyricStyle === 'hidden'"
        :readout="`${Math.round(props.params.lyricScale * 100)}%`"
        :reset-value="1"
        @update:model-value="patchParams('lyricScale', $event)"
      />

      <label class="controls-lyrics__switch-row">
        <span class="controls-lyrics__switch-copy">
          <span class="controls-lyrics__switch-title">暗角护歌词可读区</span>
          <span class="controls-lyrics__switch-desc">压暗字幕后方高光，确保歌词清晰通透</span>
        </span>
        <base-switch
          :model-value="props.params.enableLyricGuard"
          aria-label="暗角护歌词可读区"
          @update:model-value="patchParams('enableLyricGuard', $event)"
        />
      </label>
    </section>

    <!-- 3. 同步时间轴与 LRC -->
    <section class="controls-lyrics__section" aria-label="LRC 歌词时间轴">
      <div class="controls-lyrics__head">
        <span class="controls-lyrics__title">同步时间轴（{{ props.lyrics.length }} 句）</span>
        <div class="controls-lyrics__head-actions">
          <base-button variant="ghost" size="xs" @click="emits('auto-match-lyrics')">自动匹配歌词</base-button>
          <base-button variant="ghost" size="xs" @click="handleTriggerLrcPick">导入 .lrc</base-button>
        </div>
      </div>

      <label class="controls-lyrics__switch-row">
        <span class="controls-lyrics__switch-copy">
          <span class="controls-lyrics__switch-title">导入时自动联网匹配歌词</span>
          <span class="controls-lyrics__switch-desc">本地无内嵌或同名 .lrc 时查询 LRCLIB（仅发送曲目信息）</span>
        </span>
        <base-switch v-model="allowOnline" aria-label="导入时自动联网匹配歌词" />
      </label>

      <div class="controls-lyrics__offset-row">
        <span class="controls-lyrics__label">时间偏移</span>
        <div class="controls-lyrics__offset-actions">
          <base-button variant="secondary" size="xs" @click="handleStepOffset(-0.2)">-0.2s</base-button>
          <span class="controls-lyrics__offset-val u-tabular">{{ formattedOffset }}</span>
          <base-button variant="secondary" size="xs" @click="handleStepOffset(0.2)">+0.2s</base-button>
          <base-button
            variant="ghost"
            size="xs"
            :disabled="props.params.lyricOffsetSec === 0"
            @click="patchParams('lyricOffsetSec', 0)"
          >
            归零
          </base-button>
        </div>
      </div>

      <textarea
        v-model="rawLrcText"
        class="controls-lyrics__textarea"
        rows="5"
        aria-label="LRC 歌词文本编辑器"
        placeholder="[00:05.30] 在此输入带时间戳的歌词…"
        @input="handleLrcInput"
      />
    </section>
  </div>
</template>

<script setup lang="ts">
import { decodeLrcBytes } from '@prismreel/shared';
import { toast } from '@/composables';
import type { MusicLyricLine, MusicLyricStyle, MusicStageParams, SegmentedOption } from '@/types';

import { parseLrc } from '../data/lyrics';

interface Props {
  /**
   * 舞台实时参数快照
   */
  params: MusicStageParams;

  /**
   * 当前生效的同步歌词列表
   */
  lyrics: readonly MusicLyricLine[];
}

interface Emits {
  /**
   * 提交舞台参数变更
   */
  'update:params': [next: MusicStageParams];
  /**
   * 提交歌词编辑
   */
  'update:lyrics': [next: MusicLyricLine[]];
  /**
   * 匹配当前音轨的歌词
   */
  'auto-match-lyrics': [];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();

const allowOnline = ref(localStorage.getItem('prismreel.lyrics.online') !== 'false');
watch(allowOnline, (value) => localStorage.setItem('prismreel.lyrics.online', String(value)));
const lrcInputRef = useTemplateRef<HTMLInputElement>('lrcInputRef');
const rawLrcText = ref('');
let lastInput: MusicLyricLine[] | undefined;
let revision = 0;

const lyricStyleOptions: readonly SegmentedOption<MusicLyricStyle>[] = [
  { value: 'focus-depth', label: '景深流光' },
  { value: 'cinema-line', label: '电影单行' },
  { value: 'editorial-kinetic', label: '杂志爆发' },
  { value: 'hidden', label: '隐藏' },
];

const patchParams = <K extends keyof MusicStageParams>(key: K, value: MusicStageParams[K]): void => {
  emits('update:params', {
    ...props.params,
    [key]: value,
    ...(key === 'artist' ? { manualArtist: true } : key === 'trackTitle' ? { manualTrackTitle: true } : {}),
  });
};

const setLyricStyle = (style: MusicLyricStyle): void => {
  const { lyricStyle, lastLyricStyle } = props.params;
  emits('update:params', {
    ...props.params,
    lyricStyle: style,
    lastLyricStyle: style === 'hidden' && lyricStyle !== 'hidden' ? lyricStyle : lastLyricStyle,
  });
};

const formattedOffset = computed(() => {
  const val = props.params.lyricOffsetSec;
  if (val === 0) return '0.0s';
  return `${val > 0 ? '+' : ''}${val.toFixed(1)}s`;
});

const handleStepOffset = (delta: number): void => {
  const next = Math.round(Math.min(10, Math.max(-10, props.params.lyricOffsetSec + delta)) * 10) / 10;
  patchParams('lyricOffsetSec', next);
};

const formatLyricsToLrc = (lines: readonly MusicLyricLine[]): string =>
  lines
    .flatMap(({ timeSec, text, translation, words }) => {
      const milliseconds = Math.round(timeSec * 1000);
      const stamp =
        '[' +
        String(Math.floor(milliseconds / 60000)).padStart(2, '0') +
        ':' +
        ((milliseconds % 60000) / 1000).toFixed(3).padStart(6, '0') +
        ']';
      const original = words?.length
        ? words
            .map(
              (word) => '<' + Math.floor(word.startSec / 60) + ':' + (word.startSec % 60).toFixed(3) + '>' + word.text
            )
            .join('')
        : text;
      return translation ? [stamp + original, stamp + translation] : [stamp + original];
    })
    .join('\n');

const handleLrcInput = (): void => {
  revision++;
  lastInput = parseLrc(rawLrcText.value);
  emits('update:lyrics', lastInput);
};

const handleTriggerLrcPick = (): void => {
  lrcInputRef.value?.click();
};

const handleLrcFileChange = async (event: Event): Promise<void> => {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0];
  if (!file) return;
  try {
    const token = ++revision;
    const content = decodeLrcBytes(new Uint8Array(await file.arrayBuffer()));
    if (token !== revision) return;
    const parsed = parseLrc(content);
    if (parsed.length === 0) {
      toast.warning('歌词文件中没有可用的 LRC 时间戳。');
      return;
    }
    rawLrcText.value = formatLyricsToLrc(parsed);
    emits('update:lyrics', parsed);
    if (props.params.lyricStyle === 'hidden') {
      setLyricStyle(props.params.lastLyricStyle ?? 'focus-depth');
    }
  } catch {
    toast.error('无法读取本地歌词文件。');
  } finally {
    if (input) input.value = '';
  }
};

watch(
  () => props.lyrics,
  (list) => {
    if (toRaw(list) === lastInput) return;
    revision++;
    rawLrcText.value = formatLyricsToLrc(list);
  },
  { immediate: true }
);
</script>

<style lang="scss" src="./controls-lyrics.scss" scoped></style>
