// Draws the page title as a halftone. Every title shares one grid and no dot ever
// travels: to go from one word to another, each dot grows or shrinks where it is, and
// the ones both words have in common stay.

export interface Line {
  text: string;
  x: number;
  baseline: number;
  size: number;
  spacing: number;
  font: string;
}

const MORPH_MS = 400;
const WAVE_MS = 220;
const CLEAR_MS = 160;
const SAMPLES = 2;
const MIN_COVER = 0.13;

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class DotTitle {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private ratio = 1;
  private grain = 3;
  private ink = "#000";

  // The first `alive` dots are the title, sorted by x; the ones after it are leaving.
  private count = 0;
  private alive = 0;
  private rows = 0;
  private x = new Float32Array(0);
  private y = new Float32Array(0);
  private from = new Float32Array(0);
  private to = new Float32Array(0);
  private wait = new Float32Array(0);
  private span = new Float32Array(0);
  private offX = new Float32Array(0);
  private offY = new Float32Array(0);

  private started = 0;
  private morphing = false;
  private frame = 0;
  private last = 0;
  private pointer: { x: number; y: number } | null = null;
  private bent: [number, number] | null = null;
  private stamps = new Map<string, Float32Array>();

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
  }

  // Returns whether the size changed, which clears the canvas.
  fit(): boolean {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h) return false;
    const pw = Math.round(w * ratio);
    const ph = Math.round(h * ratio);
    if (this.canvas.width === pw && this.canvas.height === ph) return false;
    this.canvas.width = pw;
    this.canvas.height = ph;
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.w = w;
    this.h = h;
    this.ratio = ratio;
    this.grain = w <= 860 ? 2.6 : clamp(w / 400, 2.8, 4.4);
    this.stamps.clear();
    this.count = this.alive = 0;
    return true;
  }

  tint(color: string) {
    this.ink = color;
    this.paint();
  }

  show(lines: Line[], jump = false) {
    if (!this.w) return;
    const goal = this.stamp(lines);
    const rows = new Set(lines.map((line) => Math.round(line.baseline))).size;
    if (jump || calm.matches) this.place(goal);
    else this.morph(goal, rows > 0 && rows < this.rows);
    this.rows = rows;
  }

  // Shifts every dot at once, for when the page scrolls under the canvas between two titles.
  scroll(dy: number) {
    const shift = Math.round(dy / this.grain) * this.grain;
    if (Math.abs(shift) > this.h) this.count = this.alive = 0;
    for (let i = 0; i < this.count; i++) this.y[i] += shift;
  }

  point(x: number, y: number) {
    if (calm.matches || y > this.h) return this.leave();
    this.pointer = { x, y };
    this.wake();
  }

  leave() {
    if (!this.pointer) return;
    this.pointer = null;
    this.wake();
  }

  // The grid cells the text covers, as x, y and radius. A dot's area is its cell's ink.
  private stamp(lines: Line[]): Float32Array {
    const key = lines.map((l) => [l.text, l.x, l.baseline, l.size].join()).join("|");
    const known = this.stamps.get(key);
    if (known) return known;

    const g = this.grain;
    const cols = Math.ceil(this.w / g);
    const rows = Math.ceil(this.h / g);
    const sheet = document.createElement("canvas");
    sheet.width = cols * SAMPLES;
    sheet.height = rows * SAMPLES;
    const pen = sheet.getContext("2d", { willReadFrequently: true })!;
    pen.scale(SAMPLES / g, SAMPLES / g);
    for (const line of lines) {
      pen.font = line.font;
      if ("letterSpacing" in pen) pen.letterSpacing = `${line.spacing}px`;
      pen.fillText(line.text, line.x, line.baseline);
    }

    const { data, width } = pen.getImageData(0, 0, sheet.width, sheet.height);
    const dots: number[] = [];
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        let cover = 0;
        for (let u = 0; u < SAMPLES; u++)
          for (let v = 0; v < SAMPLES; v++) cover += data[((j * SAMPLES + v) * width + i * SAMPLES + u) * 4 + 3];
        cover /= 255 * SAMPLES * SAMPLES;
        if (cover > MIN_COVER) dots.push((i + 0.5) * g, (j + 0.5) * g, Math.sqrt(cover) * g * 0.5);
      }
    }
    const stamp = new Float32Array(dots);
    this.stamps.set(key, stamp);
    return stamp;
  }

  private place(goal: Float32Array) {
    const size = goal.length / 3;
    this.allocate(size);
    for (let i = 0; i < size; i++) [this.x[i], this.y[i], this.to[i]] = goal.subarray(i * 3, i * 3 + 3);
    this.count = this.alive = size;
    this.morphing = false;
    this.paint();
  }

  // With fewer rows than before, the text below has moved up to where the last one was,
  // so that one goes first.
  private morph(goal: Float32Array, fewerRows: boolean) {
    const cell = (x: number, y: number) => Math.floor(x / this.grain) * 4096 + Math.floor(y / this.grain);
    const before = new Map<number, { x: number; y: number; r: number; offX: number; offY: number }>();
    for (let i = 0; i < this.count; i++) {
      const r = this.radius(i, this.last);
      if (r < 0.1) continue;
      before.set(cell(this.x[i], this.y[i]), { x: this.x[i], y: this.y[i], r, offX: this.offX[i], offY: this.offY[i] });
    }

    const size = goal.length / 3;
    this.allocate(size + before.size);
    const put = (i: number, x: number, y: number, to: number, old?: { r: number; offX: number; offY: number }) => {
      this.x[i] = x;
      this.y[i] = y;
      this.to[i] = to;
      this.from[i] = old?.r ?? 0;
      this.offX[i] = old?.offX ?? 0;
      this.offY[i] = old?.offY ?? 0;
      this.wait[i] = (x / this.w) * WAVE_MS;
      this.span[i] = MORPH_MS;
    };
    let bottom = 0;
    for (let i = 0; i < size; i++) {
      const [x, y, r] = goal.subarray(i * 3, i * 3 + 3);
      const key = cell(x, y);
      put(i, x, y, r, before.get(key));
      before.delete(key);
      bottom = Math.max(bottom, y);
    }
    let i = size;
    for (const old of before.values()) {
      put(i, old.x, old.y, 0, old);
      if (fewerRows && old.y > bottom) {
        this.wait[i] = 0;
        this.span[i] = CLEAR_MS;
      }
      i++;
    }

    this.count = i;
    this.alive = size;
    // The dots have new indexes, so look for the leaning ones among all of them.
    if (this.bent) this.bent = [0, size - 1];
    this.morphing = true;
    this.started = 0;
    this.wake();
  }

  private allocate(size: number) {
    if (this.x.length >= size) return;
    const make = () => new Float32Array(Math.ceil(size * 1.3));
    [this.x, this.y, this.from, this.to] = [make(), make(), make(), make()];
    [this.wait, this.span, this.offX, this.offY] = [make(), make(), make(), make()];
  }

  private radius(i: number, now: number): number {
    if (!this.morphing) return this.to[i];
    if (!this.started) return this.from[i];
    const p = ease(clamp((now - this.started - this.wait[i]) / this.span[i], 0, 1));
    return this.from[i] + (this.to[i] - this.from[i]) * p;
  }

  private wake() {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    const dt = Math.min(50, now - this.last);
    this.last = now;
    if (this.morphing && !this.started) this.started = now;
    if (this.morphing && now - this.started > MORPH_MS + WAVE_MS) {
      this.morphing = false;
      this.count = this.alive;
      this.paint();
    }
    const bending = this.bend(dt);
    if (this.morphing) this.paint();
    if (this.morphing || bending) this.frame = requestAnimationFrame(this.tick);
  };

  // Dots near the pointer lean away a little and come back without bouncing.
  private bend(dt: number): boolean {
    const reach = clamp(this.w * 0.05, 40, 74);
    const push = this.grain * 2.1;
    let lo = this.alive;
    let hi = -1;
    if (this.pointer) {
      lo = this.after(this.pointer.x - reach);
      hi = this.after(this.pointer.x + reach) - 1;
    }
    if (this.bent) {
      lo = Math.min(lo, this.bent[0]);
      hi = Math.max(hi, Math.min(this.bent[1], this.alive - 1));
    }
    if (hi < lo) {
      this.bent = null;
      return false;
    }

    const follow = 1 - Math.exp(-dt / 80);
    const settle = 1 - Math.exp(-dt / 150);
    let first = -1;
    let end = -1;
    let moving = false;
    for (let i = lo; i <= hi; i++) {
      let tx = 0;
      let ty = 0;
      if (this.pointer) {
        const dx = this.x[i] - this.pointer.x;
        const dy = this.y[i] - this.pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < reach && d > 0.01) {
          const f = (1 - (d / reach) ** 2) ** 2;
          tx = (dx / d) * f * push;
          ty = (dy / d) * f * push;
        }
      }
      const rate = tx || ty ? follow : settle;
      const dx = tx - this.offX[i];
      const dy = ty - this.offY[i];
      if (Math.abs(dx) + Math.abs(dy) > 0.05) {
        this.offX[i] += dx * rate;
        this.offY[i] += dy * rate;
        moving = true;
      } else {
        this.offX[i] = tx;
        this.offY[i] = ty;
      }
      if (this.offX[i] || this.offY[i]) {
        if (first < 0) first = i;
        end = i;
      }
    }
    if (!this.morphing) this.paint(this.x[lo], this.x[hi]);
    this.bent = first < 0 ? null : [first, end];
    return moving;
  }

  // Index of the first dot of the title at or past x
  private after(x: number): number {
    let lo = 0;
    let hi = this.alive;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.x[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  // With a range, repaints only that vertical strip.
  private paint(left?: number, right?: number) {
    const { ctx } = this;
    const pad = this.grain * 4;
    let from = 0;
    let to = this.count;
    ctx.save();
    if (left !== undefined && right !== undefined) {
      // Whole device pixels, so the strip's edges leave no seam.
      const x = Math.floor((left - pad) * this.ratio) / this.ratio;
      const width = Math.ceil((right + pad - x) * this.ratio) / this.ratio;
      ctx.beginPath();
      ctx.rect(x, 0, width, this.h);
      ctx.clip();
      ctx.clearRect(x, 0, width, this.h);
      from = this.after(x - pad);
      to = this.after(x + width + pad);
    } else {
      ctx.clearRect(0, 0, this.w, this.h);
    }
    ctx.fillStyle = this.ink;
    ctx.beginPath();
    for (let i = from; i < to; i++) {
      const r = this.radius(i, this.last);
      if (r < 0.12) continue;
      const x = this.x[i] + this.offX[i];
      const y = this.y[i] + this.offY[i];
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }
}
