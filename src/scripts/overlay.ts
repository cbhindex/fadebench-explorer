// Nucleus outlines drawn on a canvas above the OpenSeadragon viewer.
// Contour files (FBC1, see src/pipeline/build_overlays.py) become one Path2D each, in ROI pixels;
// the canvas transform maps ROI pixels to screen pixels, so outlines follow every zoom and pan.
import OpenSeadragon from 'openseadragon';

export type Contours = { path: Path2D; n: number };

const cache = new Map<string, Promise<Contours>>();

function parse(buf: ArrayBuffer): Contours {
  const head = new Uint8Array(buf, 0, 4);
  if (String.fromCharCode(...head) !== 'FBC1') throw new Error('not an FBC1 contour file');
  const dv = new DataView(buf);
  const n = dv.getUint32(4, true);
  const m = dv.getUint32(8, true);
  const offsets = new Uint32Array(buf, 12, n + 1);
  const xy = new Int16Array(buf, 12 + 4 * (n + 1), 2 * m);
  const path = new Path2D();
  for (let i = 0; i < n; i++) {
    const a = offsets[i];
    const b = offsets[i + 1];
    path.moveTo(xy[2 * a], xy[2 * a + 1]);
    for (let j = a + 1; j < b; j++) path.lineTo(xy[2 * j], xy[2 * j + 1]);
    path.closePath();
  }
  return { path, n };
}

export function loadContours(base: string, roi: string, condition: string): Promise<Contours> {
  const key = `${roi}/${condition}`;
  let p = cache.get(key);
  if (!p) {
    p = fetch(`${base}overlay/${roi}/${condition}.bin`)
      .then((r) => {
        if (!r.ok) throw new Error(`contours ${key}: HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then(parse);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

type Side = { item: any | null; contours: Contours | null };

export class Overlay {
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private opacity = 0;
  private reveal = 1; // 0..1, scan-line position during the switch-on animation
  enabled = false;
  left: Side = { item: null, contours: null };
  right: Side = { item: null, contours: null };

  constructor(private canvas: HTMLCanvasElement, private curtainPx: () => number, private reduced: () => boolean) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.request();
  }

  request(): void {
    if (!this.raf) this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }

  private animate(ms: number, step: (t: number) => void): Promise<void> {
    return new Promise((resolve) => {
      if (this.reduced() || ms <= 0) {
        step(1);
        this.request();
        resolve();
        return;
      }
      const t0 = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / ms);
        step(t);
        this.draw();
        if (t < 1) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
  }

  async show(scan: boolean): Promise<void> {
    this.enabled = true;
    this.opacity = 1;
    if (scan) {
      this.reveal = 0;
      await this.animate(500, (t) => (this.reveal = t < 1 ? 1 - Math.pow(1 - t, 2) : 1));
    } else {
      this.reveal = 1;
      this.request();
    }
  }

  async hide(): Promise<void> {
    this.enabled = false;
    await this.animate(150, (t) => (this.opacity = 1 - t));
    this.opacity = 0;
    this.request();
  }

  private drawSide(side: Side, x0: number, x1: number, dpr: number): void {
    const { item, contours } = side;
    if (!item || !contours || x1 <= x0) return;
    const P = OpenSeadragon.Point;
    const p0 = item.imageToViewerElementCoordinates(new P(0, 0));
    const p1 = item.imageToViewerElementCoordinates(new P(1000, 0));
    const s = (p1.x - p0.x) / 1000; // screen pixels per ROI pixel
    if (!(s > 0)) return;
    const lw = Math.max(0.5, Math.min(1.6, s * 2.2));
    const halo = Math.max(0, Math.min(1, (s - 0.25) / 0.35)); // the dark halo fades out when zoomed out
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, x1 - x0, this.canvas.height);
    ctx.clip();
    ctx.setTransform(s * dpr, 0, 0, s * dpr, p0.x * dpr, p0.y * dpr);
    ctx.lineJoin = 'round';
    ctx.globalAlpha = this.opacity;
    if (halo > 0) {
      ctx.strokeStyle = `rgba(0,0,0,${0.45 * halo})`;
      ctx.lineWidth = (lw + 1.4) / s;
      ctx.stroke(contours.path);
    }
    ctx.strokeStyle = '#ffd60a';
    ctx.lineWidth = lw / s;
    ctx.stroke(contours.path);
    ctx.restore();
  }

  draw(): void {
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (this.opacity <= 0) return;
    const cx = this.curtainPx() * dpr;
    const rx = this.reveal * w;
    this.drawSide(this.left, 0, Math.min(cx, rx), dpr);
    this.drawSide(this.right, cx, Math.min(w, rx), dpr);
    if (this.reveal < 1) {
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.shadowColor = 'rgba(30,26,77,0.45)';
      ctx.shadowBlur = 8 * dpr;
      ctx.fillRect(rx - dpr, 0, 2 * dpr, h);
      ctx.restore();
    }
  }
}
