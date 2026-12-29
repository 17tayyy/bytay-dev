import { DotTitle, type Line } from "./dots";

// Draws the page's h1 on the canvas that every page shares, so going from one page
// to the next turns one title into the other.
export function startTitle(): { tint: () => void } | void {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-dots]")!;
  let dots: DotTitle;
  try {
    dots = new DotTitle(canvas, matchMedia("(pointer: coarse)").matches);
  } catch {
    // Without WebGL the title stays as the page's own text.
    const plain = () => document.documentElement.setAttribute("data-plain", "");
    document.addEventListener("astro:after-swap", plain);
    return plain();
  }
  const foot = document.createElement("span");
  foot.style.display = "inline-block";
  let ready = false;
  let scrolled = 0;

  function readLines(): Line[] {
    const origin = canvas.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>("[data-title] [data-line]")].map((el) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const size = parseFloat(style.fontSize);
      // An empty box sits on the baseline, and the browser draws text on a whole pixel.
      el.append(foot);
      const baseline = foot.getBoundingClientRect().bottom - origin.top;
      foot.remove();
      return {
        text: el.textContent!.trim(),
        x: box.left - origin.left,
        baseline: Math.round(baseline * devicePixelRatio) / devicePixelRatio,
        size,
        spacing: parseFloat(style.letterSpacing) || 0,
        font: `${style.fontWeight} ${size}px ${style.fontFamily}`,
      };
    });
  }

  const tint = () => dots.tint(getComputedStyle(document.documentElement).color);

  document.addEventListener("astro:after-preparation", () => ready && dots.take());

  // The new page starts at the top (or where it was left), so the dots are first put
  // where the reader last saw them.
  document.addEventListener("astro:before-swap", () => {
    scrolled = canvas.getBoundingClientRect().top;
  });
  document.addEventListener("astro:after-swap", () => {
    if (!ready) return;
    dots.fit();
    dots.scroll(scrolled - canvas.getBoundingClientRect().top);
    dots.show(readLines());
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
    const line = document.querySelector<HTMLElement>("[data-title] [data-line]");
    const style = getComputedStyle(line ?? document.body);
    await document.fonts.load(`700 100px ${style.fontFamily}`, "Oscar").catch(() => {});
    ready = true;
    dots.fit();
    tint();
    dots.show(readLines());
    new ResizeObserver(() => {
      if (dots.fit()) dots.show(readLines(), true);
    }).observe(canvas);
  }
  start();

  return { tint };
}
