<template>
  <section class="about-panel" aria-labelledby="settings-about-title">
    <header class="about-panel__header">
      <h2 id="settings-about-title" class="about-panel__title">关于与更新</h2>
      <p class="about-panel__subtitle">
        开源本地优先更新机制，全程经主进程流式校验 SHA-256 完整性，更新过程保留所有本地项目与加密密钥。
      </p>
    </header>

    <div class="about-panel__brand-card">
      <div class="about-panel__brand-main">
        <img :src="prismreelLogo" alt="PrismReel" class="about-panel__logo" />
        <div class="about-panel__brand-meta">
          <div class="about-panel__brand-title-row">
            <strong class="about-panel__brand-name">PrismReel</strong>
            <span class="about-panel__pill u-tabular" v-if="runtimeInfo">v{{ runtimeInfo.version }}</span>
            <span class="about-panel__pill">{{ isDesktop ? installFlavor : '网页预览' }}</span>
          </div>
          <p class="about-panel__brand-desc">
            {{
              runtimeInfo
                ? 'Electron ' +
                  runtimeInfo.electronVersion +
                  ' · Chrome ' +
                  runtimeInfo.chromeVersion +
                  ' · Node ' +
                  runtimeInfo.nodeVersion
                : 'PrismReel'
            }}
          </p>
        </div>
      </div>

      <base-button variant="ghost" size="xs" :disabled="!isDesktop" @click="store.openReleasePage">
        <base-icon icon="Globe" :size="13" aria-hidden="true" />
        <span>Releases</span>
      </base-button>
    </div>

    <div class="about-panel__group">
      <h3 class="about-panel__group-title">版本更新</h3>

      <div class="about-panel__card">
        <div class="about-panel__card-head">
          <div class="about-panel__card-meta">
            <span class="about-panel__label">{{ statusHeadline }}</span>
            <span class="about-panel__badge">{{ statusBadge }}</span>
          </div>
          <span class="about-panel__checked-time u-tabular"
            >上次检查：{{
              snapshot?.lastCheckedAt ? new Date(snapshot.lastCheckedAt).toLocaleString() : '尚未检查'
            }}</span
          >
        </div>

        <p
          v-if="snapshot?.message"
          class="about-panel__row-desc"
          :class="{ 'about-panel__error': updateStatus === 'error' }"
        >
          {{ snapshot.message }}
        </p>
        <p v-if="lastInstallResult?.postInstallHint">{{ lastInstallResult.postInstallHint }}</p>
        <div v-if="lastInstallResult?.copyCommand">
          <code>{{ lastInstallResult.copyCommand }}</code
          ><base-button size="xs" variant="ghost" @click="handleCopyHint">{{ copyLabel }}</base-button>
        </div>
        <div
          v-if="release && (updateStatus === 'available' || updateStatus === 'downloading')"
          class="about-panel__release-box"
        >
          <div class="about-panel__release-head">
            <strong class="about-panel__release-version">PrismReel v{{ release.version }}</strong>
            <span class="about-panel__release-meta u-tabular">{{
              release.matchedAsset
                ? release.matchedAsset.fileName + ' · ' + formatMb(release.matchedAsset.size)
                : '当前平台暂无匹配安装包'
            }}</span>
          </div>
          <ul v-if="release.highlights.length" class="about-panel__highlights">
            <li v-for="line in release.highlights" :key="line">{{ line }}</li>
          </ul>
        </div>

        <div v-if="updateStatus === 'downloading'" class="about-panel__progress">
          <div class="about-panel__progress-track" role="progressbar" :aria-valuenow="downloadPercent">
            <div class="about-panel__progress-fill" :style="{ width: `${downloadPercent}%` }" />
          </div>
          <div class="about-panel__progress-meta u-tabular">
            <span
              >{{ formatMb(progress?.transferredBytes ?? 0) }} / {{ formatMb(progress?.totalBytes ?? 0) }}（{{
                downloadPercent
              }}%）</span
            >
            <span>{{ formatMb(progress?.bytesPerSecond ?? 0) }}/s</span>
          </div>
        </div>

        <div v-if="updateStatus === 'ready'" class="about-panel__verified-bar">
          <base-icon icon="ShieldCheck" :size="15" class="about-panel__verified-icon" aria-hidden="true" />
          <div class="about-panel__verified-meta">
            <span class="about-panel__verified-file">{{ snapshot?.downloadedFileName }}</span>
            <span class="about-panel__verified-hash"
              >SHA-256 已通过校验 · {{ snapshot?.downloadedSha256?.slice(0, 16) }}…</span
            >
          </div>
          <base-button variant="ghost" size="xs" @click="store.revealDownloaded">
            <base-icon icon="FolderOpen" :size="13" aria-hidden="true" />
            <span>定位文件</span>
          </base-button>
        </div>

        <div class="about-panel__actions">
          <base-button v-if="updateStatus === 'ready'" variant="primary" size="sm" @click="store.installUpdate">
            <base-icon icon="Rocket" :size="13" aria-hidden="true" />
            <span>重启并安装更新</span>
          </base-button>

          <base-button
            v-else-if="updateStatus === 'available' && release?.version !== preferences.skippedVersion"
            variant="primary"
            size="sm"
            :disabled="!release?.matchedAsset"
            @click="store.downloadUpdate"
          >
            <base-icon icon="Download" :size="13" aria-hidden="true" />
            <span>立即下载更新</span>
          </base-button>

          <base-button
            v-if="updateStatus === 'available' && release && release.version !== preferences.skippedVersion"
            variant="ghost"
            size="sm"
            :disabled="isBusy"
            @click="store.skipVersion"
          >
            跳过此版本
          </base-button>

          <base-button v-if="updateStatus === 'downloading'" variant="ghost" size="sm" @click="store.cancelDownload">
            <base-icon icon="X" :size="13" aria-hidden="true" />
            <span>取消下载</span>
          </base-button>

          <base-button
            v-if="updateStatus !== 'downloading'"
            variant="secondary"
            size="sm"
            :loading="updateStatus === 'checking'"
            :disabled="!isDesktop || isBusy"
            @click="store.checkForUpdates"
          >
            <base-icon v-if="updateStatus !== 'checking'" icon="RotateCw" :size="13" aria-hidden="true" />
            <span>{{ updateStatus === 'checking' ? '正在检查…' : '检查更新' }}</span>
          </base-button>
        </div>
      </div>
    </div>

    <div class="about-panel__group">
      <h3 class="about-panel__group-title">更新偏好与离线校验</h3>

      <div class="about-panel__row">
        <div class="about-panel__row-meta">
          <span class="about-panel__row-label">启动时自动检查更新</span>
          <span class="about-panel__row-desc">窗口显示 8 秒后静默检查并遵守 6 小时冷却周期，绝不拖慢冷启动。</span>
        </div>
        <base-switch
          v-model="autoCheck"
          :disabled="!isDesktop || isSavingPreferences"
          aria-label="启动时自动检查更新"
        />
      </div>

      <div class="about-panel__row">
        <div class="about-panel__row-meta">
          <span class="about-panel__row-label">接收预发布测试版（Pre-release）</span>
          <span class="about-panel__row-desc">抢先体验实验性着色器与新场景，日常创作建议保持关闭。</span>
        </div>
        <base-switch
          v-model="includePrerelease"
          :disabled="!isDesktop || isSavingPreferences"
          aria-label="接收预发布测试版"
        />
      </div>

      <div class="about-panel__row about-panel__row--stacked">
        <div class="about-panel__row-meta">
          <span class="about-panel__row-label">自定义 HTTPS 下载镜像前缀（可选）</span>
          <span class="about-panel__row-desc">留空直连 GitHub Releases，填入加速前缀时主进程仍强制校验 SHA-256。</span>
        </div>
        <div class="about-panel__input-group">
          <base-input
            v-model="mirrorDraft"
            type="url"
            size="sm"
            clearable
            placeholder="例如：https://mirror.example.com（留空直连）"
          />
          <base-button
            variant="secondary"
            size="sm"
            :disabled="!isDesktop || isSavingPreferences || mirrorDraft.trim() === (preferences.mirrorBaseUrl ?? '')"
            @click="savePreferences({ mirrorBaseUrl: mirrorDraft.trim() })"
          >
            保存
          </base-button>
        </div>
      </div>

      <div class="about-panel__row about-panel__row--stacked">
        <div class="about-panel__row-meta">
          <span class="about-panel__row-label">本地离线安装包 SHA-256 核验</span>
          <span class="about-panel__row-desc">粘贴官方 64 位哈希值后选择手动下载的安装包进行离线完整性校验。</span>
        </div>
        <div class="about-panel__input-group">
          <base-input v-model="expectedSha256Draft" size="sm" clearable placeholder="可选：粘贴官方 64 位 SHA-256" />
          <base-button
            variant="secondary"
            size="sm"
            :disabled="!isDesktop || isBusy"
            :loading="isVerifyingLocal"
            @click="verifyLocalFile(expectedSha256Draft)"
          >
            <base-icon icon="ShieldCheck" :size="13" aria-hidden="true" />
            <span>选择文件校验</span>
          </base-button>
        </div>
      </div>

      <div class="about-panel__row about-panel__row--last">
        <div class="about-panel__row-meta">
          <span class="about-panel__row-label">本地更新缓存</span>
          <span class="about-panel__row-desc u-tabular">当前占用 {{ formatMb(cacheBytes) }}</span>
        </div>
        <base-button
          variant="ghost"
          size="sm"
          :disabled="!isDesktop || isBusy || cacheBytes === 0"
          @click="handleClearCache"
        >
          <base-icon icon="Trash2" :size="13" aria-hidden="true" />
          <span>清理缓存</span>
        </base-button>
      </div>
    </div>
    <p
      v-if="actionError || actionNotice"
      role="status"
      class="about-panel__row-desc"
      :class="{ 'about-panel__error': !!actionError }"
    >
      {{ actionError || actionNotice }}
    </p>
  </section>
</template>

<script setup lang="ts">
import type { UpdateStatus } from '@prismreel/shared';
import prismreelLogo from '@/assets/images/prismreel.svg';
import { useUpdateStore } from '@/stores';
const store = useUpdateStore();
const {
  runtimeInfo,
  snapshot,
  lastInstallResult,
  preferences,
  cacheBytes,
  isBusy,
  isDesktop,
  isSavingPreferences,
  isVerifyingLocal,
  actionError,
  actionNotice,
} = storeToRefs(store);
const { clearCache: handleClearCache, savePreferences, verifyLocalFile } = store;
const mirrorDraft = ref(preferences.value.mirrorBaseUrl ?? '');
const expectedSha256Draft = ref('');
watch(
  () => preferences.value.mirrorBaseUrl,
  (next) => {
    mirrorDraft.value = next ?? '';
  }
);
const updateStatus = computed(() => snapshot.value?.status ?? 'idle');
const release = computed(() => snapshot.value?.release);
const progress = computed(() => snapshot.value?.progress);
const downloadPercent = computed(() => progress.value?.percent ?? 0);
const formatMb = (bytes: number): string => (bytes / 1024 ** 2).toFixed(1) + ' MB';
const captions: Record<UpdateStatus, string> = {
  idle: '尚未检查更新',
  checking: '正在检查新版本',
  'up-to-date': '当前已是最新版本',
  available: '有新版本',
  downloading: '下载中',
  verifying: '校验中',
  ready: 'SHA-256 已验证',
  installing: '安装中',
  error: '更新失败',
};
const statusBadge = computed(() => captions[updateStatus.value]);
const statusHeadline = computed(() =>
  !isDesktop.value
    ? '在桌面端管理应用更新'
    : updateStatus.value === 'available' && release.value
      ? '发现新版本 v' + release.value.version
      : statusBadge.value
);
const installFlavor = computed(
  () =>
    ({
      'win-nsis': 'Windows 安装版',
      'win-portable': 'Windows 免安装版',
      'mac-arm64': 'macOS Apple Silicon',
      'mac-x64': 'macOS Intel',
      linux: 'Linux',
      dev: '开发模式',
    })[snapshot.value?.installFlavor ?? 'dev']
);
const autoCheck = computed({
  get: () => preferences.value.autoCheck,
  set: (value: boolean) => {
    void store.savePreferences({ autoCheck: value });
  },
});
const includePrerelease = computed({
  get: () => preferences.value.includePrerelease,
  set: (value: boolean) => {
    void store.savePreferences({ includePrerelease: value });
  },
});
const handleCopyHint = async () => {
  try {
    if (lastInstallResult.value?.copyCommand) {
      await navigator.clipboard.writeText(lastInstallResult.value.copyCommand);
      copyLabel.value = '已复制';
    }
  } catch {
    copyLabel.value = '请手动复制';
  }
};
const copyLabel = ref('复制命令');
</script>

<style lang="scss" src="./about-panel.scss" scoped></style>
