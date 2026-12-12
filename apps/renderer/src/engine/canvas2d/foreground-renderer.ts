import type { MusicVisualScene } from '@prismreel/shared';
import type { EngineAudioFrame, ForegroundOverlayContext, ShaderTransitionSpec } from '@/types';
import { computeCameraTransform, resolvePostFxConfig } from '../webgl/post-fx';
import { computeTextLegibilityProtection } from './foreground-utils';
import { drawChannelWatermark } from './foreground-channel-watermark';
import { drawSpatialPanRail } from './foreground-spatial-pan-rail';
import { drawForegroundSubject } from './foreground-foreground-subject';
import { drawSmartCover } from './foreground-smart-cover';
import { drawTrackEditorial } from './foreground-track-editorial';
import { drawLyrics } from './foreground-lyrics';
import { drawProgressTrack } from './foreground-progress-track';

export { computeTextLegibilityProtection, resolveLyricScale } from './foreground-utils';

/**
 * 纯 TS HiDPI Canvas 2D 前景排版与单语同步歌词渲染器
 *
 * 严格遵循确定性 `renderAt(t)` 契约：所有文字、黑胶旋转角、声场光轨与三行景深歌词滚动
 * 均完全由 `(timeSec, audioFrame, scene, overlay)` 唯一决定，零帧间累加状态、零框架耦合。
 */
export class ForegroundCanvasRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private isDisposed = false;

  /**
   * 绑定透明前景画布并初始化 2D 上下文
   *
   * @param canvas 目标透明前景画布
   */
  public constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
  }

  /**
   * 返回当前 2D 渲染上下文是否可用
   */
  public get isSupported(): boolean {
    return this.ctx !== null && !this.isDisposed;
  }

  /**
   * 在指定逻辑尺寸与 HiDPI 倍率下确定性绘制单帧前景信息层
   *
   * @param timeSec 当前渲染时刻（秒）
   * @param audio 当前帧音频能量与声场采样
   * @param scene 当前场景视觉参数
   * @param overlay 曲目文案、频道印记、8D 开关与单语歌词快照
   * @param logicalWidth 画布逻辑宽度
   * @param logicalHeight 画布逻辑高度
   * @param pixelRatio 高分屏像素倍率（1~2）
   */
  public renderFrame(
    timeSec: number,
    audio: EngineAudioFrame,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    logicalWidth: number,
    logicalHeight: number,
    pixelRatio = 2,
    transition?: ShaderTransitionSpec | null
  ): boolean {
    const ctx = this.ctx;
    if (!ctx || this.isDisposed || logicalWidth <= 0 || logicalHeight <= 0) {
      return false;
    }

    const dpr = Math.min(Math.max(Number.isFinite(pixelRatio) ? pixelRatio : 1, 1), 2);
    const backingW = Math.max(1, Math.round(logicalWidth * dpr));
    const backingH = Math.max(1, Math.round(logicalHeight * dpr));
    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, logicalWidth, logicalHeight);

    const w = logicalWidth;
    const h = logicalHeight;
    const unit = Math.min(w, h);
    const isPortrait = scene.aspectRatio === '9:16';
    const isSquare = scene.aspectRatio === '1:1';
    // 竖屏启用抖音安全区时自动微左避让右侧 14% 交互图标栏，其余画幅居中构图
    const centerX = isPortrait && scene.safeAreaPreset === 'douyin' ? w * 0.455 : w * 0.5;
    const accent = scene.palette.accent || scene.palette.c2 || '#6ee7b7';
    const hasVisibleLyrics = scene.lyricStyle !== 'hidden' && overlay.lyrics.length > 0;
    const legibility = computeTextLegibilityProtection(scene, audio, transition);

    drawChannelWatermark(ctx, overlay.channelWatermark, w, h, unit, isPortrait);

    if (overlay.enable8D) {
      drawSpatialPanRail(ctx, centerX, h, unit, audio, accent, isPortrait);
    }

    // 虚拟电影镜头前景 3D 分层视差：与背景反向微移 + 强拍微呼吸，同时保持角标与底轨稳固锚定
    const postFx = resolvePostFxConfig(scene.postFx);
    const camera = computeCameraTransform(timeSec, audio, postFx);
    const parallaxScale = unit / 720;
    const hasFgParallax =
      Math.abs(camera.fgShiftX) > 0.01 || Math.abs(camera.fgShiftY) > 0.01 || Math.abs(camera.fgScale - 1) > 0.0002;

    if (hasFgParallax) {
      ctx.save();
      ctx.translate(w * 0.5 + camera.fgShiftX * parallaxScale, h * 0.5 + camera.fgShiftY * parallaxScale);
      ctx.scale(camera.fgScale, camera.fgScale);
      ctx.translate(-w * 0.5, -h * 0.5);
    }

    const titleY = drawForegroundSubject(
      ctx,
      scene,
      timeSec,
      audio,
      centerX,
      w,
      h,
      unit,
      accent,
      isPortrait,
      isSquare,
      hasVisibleLyrics,
      scene.cover?.enabled ? (overlay.coverImage ?? null) : null
    );

    if (scene.cover?.enabled && overlay.coverImage) {
      drawSmartCover(ctx, scene, overlay, timeSec, audio, w, h, unit, accent, isPortrait);
    }

    const compactTitle = [
      'vinyl-turntable-3d',
      'prism-wave-3d',
      'jiangnan-rain',
      'cassette-deck-3d',
      'dj-stage-3d',
      'moon-tide',
      'prism-aurora',
    ].includes(scene.shaderId);
    if (overlay.trackTitle.trim())
      drawTrackEditorial(
        ctx,
        scene,
        overlay,
        centerX,
        compactTitle ? h * 0.12 : titleY,
        w,
        compactTitle ? unit * 0.57 : unit,
        accent,
        isPortrait,
        legibility
      );

    if (hasVisibleLyrics) {
      drawLyrics(ctx, scene, overlay, timeSec, audio, centerX, w, h, unit, accent, isPortrait, legibility);
    }

    if (hasFgParallax) {
      ctx.restore();
    }

    drawProgressTrack(ctx, timeSec, audio, centerX, w, h, unit, accent, isPortrait, overlay.effectiveRate);

    ctx.restore();
    return true;
  }

  /**
   * 标记渲染器已销毁并清空画布
   */
  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    if (this.ctx) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }
}
