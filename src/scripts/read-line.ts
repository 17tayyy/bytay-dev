// The dotted line under the header: how far down the page you are.
export function startReadLine() {
  const root = document.documentElement;

  const update = () => {
    const max = root.scrollHeight - innerHeight;
    root.style.setProperty("--read", max > 0 ? String(Math.min(1, scrollY / max)) : "0");
    const band = document.querySelector<HTMLElement>(".title-band");
    root.toggleAttribute("data-reading", max > 0 && scrollY > (band ? band.offsetHeight * 0.8 : 8));
  };

  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
  document.addEventListener("astro:after-swap", update);
  update();
}
