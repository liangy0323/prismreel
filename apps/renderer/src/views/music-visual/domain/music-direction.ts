import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, parseMusicEditPlan } from '@prismreel/shared';
import type { MusicDirection, MusicImageBinding, MusicStageParams } from '@/types';

/**
 * 规划请求不可用时只从本轮已导入的素材构造保守操作。空舞台的唯一自动图片可以作为底图，
 * 有画面时只接受用户明确指定的背景或重试时仍在使用的原图。不复制被拒绝的任何模型参数。
 */
export const recoverImageDirection = (
  base: MusicStageParams,
  images: readonly MusicImageBinding[],
  generateOverlay: boolean,
  regenerate: boolean
): MusicDirection | undefined => {
  const pinned = images.findIndex(({ role }) => role === 'background');
  const empty = !base.shaderId && !base.backgroundImage;
  const same = regenerate && base.shaderId === 'image-backdrop' && base.backgroundImage?.assetId === images[0]?.assetId;
  const single = images.length === 1 && images[0]?.role === 'auto' && (empty || same);
  if (pinned < 0 && !single) return;
  const photos = images.map((_, index) => (single || index === pinned ? 'background' : 'reference'));
  return compileMusicDirection({ visual: generateOverlay ? 'overlay' : 'image', photos }, base, images);
};

/**
 * 只根据实际素材、场景与结构化计划确定写入范围。模型不能提交文件路径、资产标识或任意工具名。
 */
export const compileMusicDirection = (
  raw: unknown,
  base: MusicStageParams,
  images: readonly MusicImageBinding[],
  previousImage?: MusicImageBinding
): MusicDirection => {
  const plan = parseMusicEditPlan(raw);
  if (!plan) throw new Error('未能解析本轮编辑目标，已保留当前画面。可以点击「重新生成」重试。');
  if (plan.visual === 'clarify') {
    throw new Error(
      images.length > 1
        ? '请在要使用的图片旁选择「背景」，其余图片可设为「参考」。'
        : '还不能确定修改对象。请说明要改的是背景图片、光效、镜头还是文字。'
    );
  }
  if (plan.visual === 'answer') return { plan, local: false };
  const pinned = images.find(({ role }) => role === 'background');
  // 模型已选择图片操作且没有其他候选底图时，附件顺序就是唯一的绑定依据。
  if (
    !plan.photos.length &&
    images.length === 1 &&
    images[0]?.role === 'auto' &&
    (!base.backgroundImage || base.backgroundImage.assetId === images[0].assetId)
  ) {
    if (
      plan.visual === 'image' ||
      plan.visual === 'overlay' ||
      (!base.shaderId && (plan.visual === 'shader' || plan.visual === 'original'))
    )
      plan.photos = ['background'];
  }
  if (
    plan.photos.length > images.length ||
    (!pinned && images.some(({ role }, i) => role === 'auto' && !plan.photos[i]))
  ) {
    throw new Error('已保留所选图片。请说明图片用途，哪张用作背景，哪些仅供参考。');
  }
  plan.photos = images.map(({ role }, i) => (role !== 'auto' ? role : pinned ? 'reference' : plan.photos[i]!));
  const selected = images.filter((_, i) => plan.photos[i] === 'background');
  if (selected.length > 1) throw new Error('一次只能绑定一张背景图片。');
  const image = base.backgroundImage;
  const active = base.shaderId === 'image-backdrop' && !!image;
  const preserve = !!selected.length || (active && !plan.replace);
  if (preserve) {
    if (plan.visual === 'shader' || plan.visual === 'original') plan.visual = 'overlay';
    if (plan.visual === 'scene-3d' || plan.visual === 'preset')
      throw new Error('切换场景会替换当前图片背景。请明确要保留图片还是切换整个舞台。');
    if (selected.length && plan.visual === 'keep') plan.visual = 'image';
    plan.replace = false;
  }
  if (plan.visual === 'keep' && !plan.tools.length && !plan.aspectRatio)
    throw new Error('本轮没有确定需要调整的参数，已保留当前画面。');

  const local = (plan.visual === 'image' || plan.visual === 'keep') && !plan.tools.length;
  if (plan.visual !== 'image' && plan.visual !== 'overlay') return { plan, local };
  // 没有新附件和在用底图时，只有明确的图片操作能复用最近一次唯一的自动用途素材。
  const prior = !images.length && previousImage?.role === 'auto' ? previousImage : undefined;
  const assetId = selected[0]?.assetId ?? image?.assetId ?? prior?.assetId;
  if (!assetId) throw new Error('请先指定一张背景图片，参考图不会自动用作背景。');
  const current = active && image?.assetId === assetId ? image : undefined;
  const { scaleBy, ...frame } = plan.frame ?? {};
  const zoom =
    scaleBy === undefined
      ? (frame.zoom ?? (frame.fitMode ? 1 : (current?.zoom ?? 1)))
      : Math.round((current?.zoom ?? 1) * scaleBy * 1000) / 1000;
  if (zoom < 0.25 || zoom > 3) throw new Error('图片缩放超出 25% 到 300% 的范围，已保留原构图。');
  if (plan.visual === 'overlay' && frame.overlayOpacity === 0)
    throw new Error('新增光效与关闭光效不能同时执行，请选择要保留的效果。');
  const restore = !active && base.shaderId === 'custom' && base.customFragmentShader && image?.assetId === assetId;
  const background = {
    ...(!current ? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS : {}),
    ...(restore ? { overlayOpacity: image?.overlayOpacity ?? 0.28 } : {}),
    ...frame,
    fitMode: zoom < 1 ? ('contain' as const) : (frame.fitMode ?? current?.fitMode ?? 'contain'),
    zoom,
    assetId,
  };
  // 将相对缩放一次性解析为绝对值，后续每轮修复复用结果。
  plan.frame = { ...frame, fitMode: background.fitMode, zoom };
  return { plan, background, local };
};

/**
 * 构图校验通过后仍需检查实际合并结果。素材切换期间不能把旧图的参数或光效写到新图上。
 */
export const imageBindingChanged = (
  base: MusicStageParams,
  live: MusicStageParams,
  direction: MusicDirection
): boolean =>
  Boolean(
    direction.background &&
    (base.backgroundImage?.assetId !== live.backgroundImage?.assetId || base.shaderId !== live.shaderId)
  );

/**
 * 使用通过校验且合并手调后的参数生成回执，避免把模型的计划表述为已生效结果。
 */
export const describeImageStage = (stage: MusicStageParams): string => {
  const image = stage.backgroundImage;
  if (!image || stage.shaderId !== 'image-backdrop') return '当前舞台没有启用图片背景。';
  const mode = image.fitMode === 'cover' ? '铺满裁切' : image.zoom > 1 ? '局部放大' : '完整显示';
  const overlay =
    image.overlayOpacity && stage.customFragmentShader
      ? '，光效叠加强度 ' + Math.round(image.overlayOpacity * 100) + '%'
      : '，未叠加自定义光效';
  return '图片背景为' + mode + '，缩放 ' + Math.round(image.zoom * 100) + '%' + overlay + '。';
};
