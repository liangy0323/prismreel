import type { Ref } from 'vue';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prismreel/shared';
import type { MusicAssetAttribution, StageCompositionMetrics } from '@prismreel/shared';
import { toast } from '@/composables';
import { computeSmartCoverPlacement, extractCoverPaletteFromImage } from '@/engine/cover/cover-composer';
import type {
  MusicCoverAnchor,
  MusicCoverCandidate,
  MusicCoverStyle,
  MusicStageParams,
  MusicCoverController,
} from '@/types';
import { getElectronApi } from '@/utils';
import { useMusicAssets } from './use-music-assets';
import { toVisualScene } from '../domain/scene-reducer';

/**
 * 本地封面生命周期、调色与基于真实画布的智能择位。
 */
export const useMusicCover = (
  projectId: string,
  getAudioId: () => Promise<string | undefined>,
  stageParams: Ref<MusicStageParams>,
  hasLyrics: () => boolean,
  sampleComposition: () => Promise<StageCompositionMetrics | null>,
  getDuration = () => 0
): MusicCoverController => {
  const isResolvingCover = ref(false);
  const coverStatusMessage = ref('');
  const coverCandidates = ref<MusicCoverCandidate[]>([]);
  const assets = useMusicAssets(projectId, stageParams);
  let coverRequest = 0;

  let backgroundRequest = 0;

  const cancelCoverLookup = () => {
    coverRequest += 1;
    isResolvingCover.value = false;
    coverCandidates.value = [];
    coverStatusMessage.value = '';
  };

  onBeforeUnmount(() => {
    backgroundRequest += 1;
    coverRequest += 1;
  });

  /**
   * 将已解码的本地图片接入 WebGL 原图镜头通道。
   */
  const handleUploadBackgroundImage = async (file: File): Promise<void> => {
    const request = ++backgroundRequest;
    try {
      const { summary, image } = await assets.importFile(file);
      if (request !== backgroundRequest) return;
      stageParams.value = {
        ...stageParams.value,
        shaderId: 'image-backdrop',
        backgroundImage: { ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, ...summary, url: image.src },
      };
    } catch {
      if (request === backgroundRequest) toast.error('无法导入所选背景图片。');
    }
  };

  /**
   * 使用真实 3×3 舞台亮度和歌词位置计算封面落点。
   */
  const handleRecomputeCoverPlacement = async (): Promise<void> => {
    const stage = stageParams.value;
    if (!stage.cover.dataUrl) {
      coverStatusMessage.value = '请先上传本地封面。';
      return;
    }
    if (!stage.shaderId) {
      coverStatusMessage.value = '生成画面后可计算封面落点。';
      return;
    }
    const request = coverRequest;
    const metrics = await sampleComposition().catch(() => null);
    if (
      request !== coverRequest ||
      stageParams.value.cover !== stage.cover ||
      stageParams.value.shaderId !== stage.shaderId
    )
      return;
    const { style, placement } = computeSmartCoverPlacement(toVisualScene(stageParams.value), hasLyrics(), metrics);
    stageParams.value = {
      ...stageParams.value,
      cover: {
        ...stage.cover,
        enabled: true,
        placementMode: 'auto-ai',
        style,
        anchor: placement.anchor,
        scale: placement.scale,
        position: { xRatio: placement.xRatio, yRatio: placement.yRatio },
        reason: placement.reason ?? '',
      },
    };
    coverStatusMessage.value = '已更新封面落点';
  };

  const handleEnableSmartCover = async (): Promise<void> => {
    if (stageParams.value.cover.dataUrl) await handleRecomputeCoverPlacement();
    else await queryCovers();
  };

  const handleDisableCover = (): void => {
    cancelCoverLookup();
    stageParams.value = { ...stageParams.value, cover: { ...stageParams.value.cover, enabled: false } };
  };

  const handleSelectCoverStyle = (style: MusicCoverStyle): void => {
    stageParams.value = {
      ...stageParams.value,
      cover: {
        ...stageParams.value.cover,
        style,
      },
    };
  };

  const handleSelectCoverAnchor = (anchor: MusicCoverAnchor): void => {
    stageParams.value = {
      ...stageParams.value,
      cover: {
        ...stageParams.value.cover,
        placementMode: 'manual',
        position: undefined,
        anchor,
        reason: '已由手动锚点锁定落位，可随时点击「AI 重选位置」恢复自动避让',
      },
    };
  };

  const handleUpdateCoverScale = (scale: number): void => {
    stageParams.value = {
      ...stageParams.value,
      cover: {
        ...stageParams.value.cover,
        scale,
      },
    };
  };

  const applyCover = async (file: File, request: number, candidate?: MusicCoverCandidate): Promise<void> => {
    const { image, summary } = await assets.importFile(file, candidate?.licenseAttribution);
    if (request !== coverRequest) return;
    const palette = extractCoverPaletteFromImage(image) ?? stageParams.value.palette;
    stageParams.value = {
      ...stageParams.value,
      cover: {
        ...stageParams.value.cover,
        enabled: true,
        candidateId: candidate?.id,
        source: candidate?.source ?? 'custom',
        assetId: summary.assetId,
        dataUrl: image.src,
        title: candidate?.title ?? file.name,
        attribution: candidate?.attribution,
        licenseAttribution: summary.attribution,
        extractedPalette: palette,
      },
    };
    coverStatusMessage.value = '已应用「' + stageParams.value.cover.title + '」';
  };
  const handleSelectCoverCandidate = async (candidate: MusicCoverCandidate, autoPlace = false): Promise<void> => {
    const request = ++coverRequest;
    isResolvingCover.value = true;
    try {
      const comma = candidate.dataUrl.indexOf(',');
      const mime = candidate.dataUrl.slice(5, comma).split(';')[0] ?? '';
      if (!['image/jpeg', 'image/webp', 'image/png'].includes(mime)) throw new Error('无效封面格式。');
      const binary = atob(candidate.dataUrl.slice(comma + 1));
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
      await applyCover(new File([bytes], 'cover.' + ext, { type: mime }), request, candidate);
      if (autoPlace && request === coverRequest) await handleRecomputeCoverPlacement();
    } catch {
      if (request === coverRequest) coverStatusMessage.value = '封面导入失败。';
    } finally {
      if (request === coverRequest) isResolvingCover.value = false;
    }
  };
  const queryCovers = async (query?: string): Promise<void> => {
    const api = getElectronApi()?.musicVisual;
    if (!api) {
      coverStatusMessage.value = '请在桌面应用中使用封面检索。';
      return;
    }
    const request = ++coverRequest;
    isResolvingCover.value = true;
    try {
      const audioId = query ? undefined : await getAudioId();
      if (request !== coverRequest) return;
      const { trackTitle, artist, palette } = stageParams.value;
      const result = query
        ? await api.searchCover({ query, trackTitle, artist })
        : await api.resolveCover({
            projectId,
            audioId,
            trackTitle,
            artist,
            durationSec: getDuration(),
            moodKeywords: stageParams.value.artist || trackTitle,
          });
      if (request !== coverRequest) return;
      const candidates = result.candidates.map((item) => {
        const source: MusicAssetAttribution['source'] =
          item.source === 'embedded' || item.source === 'sibling' ? 'local' : item.source;
        const licenseAttribution: MusicAssetAttribution = {
          source,
          title: item.title,
          creator: item.creator,
          license: item.license,
          sourcePageUrl: item.sourcePageUrl,
        };
        return { ...item, palette, licenseAttribution };
      });
      coverCandidates.value = candidates;
      coverStatusMessage.value = result.message;
      if (!query && candidates[0]) await handleSelectCoverCandidate(candidates[0], true);
    } catch {
      if (request === coverRequest) coverStatusMessage.value = '封面检索失败，请检查网络或上传本地图片。';
    } finally {
      if (request === coverRequest) isResolvingCover.value = false;
    }
  };
  const handleSearchCover = (query: string): Promise<void> => queryCovers(query);
  const handleUploadCustomCover = async (file: File): Promise<void> => {
    const request = ++coverRequest;
    isResolvingCover.value = true;
    try {
      await applyCover(file, request);
      if (request === coverRequest) await handleRecomputeCoverPlacement();
    } catch {
      if (request === coverRequest) toast.error('无法导入本地封面。');
    } finally {
      if (request === coverRequest) isResolvingCover.value = false;
    }
  };

  const handleApplyCoverPalette = (): void => {
    stageParams.value = {
      ...stageParams.value,
      palette: { ...stageParams.value.cover.extractedPalette },
    };
    toast.success('已从智能封面吸取主色调并同步至舞台');
  };

  const resolveBackgroundAsset = async (id: string) => {
    const summary = assets.summaries.value.find((item) => item.assetId === id);
    if (!summary) throw new Error('该图片不属于当前工程。');
    const image = await assets.resolve(id);
    return { ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, ...summary, url: image.src };
  };
  const resetTrackCover = () => {
    cancelCoverLookup();
    const current = stageParams.value;
    if (current.cover.source !== 'custom' && current.cover.assetId)
      stageParams.value = {
        ...current,
        cover: {
          ...current.cover,
          assetId: undefined,
          candidateId: undefined,
          enabled: false,
          dataUrl: '',
          source: 'custom',
          title: '',
          attribution: undefined,
          licenseAttribution: undefined,
        },
      };
  };
  return {
    resetTrackCover,
    importReference: assets.importReference,
    cancelCoverLookup,
    resolveBackgroundAsset,
    resolveImage: assets.resolve,
    assetSummaries: assets.summaries,
    coverCandidates,
    isResolvingCover,
    coverStatusMessage,
    handleUploadBackgroundImage,
    handleRecomputeCoverPlacement,
    handleEnableSmartCover,
    handleDisableCover,
    handleSelectCoverStyle,
    handleSelectCoverAnchor,
    handleUpdateCoverScale,
    handleSelectCoverCandidate,
    handleSearchCover,
    handleUploadCustomCover,
    handleApplyCoverPalette,
  };
};
