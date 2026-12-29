// Draws the page title as a halftone. To go from one word to another, every dot of the
// first travels to a place in the second. Near the pointer the dots lean away.

export interface Line {
  text: string;
  x: number;
  baseline: number;
  size: number;
  spacing: number;
  font: string;
}

const TRAVEL_MS = 460;
const WAVE_MS = 90;
const LOOSE_MS = 40;
const LEAVE_MS = 170;
const HEAD_START_MS = 120;
const STRIPS = 72;
const SAMPLES = 2;
const MIN_COVER = 0.13;

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const ease = (p: number) => (p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Trip {
  count: number;
  // How long one dot takes, and the whole trip
  each: number;
  total: number;
  // x, y and radius at each end
  from: Float32Array;
  to: Float32Array;
  wait: Float32Array;
}

// The indexes of the dots in vertical strips from left to right, each strip from top to
// bottom. The nth dot of one word goes to the nth of the other, so neighbours stay together.
function order(dots: Float32Array): Uint32Array {
  const size = dots.length / 3;
  const byX = Uint32Array.from({ length: size }, (_, i) => i).sort((a, b) => dots[a * 3] - dots[b * 3]);
  for (let k = 0; k < STRIPS; k++) {
    byX
      .subarray(Math.floor((k * size) / STRIPS), Math.floor(((k + 1) * size) / STRIPS))
      .sort((a, b) => dots[a * 3 + 1] - dots[b * 3 + 1] || dots[a * 3] - dots[b * 3]);
  }
  return byX;
}

export class DotTitle {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private ratio = 1;
  private grain = 3;
  private ink = "#000";

  // The title at rest, sorted by x
  private count = 0;
  private x = new Float32Array(0);
  private y = new Float32Array(0);
  private r = new Float32Array(0);
  private offX = new Float32Array(0);
  private offY = new Float32Array(0);

  private trip: Trip | null = null;
  private started = 0;
  private frame = 0;
  private last = 0;
  private pointer: { x: number; y: number } | null = null;
  private bent: [number, number] | null = null;
  // A finger hides what it touches, so it reaches and pushes further than the mouse.
  private reach = 0;
  private push = 0;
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
    this.count = 0;
    this.trip = null;
    return true;
  }

  tint(color: string) {
    this.ink = color;
    this.paint();
  }

  show(lines: Line[], jump = false) {
    if (!this.w) return;
    const before = this.current();
    const goal = this.stamp(lines);
    this.rest(goal);
    this.trip = jump || calm.matches ? null : this.plan(before, goal);
    this.started = 0;
    if (this.trip) this.wake();
    else this.paint();
  }

  // Shifts every dot at once, for when the page scrolls under the canvas between two titles.
  scroll(dy: number) {
    if (!dy) return;
    const now = this.current();
    for (let i = 1; i < now.length; i += 3) now[i] += dy;
    this.rest(Math.abs(dy) > this.h ? new Float32Array(0) : now);
    this.trip = null;
  }

  point(x: number, y: number, finger = false) {
    if (calm.matches || y > this.h) return this.leave();
    this.pointer = { x, y };
    this.reach = finger ? 120 : clamp(this.w * 0.1, 74, 160);
    this.push = this.grain * (finger ? 14 : 8);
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

  private rest(dots: Float32Array) {
    this.count = dots.length / 3;
    this.x = new Float32Array(this.count);
    this.y = new Float32Array(this.count);
    this.r = new Float32Array(this.count);
    this.offX = new Float32Array(this.count);
    this.offY = new Float32Array(this.count);
    this.bent = null;
    for (let i = 0; i < this.count; i++) [this.x[i], this.y[i], this.r[i]] = dots.subarray(i * 3, i * 3 + 3);
  }

  // The dots as they are on screen, as x, y and radius
  private current(): Float32Array {
    const out = new Float32Array((this.trip?.count ?? this.count) * 3);
    this.each(0, out.length / 3, (x, y, r, i) => out.set([x, y, r], i * 3));
    return out;
  }

  private plan(before: Float32Array, goal: Float32Array): Trip {
    const n = before.length / 3;
    const m = goal.length / 3;
    const count = Math.max(n, m);
    // On the way to a page without a title, its text is already coming in.
    const leaving = !m;
    const trip: Trip = {
      count,
      each: leaving ? LEAVE_MS : TRAVEL_MS,
      total: leaving ? LEAVE_MS : TRAVEL_MS + WAVE_MS + LOOSE_MS,
      from: new Float32Array(count * 3),
      to: new Float32Array(count * 3),
      wait: new Float32Array(count),
    };
    const a = order(before);
    const b = order(goal);
    let bottom = 0;
    for (let j = 1; j < goal.length; j += 3) bottom = Math.max(bottom, goal[j]);
    for (let k = 0; k < count; k++) {
      const i = a[Math.floor((k * n) / count)] * 3;
      const j = b[Math.floor((k * m) / count)] * 3;
      // With nothing on one side, the dots grow or shrink where they are.
      if (n) trip.from.set(before.subarray(i, i + 3), k * 3);
      else trip.from.set([goal[j], goal[j + 1], 0], k * 3);
      if (m) trip.to.set(goal.subarray(j, j + 3), k * 3);
      else trip.to.set([before[i], before[i + 1], 0], k * 3);
      if (leaving) continue;
      trip.wait[k] = Math.random() * LOOSE_MS;
      // A second line of title sits where the new page has text, so it goes ahead.
      if (trip.from[k * 3 + 1] > bottom) trip.wait[k] -= HEAD_START_MS;
      else trip.wait[k] += (trip.to[k * 3] / this.w) * WAVE_MS;
    }
    return trip;
  }

  private each(start: number, end: number, visit: (x: number, y: number, r: number, i: number) => void) {
    const { trip } = this;
    if (!trip) {
      for (let i = start; i < end; i++) visit(this.x[i] + this.offX[i], this.y[i] + this.offY[i], this.r[i], i);
      return;
    }
    const time = this.started ? this.last - this.started : 0;
    for (let i = start, o = start * 3; i < end; i++, o += 3) {
      const p = ease(clamp((time - trip.wait[i]) / trip.each, 0, 1));
      const far = Math.abs(trip.to[o] - trip.from[o]) + Math.abs(trip.to[o + 1] - trip.from[o + 1]) > this.grain;
      const thin = far ? 1 - 0.9 * p * (1 - p) : 1;
      visit(
        trip.from[o] + (trip.to[o] - trip.from[o]) * p,
        trip.from[o + 1] + (trip.to[o + 1] - trip.from[o + 1]) * p,
        (trip.from[o + 2] + (trip.to[o + 2] - trip.from[o + 2]) * p) * thin,
        i,
      );
    }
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
    if (this.trip) {
      this.started ||= now;
      if (now - this.started > this.trip.total) this.trip = null;
      this.paint();
    }
    const bending = !this.trip && this.bend(dt);
    if (this.trip || bending) this.frame = requestAnimationFrame(this.tick);
  };

  // Dots near the pointer lean away and come back without bouncing, so it leaves a wake.
  private bend(dt: number): boolean {
    const { reach, push } = this;
    let lo = this.count;
    let hi = -1;
    if (this.pointer) {
      lo = this.after(this.pointer.x - reach);
      hi = this.after(this.pointer.x + reach) - 1;
    }
    if (this.bent) {
      lo = Math.min(lo, this.bent[0]);
      hi = Math.max(hi, Math.min(this.bent[1], this.count - 1));
    }
    if (hi < lo) {
      this.bent = null;
      return false;
    }

    let first = -1;
    let end = -1;
    let moving = false;
    for (let i = lo; i <= hi; i++) {
      let tx = 0;
      let ty = 0;
      let near = 0;
      if (this.pointer) {
        const dx = this.x[i] - this.pointer.x;
        const dy = this.y[i] - this.pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < reach && d > 0.01) {
          near = 1 - (d / reach) ** 2;
          tx = (dx / d) * near ** 2 * push;
          ty = (dy / d) * near ** 2 * push;
        }
      }
      // Quick to move away and slow to come back, with no step between the two
      const rate = 1 - Math.exp(-dt / (300 - 235 * near));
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
    this.paint(this.x[lo], this.x[hi]);
    this.bent = first < 0 ? null : [first, end];
    return moving;
  }

  // Index of the first dot of the title at or past x
  private after(x: number): number {
    let lo = 0;
    let hi = this.count;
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
    const pad = this.grain * 16;
    let from = 0;
    let to = this.trip?.count ?? this.count;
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
    this.each(from, to, (x, y, r) => {
      if (r < 0.12) return;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    });
    ctx.fill();
    ctx.restore();
  }
}
