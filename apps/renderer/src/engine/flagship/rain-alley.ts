import alleyUrl from '@/assets/images/stages/rain-alley-backdrop.webp';
import { decodeImageUrl } from '@/utils';
import type { FlagshipConstructor, FlagshipRenderer, FlagshipRenderParams, RenderAudioFrame } from '@/types';

const widthPx = 1672;
const heightPx = 941;
const period = 16;
const tau = Math.PI * 2;

/**
 * 按固定种子在巷道的远、中、近景分布雨滴。落点和触地时刻决定雨丝与涟漪，
 * 拖动播放进度时无需重放之前的帧。
 */
const createRain = () => {
  let seed = 22317;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return [
    { count: 6500, near: 0, range: 0.34, opacity: 0.18, weight: 0.87 },
    { count: 3100, near: 0.22, range: 0.68, opacity: 0.29, weight: 1.25 },
    { count: 750, near: 0.83, range: 0.27, opacity: 0.125, weight: 2.35 },
  ].map(({ count, near, range, opacity, weight }) => {
    const drops = Array.from({ length: count }, () => {
      const depth = near + random() * range;
      const y = 545 + depth * 386;
      const x = 938 + (random() - 0.5) * (395 + 1200 * depth);
      const velocity = (645 + depth * 1360) * (0.84 + 0.32 * random());
      return {
        x,
        y,
        vertical: velocity,
        wind: 0.061 + 0.033 * random(),
        at: random() * period,
        length: velocity * (0.013 + 0.013 * random()),
        splash: random() < 0.35 && x > 675 - depth * 86 && x < 1140 + depth * 284,
        radius: 7 + depth * (12 + 19 * random()),
        flatten: 0.075 + 0.126 * depth,
        warm: x < 808 || x > 1050,
      };
    });
    return { drops, opacity, weight };
  });
};

/**
 * 灯光在原图位置呼吸，湿石板上的对应光带随之明暗变化。
 */
const lights = [
  [247, 139, 194, 259],
  [548, 309, 83, 116],
  [744, 370, 48, 52],
  [796, 245, 51, 54],
  [1066, 139, 70, 80],
  [1123, 363, 46, 59],
] as const;

class RainAlleyRenderer implements FlagshipRenderer {
  readonly sceneId = 'rain-alley';
  private readonly ctx;
  private readonly rain = createRain();
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly alley: HTMLImageElement
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: false });
  }
  get isSupported() {
    return !!this.ctx && !this.disposed;
  }

  renderAt(time: number, audio: RenderAudioFrame, state: FlagshipRenderParams, width: number, height: number) {
    const c = this.ctx;
    if (!c || this.disposed) return;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const scale = Math.max(width / widthPx, height / heightPx);
    const left = Math.max(0, Math.min(widthPx - width / scale, widthPx * 0.57 - (width / scale) * 0.5));
    const right = left + width / scale;
    const t = (time * state.speed) % period,
      phase = (t * tau) / period;
    const impact = Math.min(1, (audio.mid * 0.32 + audio.high * 0.52 + audio.bass * 0.24) * state.intensity);
    const density = Math.min(1.7, 0.75 + state.intensity * 0.25 + impact * 0.28);
    const { c1, c2, accent } = state.palette;
    c.save();
    c.setTransform(scale, 0, 0, scale, -left * scale, 0);
    c.drawImage(this.alley, 0, 0, widthPx, heightPx);
    c.save();

    // 从巷口沿湿路面拓宽折射区域，越靠近镜头，灯影在水中的偏移越明显。
    const sx = this.alley.naturalWidth / widthPx;
    const sy = this.alley.naturalHeight / heightPx;
    for (let y = 545; y < heightPx; y += 3) {
      const d = (y - 545) / (heightPx - 545);
      const x = 716 - 84 * d;
      const w = 419 + 215 * d;
      const dx = (0.7 + d * 5.9) * (Math.sin(y * 0.49 + 3 * phase) + 0.56 * Math.cos(y * 0.18 - 5 * phase));
      c.globalAlpha = 0.43 * Math.min(1, d * 5);
      c.drawImage(this.alley, x * sx, y * sy, w * sx, 3 * sy, x + dx, y, w, 3);
    }

    c.globalCompositeOperation = 'screen';
    const halo = (x: number, y: number, w: number, h: number, color: string, alpha: number) => {
      if (x + w < left || x - w > right) return;
      c.save();
      c.translate(x, y);
      c.scale(w, h);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, color);
      g.addColorStop(1, color + '00');
      c.globalAlpha = alpha;
      c.fillStyle = g;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
    };
    lights.forEach(([x, y, w, h], i) => {
      const l = 0.086 + 0.034 * Math.sin(phase * (2 + i) + i) + 0.017 * Math.sin(11 * phase + i * 3.3) + impact * 0.066;
      halo(x, y, w, h, c2, l);
      if (x > 690) halo(x, 743, w * 0.61, 251, c2, l * 0.71);
    });
    halo(866, 314, 161, 197, c1, 0.11 + 0.029 * Math.sin(2 * phase) + impact * 0.05);
    halo(862, 723, 54, 225, c1, 0.065 + 0.025 * Math.sin(2 * phase));

    // 逆光雨丝触地后分裂成水珠，远处的雨环更扁平。
    c.lineCap = 'round';
    for (const { drops, weight, opacity } of this.rain) {
      c.beginPath();
      for (const drop of drops) {
        if (drop.x < left - 132 || drop.x > right + 35) continue;
        const age = ((t - drop.at + period + 2) % period) - 2;
        if (age >= 0) continue;
        const dy = -age * drop.vertical;
        const y = drop.y - dy;
        if (y < 0) continue;
        const wind = drop.wind + 0.014 * Math.sin(2 * phase + drop.x * 0.004);
        const x = drop.x + dy * wind;
        c.moveTo(x, y);
        c.lineTo(x + wind * drop.length, y - drop.length);
      }
      c.strokeStyle = '#ccedff';
      c.lineWidth = weight;
      c.globalAlpha = opacity * density;
      c.stroke();
      for (const drop of drops) {
        if (!drop.splash || drop.x < left - 42 || drop.x > right + 42) continue;
        const age = (t - drop.at + period) % period;
        const life = 0.67;
        if (age >= life) continue;
        const u = age / life;
        const { x, y, radius, flatten } = drop;
        const color = drop.warm ? accent : '#a2edff';
        c.strokeStyle = color;
        c.lineWidth = 1.25;
        if (age < 0.145) {
          const f = age / 0.145;
          const high = radius * 0.42 * 4 * f * (1 - f);
          c.globalAlpha = 0.59 * density * (1 - f);
          c.beginPath();
          for (const sign of [-1, 1]) {
            const off = sign * f * radius * 0.53;
            c.moveTo(x + off, y - high);
            c.lineTo(x + off * 0.88, y - high + 2.2 * (1 - f));
          }
          c.stroke();
        }
        const r = radius * Math.sqrt(u);
        c.globalAlpha = 0.38 * density * (1 - u) ** 2;
        c.beginPath();
        c.ellipse(x, y, r, r * flatten, 0, 0.16, 3.02);
        c.stroke();
        c.globalAlpha *= 0.6;
        c.beginPath();
        c.ellipse(x, y, r, r * flatten, 0, 3.36, 6.14);
        c.stroke();
      }
    }
    c.restore();
    if (state.exposure !== 0) {
      c.fillStyle = state.exposure > 0 ? '#ffffff' : state.palette.bg;
      c.globalAlpha = 1 - 2 ** (-0.024 * Math.abs(state.exposure));
      c.fillRect(0, 0, widthPx, heightPx);
    }
    c.restore();
  }
  captureFrame(
    time: number,
    audio: RenderAudioFrame,
    state: FlagshipRenderParams,
    width: number,
    height: number,
    mime = 'image/jpeg',
    quality = 0.94
  ) {
    if (!this.isSupported) return null;
    this.renderAt(time, audio, state, width, height);
    return this.canvas.toDataURL(mime, quality);
  }
  dispose() {
    this.disposed = true;
    this.canvas.width = this.canvas.height = 0;
  }
}

/**
 * 先解码原画，宿主准备结束后可立即绘制任意时刻。
 */
export const loadRainAlleyRenderer = async (): Promise<FlagshipConstructor> => {
  const alley = await decodeImageUrl(alleyUrl);
  return class extends RainAlleyRenderer {
    constructor(canvas: HTMLCanvasElement) {
      super(canvas, alley);
    }
  };
};
