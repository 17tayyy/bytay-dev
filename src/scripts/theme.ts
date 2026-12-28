export function bindTheme(onChange: () => void) {
  const root = document.documentElement;
  const button = document.querySelector<HTMLButtonElement>("[data-theme-toggle]")!;

  button.addEventListener("click", async (event) => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    const apply = () => {
      root.dataset.theme = next;
      localStorage.setItem("theme", next);
      onChange();
    };

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || still) return apply();

    const box = button.getBoundingClientRect();
    const x = event.clientX || box.left + box.width / 2;
    const y = event.clientY || box.top + box.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

    root.classList.add("theme-transitioning");
    const transition = document.startViewTransition(apply);
    transition.finished.finally(() => root.classList.remove("theme-transitioning"));

    try {
      await transition.ready;
      const toDark = next === "dark";
      const clip = [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`];
      const reveal = root.animate(
        { clipPath: toDark ? clip.reverse() : clip },
        {
          duration: 520,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          fill: "forwards",
          pseudoElement: toDark ? "::view-transition-old(root)" : "::view-transition-new(root)",
        },
      );
      // The held end state would clip the next transition's snapshots.
      transition.finished.finally(() => reveal.cancel());
    } catch {}
  });
}
