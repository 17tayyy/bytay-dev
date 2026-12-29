import { DotTitle, type Line } from "./dots";
import { sharedPost } from "./page-transitions";

// Room under the title for the dots that lean away
const SLACK = 48;

// The lines an element's text breaks into, measured from the top left of the canvas
function readLines(el: HTMLElement, canvas: HTMLElement): Line[] {
  const origin = canvas.getBoundingClientRect();
  const style = getComputedStyle(el);
  const size = parseFloat(style.fontSize);
  const lines: (Line & { top: number })[] = [];
  let last: { top: number; parent: HTMLElement } | undefined;
  const range = document.createRange();
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode as Text;
    let top = NaN;
    for (let i = 0; i < node.length; i++) {
      const char = node.data[i];
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const box = range.getBoundingClientRect();
      if (char.trim()) last = { top: box.top, parent: node.parentElement! };
      if (char.trim() && !(Math.abs(box.top - top) < size / 2)) {
        top = box.top;
        lines.push({
          text: "",
          x: box.left - origin.left,
          top,
          baseline: 0,
          size,
          spacing: parseFloat(style.letterSpacing) || 0,
          font: `${style.fontWeight} ${size}px ${style.fontFamily}`,
        });
      }
      if (top) lines.at(-1)!.text += char;
    }
  }
  if (!last) return [];

  // An empty box sits on the baseline, and the browser draws text on a whole pixel.
  const foot = document.createElement("span");
  foot.style.display = "inline-block";
  last.parent.append(foot);
  const drop = foot.getBoundingClientRect().bottom - last.top;
  foot.remove();
  return lines.map(({ top, ...line }) => ({
    ...line,
    text: line.text.replace(/\s+/g, " ").trim(),
    baseline: Math.round((top + drop - origin.top) * devicePixelRatio) / devicePixelRatio,
  }));
}

function inView(el: HTMLElement): boolean {
  const { top, bottom } = el.getBoundingClientRect();
  return bottom > 0 && top < innerHeight;
}

// Draws the page's h1 on the canvas that every page shares, so going from one page to the
// next turns one title into the other. A post's title also has a place in the pages that
// link to it, and travels from there and back.
export function startTitle(): { tint: () => void } | void {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-dots]")!;
  let dots: DotTitle;
  try {
    dots = new DotTitle(canvas, matchMedia("(pointer: coarse)").matches, land);
  } catch {
    // Without WebGL the title stays as the page's own text.
    const plain = () => document.documentElement.setAttribute("data-plain", "");
    document.addEventListener("astro:after-swap", plain);
    return plain();
  }
  let ready = false;
  // Where the canvas was on screen when last looked at, and whether it left its place for a trip
  let seen = 0;
  let away = false;
  // Whether the title on its way comes from further down the page, across what goes under it
  let arriving = false;
  let path = location.pathname;

  const heading = () => document.querySelector<HTMLElement>("[data-title]");
  const titleLines = () => {
    const title = heading();
    return title ? readLines(title, canvas) : [];
  };
  const tint = () => dots.tint(getComputedStyle(document.documentElement).color);

  // The post's title in a page that is about something else, if it is on screen
  function guest(): HTMLElement | undefined {
    const title = sharedPost(document, path)?.querySelector<HTMLElement>("[data-post-title]");
    return title && title !== heading() && inView(title) && dots.usable ? title : undefined;
  }

  // Moves the canvas, and what is on it stays where it was on screen.
  function place(top: string, height: string) {
    canvas.style.top = top;
    canvas.style.height = height;
    dots.fit();
    const now = canvas.getBoundingClientRect().top;
    dots.shift(seen - now);
    seen = now;
  }

  // For a trip the canvas covers the screen.
  function takeOff() {
    away = true;
    const top = Math.round(scrollY * devicePixelRatio) / devicePixelRatio;
    place(`${top}px`, `${innerHeight}px`);
  }

  // The page can still grow above the title that is coming, so the canvas goes along with it.
  function follow(title: HTMLElement) {
    const gap = () => title.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
    const start = gap();
    const step = () => {
      if (!away || !title.isConnected) return;
      const drift = gap() - start;
      if (Math.abs(drift) > 0.5) canvas.style.top = `${parseFloat(canvas.style.top) + drift}px`;
      requestAnimationFrame(step);
    };
    step();
  }

  // At rest it covers the title, at the top of the page.
  function land() {
    away = false;
    document.querySelector("[data-flying]")?.removeAttribute("data-flying");
    heading()?.removeAttribute("data-arriving");
    arriving = false;
    seen = canvas.getBoundingClientRect().top;
    canvas.style.top = canvas.style.height = "";
    const box = canvas.getBoundingClientRect();
    const lines = titleLines();
    const end = Math.max(0, ...lines.map((l) => l.baseline + l.size * 0.3)) + SLACK;
    place("", end > box.height ? `${Math.ceil(end)}px` : "");
    dots.show(lines, true);
  }

  document.addEventListener("astro:after-preparation", () => {
    if (!ready) return;
    seen = canvas.getBoundingClientRect().top;
    takeOff();
    const from = guest();
    if (from && !dots.flying) {
      dots.join(readLines(from, canvas));
      from.setAttribute("data-flying", "");
      arriving = true;
    }
    dots.take();
  });

  // The new page starts at the top (or where it was left), so the dots are first put
  // where the reader last saw them.
  document.addEventListener("astro:before-swap", () => {
    seen = canvas.getBoundingClientRect().top;
  });
  document.addEventListener("astro:after-swap", () => {
    path = location.pathname;
    if (!ready) return;
    takeOff();
    const to = guest();
    const title = titleLines();
    to?.setAttribute("data-flying", "");
    dots.show(to ? [...title.map((l) => ({ ...l, fades: true })), ...readLines(to, canvas)] : title);
    if (arriving) heading()?.setAttribute("data-arriving", "");
    if (!dots.flying) return land();
    const goal = to ?? heading();
    if (goal) follow(goal);
  });

  addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    const box = canvas.getBoundingClientRect();
    if (box.bottom > 0) dots.point(event.clientX - box.left, event.clientY - box.top);
  });
  document.documentElement.addEventListener("pointerleave", () => dots.leave());

  // A tap is over before the dots have moved, so they hold for a moment after it.
  let lifted = 0;
  const touch = (event: TouchEvent) => {
    clearTimeout(lifted);
    const box = canvas.getBoundingClientRect();
    const { clientX, clientY } = event.touches[0];
    if (box.bottom > 0) dots.point(clientX - box.left, clientY - box.top, true);
  };
  const lift = () => {
    clearTimeout(lifted);
    lifted = window.setTimeout(() => dots.leave(), 280);
  };
  addEventListener("touchstart", touch, { passive: true });
  addEventListener("touchmove", touch, { passive: true });
  addEventListener("touchend", lift);
  addEventListener("touchcancel", lift);

  async function start() {
    const style = getComputedStyle(heading() ?? document.body);
    await document.fonts.load(`700 100px ${style.fontFamily}`, "Oscar").catch(() => {});
    ready = true;
    dots.fit();
    tint();
    // A post can be read before this runs, so its title is already there.
    const there = document.documentElement.hasAttribute("data-plain");
    if (there) land();
    else dots.show(titleLines());
    const refit = () => {
      if (dots.fit() || !(away || dots.flying)) land();
    };
    new ResizeObserver(refit).observe(canvas);
    addEventListener("resize", refit);
  }
  start();

  return { tint };
}
