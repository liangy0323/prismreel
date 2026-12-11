import type { Ref } from 'vue';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prismreel/shared';
import type { StageCompositionMetrics } from '@prismreel/shared';
import { toast } from '@/composables/use-toast';
import { computeSmartCoverPlacement, extractCoverPaletteFromImage } from '@/engine/cover/cover-composer';
import type { MusicCoverAnchor, MusicCoverCandidate, MusicCoverStyle, MusicStageParams } from '@/types';
import { toVisualScene } from '../domain/scene-reducer';

/**
 * 本地封面生命周期、调色与基于真实画布的智能择位。
 */
export const useMusicCover = (
  stageParams: Ref<MusicStageParams>,
  hasLyrics: () => boolean,
  sampleComposition: () => StageCompositionMetrics | null
) => {
  const isResolvingCover = ref(false);
  const coverStatusMessage = ref('');
  const coverCandidates = ref<MusicCoverCandidate[]>([]);
  let customCoverObjectUrl: string | null = null;

  let backgroundRequest = 0;

  onBeforeUnmount(() => {
    backgroundRequest += 1;
    customCoverObjectUrl = null;
  });

  /**
   * 将已解码的本地图片接入 WebGL 原图镜头通道。
   */
  const handleUploadBackgroundImage = async (file: File): Promise<void> => {
    const request = ++backgroundRequest;
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      if (request !== backgroundRequest) {
        URL.revokeObjectURL(url);
        return;
      }
      stageParams.value = {
        ...stageParams.value,
        shaderId: 'image-backdrop',
        backgroundImage: {
          ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
          url,
          assetId: crypto.randomUUID(),
          fileName: file.name,
          width: image.naturalWidth,
          height: image.naturalHeight,
        },
      };
    } catch {
      URL.revokeObjectURL(url);
      if (request === backgroundRequest) toast.error('无法读取所选背景图片。');
    }
  };

  /**
   * 使用真实 3×3 舞台亮度和歌词位置计算封面落点。
   */
  const handleRecomputeCoverPlacement = (): void => {
    const stage = stageParams.value;
    if (!stage.cover.dataUrl) {
      coverStatusMessage.value = '请先上传本地封面。';
      return;
    }
    const { style, placement } = computeSmartCoverPlacement(toVisualScene(stage), hasLyrics(), sampleComposition());
    stageParams.value = {
      ...stage,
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

  const handleEnableSmartCover = (): void => {
    const candidate = coverCandidates.value[0];
    if (!stageParams.value.cover.dataUrl && candidate) handleSelectCoverCandidate(candidate);
    handleRecomputeCoverPlacement();
  };

  const handleDisableCover = (): void => {
    stageParams.value = { ...stageParams.value, cover: { ...stageParams.value.cover, enabled: false } };
    coverStatusMessage.value = '';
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

  const handleSelectCoverCandidate = (candidate: MusicCoverCandidate): void => {
    stageParams.value = {
      ...stageParams.value,
      cover: {
        ...stageParams.value.cover,
        enabled: true,
        source: candidate.source,
        dataUrl: candidate.dataUrl,
        title: candidate.title,
        attribution: candidate.attribution,
        extractedPalette: { ...candidate.palette },
      },
    };
    coverStatusMessage.value = `已切换为「${candidate.title}」`;
  };

  const handleSearchCover = (): void => {
    coverStatusMessage.value = '当前可上传本地图像进行封面预览。';
  };

  const handleUploadCustomCover = (file: File): void => {
    const objectUrl = URL.createObjectURL(file);
    customCoverObjectUrl = objectUrl;
    const customCandidate: MusicCoverCandidate = {
      id: `custom-${Date.now()}`,
      title: file.name,
      source: 'custom',
      dataUrl: objectUrl,
      attribution: `本地图片 · ${file.name}`,
      palette: { ...stageParams.value.palette },
    };
    const image = new Image();
    image.src = objectUrl;
    isResolvingCover.value = true;
    void image.decode().then(
      () => {
        if (customCoverObjectUrl !== objectUrl) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        const palette = extractCoverPaletteFromImage(image) ?? customCandidate.palette;
        const candidate = { ...customCandidate, palette };
        coverCandidates.value = [candidate];
        handleSelectCoverCandidate(candidate);
        isResolvingCover.value = false;
      },
      () => {
        URL.revokeObjectURL(objectUrl);
        if (customCoverObjectUrl === objectUrl) {
          coverStatusMessage.value = '无法解码本地封面。';
          isResolvingCover.value = false;
        }
      }
    );
  };

  const handleApplyCoverPalette = (): void => {
    stageParams.value = {
      ...stageParams.value,
      palette: { ...stageParams.value.cover.extractedPalette },
    };
    toast.success('已从智能封面吸取主色调并同步至舞台');
  };

  return {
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
