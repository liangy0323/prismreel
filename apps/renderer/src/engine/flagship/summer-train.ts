import { trainCabin } from './train-cabin';
import { summerField, summerMountains, summerSky, summerVillage } from './train-landscape';
import type { FlagshipRenderer, FlagshipRenderParams, RenderAudioFrame } from '@/types';

/**
 * 窗外的远山、村落、稻田与近草分别按绝对时间平移，窗框和桌面留在车厢坐标系。
 * 仅在画幅或相应颜色变化时重画静态层，避免实时播放期间反复绘制云簇和树冠。
 */
export class SummerTrainRenderer implements FlagshipRenderer {
  public readonly sceneId = 'summer-train';
  private readonly ctx: CanvasRenderingContext2D;
  private readonly mountains = summerMountains();
  private readonly village = summerVillage();
  private readonly grass = summerField('', true);
  private sky?: HTMLCanvasElement;
  private field?: HTMLCanvasElement;
  private cabin?: HTMLCanvasElement;
  private skyBlue = '';
  private meadow = '';
  private shade = '';
  private disposed = false;
  public constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('无法创建列车画布');
    this.ctx = ctx;
  }

  public get isSupported(): boolean {
    return !this.disposed && !this.ctx.isContextLost();
  }

  private scroll(layer: HTMLCanvasElement, w: number, y: number, offset: number): void {
    const step = layer.width;
    const start = -(((offset % step) + step) % step);
    for (let x = start; x < w; x += step) this.ctx.drawImage(layer, x, y, step + 0.5, layer.height);
  }

  private wires(t: number, w: number): void {
    const c = this.ctx,
      span = 1970;
    c.strokeStyle = '#1d3c55ad';
    c.lineWidth = 2;
    for (let x = 566 - ((t * 414) % span); x < w + span; x += span) {
      for (const y of [82, 101, 163]) {
        c.beginPath();
        c.moveTo(x - span, y);
        c.quadraticCurveTo(x - span * 0.5, y + 94, x, y);
        c.stroke();
      }
      if (x < -65 || x > w + 65) continue;
      c.fillStyle = '#334c58';
      c.fillRect(x - 7, 54, 15, 597);
      c.fillStyle = '#a3aea1';
      c.fillRect(x + 4, 54, 4, 597);
      for (const y of [91, 166]) {
        c.fillStyle = '#2b4956';
        c.fillRect(x - 52, y, 104, 7);
        for (const dx of [-44, -24, 20, 41]) {
          c.fillRect(x + dx, y - 16, 4, 16);
          c.fillStyle = '#486a77';
          c.fillRect(x + dx - 3, y - 16, 10, 8);
          c.fillStyle = '#e4e7cd';
          c.fillRect(x + dx - 3, y - 16, 10, 2);
          c.fillStyle = '#263d4b';
        }
        c.beginPath();
        c.moveTo(x - 43, y);
        c.lineTo(x, y + 48);
        c.lineTo(x + 42, y);
        c.stroke();
      }
      c.fillRect(x - 9, 276, 20, 36);
      c.fillStyle = '#fecc59';
      c.fillRect(x - 9, 291, 20, 6);
    }
  }

  private curtain(t: number, w: number, energy: number): void {
    const c = this.ctx;
    c.save();
    c.translate(w * 0.065 + 3, 0);
    c.scale(Math.min(0.83, w / 1760), 1);
    for (let i = 6; i >= 0; i--) {
      const phase = t * 1.44 - i * 0.48,
        corner = 92 + i * 28 + Math.sin(phase) * (29 + energy * 10);
      const x = 38 + i * 37;
      const path = new Path2D();
      path.moveTo(x, 0);
      path.bezierCurveTo(x + 7, 178, x * 0.41, 319, x * 0.428, 429);
      path.bezierCurveTo(x * 0.4, 504, corner - 61, 500 + 45 * Math.sin(phase), corner, 597 + 27 * Math.sin(phase));
      path.quadraticCurveTo(corner - 60, 656, 32 + i * 15, 626);
      path.lineTo(0, 656);
      path.lineTo(0, 0);
      path.closePath();
      const g = c.createLinearGradient(x * 0.15, 0, x, 0);
      g.addColorStop(0, '#32475f');
      g.addColorStop(0.48, '#f8e9cf');
      g.addColorStop(0.82, '#9eabb6');
      g.addColorStop(1, '#fff7de');
      c.globalAlpha = 0.82;
      c.fillStyle = g;
      c.fill(path);
      c.strokeStyle = '#fffbe7';
      c.lineWidth = 2;
      c.stroke(path);
      c.globalAlpha = 0.52;
      c.strokeStyle = '#f8d482';
      c.save();
      c.translate(-6, 0);
      c.stroke(path);
      c.restore();
    }
    c.globalAlpha = 1;
    c.fillStyle = '#a24833';
    c.fillRect(0, 410, 121, 24);
    c.fillStyle = '#ffd181';
    c.fillRect(0, 413, 111, 4);
    c.fillRect(115, 410, 5, 25);
    c.restore();
  }

  public renderAt(
    timeSec: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number
  ): void {
    if (!this.isSupported) return;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const w = Math.ceil((900 * width) / height),
      c = this.ctx,
      t = timeSec * state.speed;
    const { bg, c1, c2, accent } = state.palette;
    if (!this.sky || this.skyBlue !== c1) {
      this.sky = summerSky(c1);
      this.skyBlue = c1;
    }
    if (!this.field || this.meadow !== c2) {
      this.field = summerField(c2, false);
      this.meadow = c2;
    }
    if (!this.cabin || this.shade !== bg || this.cabin.width !== w) {
      this.cabin = trainCabin(w, bg);
      this.shade = bg;
    }
    const beat = audio.beat * state.intensity,
      energy = audio.mid * state.intensity;
    c.save();
    c.scale(width / w, height / 900);
    c.translate(w / 2, 450);
    c.scale(1.018, 1.018);
    c.translate(-w / 2, -450 + Math.sin(t * 9) * 1.2 + beat * 2);
    c.save();
    c.translate(0, Math.sin(t * 7.26) * 1.4 + audio.bass * state.intensity * 3);
    c.drawImage(this.sky, (w - this.sky.width) * 0.5 + Math.max(0, 980 - w) * 0.39 + 65 * Math.sin(t * 0.046), 0);
    c.strokeStyle = '#234d67';
    c.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const x = w * 0.66 + i * 31 - 53 * Math.sin(t * 0.18 + i * 0.61),
        y = 262 - 10 * i + 11 * Math.sin(t * 0.73 + i);
      const flap = Math.sin(t * 6 + i) * 4 - 2;
      c.beginPath();
      c.moveTo(x - 10, y + flap);
      c.quadraticCurveTo(x - 3, y - 4, x, y + 1);
      c.quadraticCurveTo(x + 2, y - 4, x + 9, y + flap);
      c.stroke();
    }
    this.scroll(this.mountains, w, 0, t * 9);
    this.scroll(this.village, w, 404, t * 46);
    this.scroll(this.field, w, 518, t * 189);
    this.scroll(this.grass, w, 557, t * 684);
    this.wires(t, w);
    c.restore();
    c.fillStyle = '#fffad41c';
    for (const [x, span] of [
      [0.23, 0.11],
      [0.36, 0.018],
      [0.81, 0.064],
    ] as const) {
      c.beginPath();
      c.moveTo(w * x, 0);
      c.lineTo(w * (x + span), 0);
      c.lineTo(w * (x + span) - 195, 680);
      c.lineTo(w * x - 195, 680);
      c.fill();
    }
    this.curtain(t, w, energy);
    c.drawImage(this.cabin, 0, 0);
    // 车窗外的投影掠过桌面，鼓点带动车体，旋律和泛音点亮浮尘。
    const sx = ((((566 - t * 414 + 120) % 1970) + 1970) % 1970) - 120;
    c.fillStyle = '#35244841';
    c.beginPath();
    c.moveTo(sx, 658);
    c.lineTo(sx + 32, 658);
    c.lineTo(sx - 78, 900);
    c.lineTo(sx - 126, 900);
    c.fill();
    const light = c.createRadialGradient(w * 0.64, 660, 0, w * 0.64, 660, 405);
    light.addColorStop(0, accent);
    light.addColorStop(1, accent + '00');
    c.globalCompositeOperation = 'screen';
    c.globalAlpha = 0.18 + energy * 0.16;
    c.fillStyle = light;
    c.fillRect(0, 210, w, 690);
    c.fillStyle = '#fff7c7';
    for (let i = 0; i < 57; i++) {
      const x = ((i * 327.6) % w) + 17 * Math.sin(t * 0.75 + i),
        y = 853 - ((i * 83 + t * (11 + (i % 16))) % 564);
      c.globalAlpha = Math.min(
        1,
        (0.31 + 0.24 * Math.cos(i + t * 1.5) + audio.high * state.intensity * 0.42) *
          Math.sin(((853 - y) / 564) * Math.PI)
      );
      c.beginPath();
      c.arc(x, y, 0.7 + (i % 4) * 0.64, 0, 7);
      c.fill();
    }
    // 为统一的辉光阶段预留纸面及白云高光，关闭后期时还原原画亮度。
    if (state.postFx.enabled) {
      c.globalCompositeOperation = 'source-over';
      c.fillStyle = '#101b3b';
      c.globalAlpha = 0.147;
      c.fillRect(0, 0, w, 900);
    }
    if (state.exposure !== 0) {
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = Math.min(0.84, Math.abs(state.exposure) * 0.013);
      c.fillStyle = state.exposure > 0 ? '#fffbe7' : '#061125';
      c.fillRect(0, 0, w, 900);
    }
    c.restore();
  }

  public captureFrame(
    t: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number,
    mime = 'image/jpeg',
    quality = 0.92
  ): string | null {
    if (!this.isSupported) return null;
    this.renderAt(t, audio, state, width, height);
    return this.canvas.toDataURL(mime, quality);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const layer of [this.sky, this.mountains, this.village, this.field, this.grass, this.cabin, this.canvas]) {
      if (layer) {
        layer.width = 0;
        layer.height = 0;
      }
    }
  }
}
