// Draws the page title. At rest it is solid type. Near the pointer it comes apart into dots
// that lean away, and to go from one title to another every dot of the first travels to a
// place in the second and closes up there.

import { BEFORE, DotPainter, FIELDS, NONE, NOW, PIECE } from "./dot-painter";

export interface Line {
  text: string;
  x: number;
  baseline: number;
  size: number;
  spacing: number;
  font: string;
  // Comes or goes where it is, while another title makes the trip
  fades?: boolean;
}

const TRAVEL_MS = 460;
const WAVE_MS = 90;
const LOOSE_MS = 40;
const LEAVE_MS = 170;
const HEAD_START_MS = 120;
const STRIPS = 72;
const MIN_COVER = 0.004;
// Radius of a dot that has just come off the type, in cells, and how small it gets once apart
const CLOSED = 0.75;
const APART = 0.66;

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const ease = (p: number) => (p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// A dot as it is passed around: x, y, radius, whether it fades and whether it is still type
const DOT = 5;

interface Trip {
  count: number;
  total: number;
  // The dot at each end. One that comes or goes has no radius at the other end.
  from: Float32Array;
  to: Float32Array;
  wait: Float32Array;
  takes: Float32Array;
}

const pick = (dots: Float32Array, fades: boolean) => {
  const out: number[] = [];
  for (let i = 0; i < dots.length; i += DOT) if (!!dots[i + 3] === fades) out.push(i);
  return out;
};

// Sorts the dots in vertical strips from left to right, each strip from top to bottom. The
// nth dot of one title goes to the nth of the other, so neighbours stay together.
function order(dots: Float32Array, picked: number[]): number[] {
  const size = picked.length;
  const byX = picked.sort((a, b) => dots[a] - dots[b]);
  return Array.from({ length: STRIPS }, (_, k) =>
    byX
      .slice(Math.floor((k * size) / STRIPS), Math.floor(((k + 1) * size) / STRIPS))
      .sort((a, b) => dots[a + 1] - dots[b + 1] || dots[a] - dots[b]),
  ).flat();
}

function shrink(r: number, open: number): number {
  return r * (1 - (1 - APART) * clamp((open - PIECE) / (1 - PIECE), 0, 1));
}

function same(a: Line[], b: Line[]): boolean {
  const near = (x: number, y: number) => Math.abs(x - y) < 0.02;
  return (
    a.length === b.length &&
    a.every((l, i) => {
      const m = b[i];
      return l.text === m.text && l.font === m.font && !l.fades === !m.fades && near(l.x, m.x) && near(l.baseline, m.baseline);
    })
  );
}

function write(pen: CanvasRenderingContext2D, lines: Line[]) {
  for (const line of lines) {
    pen.font = line.font;
    if ("letterSpacing" in pen) pen.letterSpacing = `${line.spacing}px`;
    pen.fillText(line.text, line.x, line.baseline);
  }
}

interface Span {
  top: number;
  end: number;
  fades: boolean;
}

interface Sheet {
  type: HTMLCanvasElement;
  pen: CanvasRenderingContext2D;
  // In rows of cells, like the spans of its lines
  top: number;
  spans: Span[];
}

// Joins the lines that share rows, so no cell is counted twice.
function merge(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.top - b.top)) {
    const last = out.at(-1);
    if (last && span.top < last.end) last.end = Math.max(last.end, span.end);
    else out.push({ ...span });
  }
  return out;
}

export class DotTitle {
  private painter: DotPainter;
  private w = 0;
  private h = 0;
  private ratio = 1;
  private grain = 3;
  private ink = "#000";
  private rgb = [0, 0, 0];

  // The title at rest, sorted by x
  private count = 0;
  private x = new Float32Array(0);
  private y = new Float32Array(0);
  private r = new Float32Array(0);
  private fades = new Uint8Array(0);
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
  private lines: Line[] = [];
  // The dots about to leave, when there are more than those of the title at rest
  private joined: Float32Array | null = null;
  private settled = false;
  private blank = true;
  private data = new Float32Array(0);
  private lost = false;

  // With asText, the title at rest is the page's own text and the canvas only shows up to move it.
  constructor(
    private canvas: HTMLCanvasElement,
    private asText: boolean,
    private landed: () => void,
  ) {
    this.painter = new DotPainter(canvas);
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.lost = true;
      this.trip = null;
      this.settle();
      this.landed();
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.lost = false;
      this.painter.build();
      this.load(this.sheet(this.lines));
      this.settle();
    });
  }

  get flying(): boolean {
    return !!this.trip;
  }

  get usable(): boolean {
    return !this.lost && !calm.matches;
  }

  // Follows the size of the canvas, which clears it. Returns whether the dots are of no use
  // any more, as they are when more than the height changed.
  fit(): boolean {
    const { width: w, height: h } = this.canvas.getBoundingClientRect();
    const ratio = Math.min(4, window.devicePixelRatio || 1);
    if (!w || !h) return false;
    const pw = Math.round(w * ratio);
    const ph = Math.round(h * ratio);
    if (this.canvas.width === pw && this.canvas.height === ph) return false;
    const same = this.canvas.width === pw && this.ratio === ratio;
    this.canvas.width = pw;
    this.canvas.height = ph;
    this.w = w;
    this.h = h;
    this.blank = true;
    if (same) return false;
    this.ratio = ratio;
    // Whole device pixels, so the cells taken out of the type leave no seams
    this.grain = Math.round((w <= 860 ? 2.6 : clamp(w / 400, 2.8, 4.4)) * ratio) / ratio;
    this.settled = false;
    this.count = 0;
    this.trip = null;
    return true;
  }

  // Keeps everything where it is on screen when the canvas moves.
  shift(dy: number) {
    dy = Math.round(dy * this.ratio) / this.ratio;
    if (!dy) return;
    for (let i = 0; i < this.count; i++) this.y[i] += dy;
    for (const dots of [this.trip?.from, this.trip?.to, this.joined])
      if (dots) for (let i = 1; i < dots.length; i += DOT) dots[i] += dy;
    if (this.pointer) this.pointer.y += dy;
    this.lines = this.lines.map((l) => ({ ...l, baseline: l.baseline + dy }));
    this.painter.shift(Math.round(dy * this.ratio));
  }

  tint(color: string) {
    this.ink = color;
    this.rgb = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map((part) => Number(part) / 255);
    if (this.trip) for (let i = 4; i < this.trip.from.length; i += DOT) this.trip.from[i] = 0;
    this.load(this.sheet(this.lines));
    if (!this.shown) this.paint();
  }

  // Puts the canvas in the place of the text, before the page's picture is taken.
  take() {
    if (!this.lost) this.paint();
  }

  // Adds the title that is about to travel, so the one there is only goes.
  join(lines: Line[]) {
    const now = this.current();
    for (let i = 3; i < now.length; i += DOT) now[i] = 1;
    this.lines = [...this.lines.map((l) => ({ ...l, fades: true })), ...lines];
    const sheet = this.sheet(this.lines);
    this.load(sheet);
    const stamp = this.stamp(sheet);
    const added = pick(stamp, false);
    this.joined = new Float32Array(now.length + added.length * DOT);
    this.joined.set(now);
    added.forEach((o, i) => this.joined!.set(stamp.subarray(o, o + DOT), now.length + i * DOT));
  }

  // Turns what there is into these lines, or puts them there at once with jump.
  show(lines: Line[], jump = false) {
    if (!this.w) return;
    if (jump && this.settled && same(lines, this.lines)) {
      if (!this.trip && !this.blank) return;
      this.trip = null;
      return this.settle();
    }
    const before = this.joined ?? this.current();
    const left = this.lines;
    this.joined = null;
    this.lines = lines;
    const sheet = this.sheet(lines);
    const goal = this.stamp(sheet);
    this.painter.turn();
    this.load(sheet);
    this.rest(goal);
    this.settled = true;
    this.trip = jump || calm.matches || this.lost ? null : this.plan(before, goal, left);
    this.started = 0;
    if (this.trip) this.wake();
    else this.settle();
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

  // Whether the page's own text is what is on screen
  private get shown(): boolean {
    return document.documentElement.hasAttribute("data-plain");
  }

  private settle() {
    if (this.asText || this.lost) document.documentElement.setAttribute("data-plain", "");
    else this.paint();
  }

  // The lines as type, on a canvas as wide as this one with only the rows that can have ink
  private sheet(lines: Line[]): Sheet {
    const side = Math.round(this.grain * this.ratio);
    const row = (y: number) => clamp(Math.floor((y * this.ratio) / side), 0, Math.ceil(this.canvas.height / side));
    const spans = lines
      .map((l) => ({ top: row(l.baseline - l.size) - 1, end: row(l.baseline + l.size * 0.4) + 2, fades: !!l.fades }))
      .filter(({ top, end }) => end - top > 3);
    const top = spans.length ? Math.min(...spans.map((span) => span.top)) : 0;
    const type = document.createElement("canvas");
    type.width = spans.length ? this.canvas.width : 1;
    type.height = spans.length ? (Math.max(...spans.map((span) => span.end)) - top) * side : 1;
    // Drawn by the CPU: the GPU leaves a step in the straight edges of type this big.
    const pen = type.getContext("2d", { willReadFrequently: true })!;
    pen.translate(0, -top * side);
    pen.scale(this.ratio, this.ratio);
    pen.fillStyle = this.ink;
    write(pen, lines);
    return { type, pen, top, spans };
  }

  // Hands the solid title to the painter.
  private load({ type, top }: Sheet) {
    if (this.w && !this.lost) this.painter.load(type, top * Math.round(this.grain * this.ratio));
  }

  // The grid cells the text covers. A dot's area is its cell's ink.
  private stamp({ type, pen, top, spans }: Sheet): Float32Array {
    const g = this.grain;
    const side = Math.round(g * this.ratio);
    const dots: number[] = [];
    const rows = Math.ceil(this.canvas.height / side);
    for (const { top: from, end, fades } of merge(spans)) {
      const { data, width } = pen.getImageData(0, (from - top) * side, type.width, (end - from) * side);
      for (let j = Math.max(0, -from); j < Math.min(end, rows) - from; j++) {
        for (let i = 0; i * side < width; i++) {
          let cover = 0;
          for (let v = j * side; v < (j + 1) * side; v++)
            for (let u = i * side; u < Math.min(width, (i + 1) * side); u++) cover += data[(v * width + u) * 4 + 3];
          cover /= 255 * side * side;
          if (cover > MIN_COVER)
            dots.push((i + 0.5) * g, (from + j + 0.5) * g, Math.sqrt(cover) * g * CLOSED, fades ? 1 : 0, 1);
        }
      }
    }
    return new Float32Array(dots);
  }

  private rest(dots: Float32Array) {
    const byX = Uint32Array.from({ length: dots.length / DOT }, (_, i) => i * DOT).sort((a, b) => dots[a] - dots[b]);
    this.count = byX.length;
    this.x = Float32Array.from(byX, (o) => dots[o]);
    this.y = Float32Array.from(byX, (o) => dots[o + 1]);
    this.r = Float32Array.from(byX, (o) => dots[o + 2]);
    this.fades = Uint8Array.from(byX, (o) => dots[o + 3]);
    this.offX = new Float32Array(this.count);
    this.offY = new Float32Array(this.count);
    this.bent = null;
  }

  // The dots as they are on screen
  private current(): Float32Array {
    const { trip } = this;
    const out = new Float32Array((trip?.count ?? this.count) * DOT);
    this.each(0, out.length / DOT, (x, y, r, i) => {
      const fades = trip ? trip.to[i * DOT + 3] : this.fades[i];
      const type = !trip && this.settled && !this.loose(i);
      out.set([type ? this.x[i] : x, type ? this.y[i] : y, r, fades, type ? 1 : 0], i * DOT);
    });
    return out;
  }

  private plan(before: Float32Array, goal: Float32Array, left: Line[]): Trip {
    const inside = (o: number) => before[o + 1] > 0 && before[o + 1] < this.h;
    let going = pick(before, false);
    // What the reader had scrolled past does not come back for the trip.
    if (!going.some(inside)) going = [];
    const coming = pick(goal, false);
    const gone = pick(before, true);
    const come = pick(goal, true);
    const count = Math.max(going.length, coming.length) + gone.length + come.length;
    const trip: Trip = {
      count,
      total: TRAVEL_MS + WAVE_MS + LOOSE_MS,
      from: new Float32Array(count * DOT),
      to: new Float32Array(count * DOT),
      wait: new Float32Array(count),
      takes: new Float32Array(count),
    };
    let bottom = 0;
    for (const o of coming) bottom = Math.max(bottom, goal[o + 1]);
    // A line of the old title that sits where the new page has text goes ahead, all of it at
    // once. A title that comes from further down has no such hurry.
    const whole = !gone.length && !come.length;
    const early = whole ? left.filter((l) => l.baseline > bottom + this.grain * 3) : [];

    let k = 0;
    const add = (from: Float32Array, to: Float32Array) => {
      trip.from.set(from, k * DOT);
      trip.to.set(to, k * DOT);
      const leaves = !to[2];
      trip.takes[k] = leaves ? LEAVE_MS : TRAVEL_MS;
      trip.wait[k] = Math.random() * LOOSE_MS;
      const y = from[1];
      if (leaves) trip.wait[k] = 0;
      else if (early.some((l) => y > l.baseline - l.size * 0.78 && y < l.baseline + l.size * 0.3))
        trip.wait[k] -= HEAD_START_MS;
      else trip.wait[k] += (to[0] / this.w) * WAVE_MS;
      k++;
    };
    const dot = (dots: Float32Array, o: number) => dots.subarray(o, o + DOT);
    // With nothing on one side, a dot grows or shrinks where it is.
    const none = (dots: Float32Array, o: number) => Float32Array.of(dots[o], dots[o + 1], 0, dots[o + 3], 0);

    const a = order(before, going);
    const b = order(goal, coming);
    const pairs = Math.max(a.length, b.length);
    for (let n = 0; n < pairs; n++) {
      const i = a[Math.floor((n * a.length) / pairs)];
      const j = b[Math.floor((n * b.length) / pairs)];
      add(a.length ? dot(before, i) : none(goal, j), b.length ? dot(goal, j) : none(before, i));
    }
    for (const o of gone) add(dot(before, o), none(before, o));
    for (const o of come) add(none(goal, o), dot(goal, o));
    if (!coming.length && !come.length) trip.total = LEAVE_MS;
    return trip;
  }

  // Visits every dot with where it is, its radius, how open it is and its progress on a trip
  private each(
    start: number,
    end: number,
    visit: (x: number, y: number, r: number, i: number, open: number, p: number) => void,
  ) {
    const { trip } = this;
    if (!trip) {
      for (let i = start; i < end; i++) {
        const open = Math.min(1, Math.hypot(this.offX[i], this.offY[i]) / (this.grain * 1.4));
        visit(this.x[i] + this.offX[i], this.y[i] + this.offY[i], shrink(this.r[i], open), i, open, 1);
      }
      return;
    }
    const time = this.started ? this.last - this.started : 0;
    for (let i = start, o = start * DOT; i < end; i++, o += DOT) {
      const p = ease(clamp((time - trip.wait[i]) / trip.takes[i], 0, 1));
      const far = Math.abs(trip.to[o] - trip.from[o]) + Math.abs(trip.to[o + 1] - trip.from[o + 1]) > this.grain;
      const open = far ? Math.min(1, 7 * p * (1 - p)) : !trip.to[o + 2] ? p : !trip.from[o + 2] ? 1 - p : 0;
      visit(
        trip.from[o] + (trip.to[o] - trip.from[o]) * p,
        trip.from[o + 1] + (trip.to[o + 1] - trip.from[o + 1]) * p,
        shrink(trip.from[o + 2] + (trip.to[o + 2] - trip.from[o + 2]) * p, open),
        i,
        open,
        p,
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
      if (now - this.started > this.trip.total) {
        this.trip = null;
        this.landed();
      } else this.paint();
    }
    const bending = !this.trip && this.bend(dt);
    if (this.trip || bending) this.frame = requestAnimationFrame(this.tick);
    else if (!this.bent) this.settle();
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
    this.bent = first < 0 ? null : [first, end];
    this.paint();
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

  private loose(i: number): boolean {
    return Math.abs(this.offX[i]) + Math.abs(this.offY[i]) > 0.3;
  }

  private paint() {
    if (this.lost) return;
    this.blank = false;
    const { trip } = this;
    const [from, to] = trip ? [0, trip.count] : this.bent ? [this.bent[0], this.bent[1] + 1] : [0, 0];
    if (this.data.length < (to - from) * FIELDS) this.data = new Float32Array((to - from) * FIELDS);
    let n = 0;
    this.each(from, to, (x, y, r, i, open, p) => {
      if (r < 0.12 || (!trip && !this.loose(i))) return;
      const cells = trip && (p < 0.5 ? trip.from : trip.to);
      const o = i * DOT;
      const { data } = this;
      data[n++] = x;
      data[n++] = y;
      data[n++] = r;
      data[n++] = open;
      data[n++] = cells ? cells[o] : this.x[i];
      data[n++] = cells ? cells[o + 1] : this.y[i];
      data[n++] = !cells ? NOW : !cells[o + 4] ? NONE : p < 0.5 ? BEFORE : NOW;
    });
    const side = Math.round(this.grain * this.ratio);
    this.painter.draw(this.data, n / FIELDS, !trip && this.settled, this.ratio, side, this.rgb);
    document.documentElement.removeAttribute("data-plain");
  }
}
