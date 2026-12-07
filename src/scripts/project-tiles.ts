// Each [data-tile] turns from the project's logo to its screen and back.
// Tiles wait while off screen, hold the screen while their project is hovered or
// focused, and stay on the logo for people who ask for reduced motion.

const LOGO_MS = 2600;
const SCREEN_MS = 4200;

interface TileState {
  index: number;
  timer?: number;
  started: boolean;
  visible: boolean;
  held: boolean;
}

export function startProjectTiles(): () => void {
  const tiles = [...document.querySelectorAll<HTMLElement>("[data-tile]")];
  if (tiles.length === 0) return () => {};

  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const states = new Map<HTMLElement, TileState>(
    tiles.map((tile, index) => [tile, { index, started: false, visible: false, held: false }]),
  );

  const schedule = (tile: HTMLElement) => {
    const state = states.get(tile)!;
    window.clearTimeout(state.timer);
    if (still || !state.visible || state.held || document.hidden) return;
    const onScreen = tile.dataset.state === "screen";
    const wait = state.started ? (onScreen ? SCREEN_MS : LOGO_MS) : 900 + (state.index % 2) * 700;
    state.started = true;
    state.timer = window.setTimeout(() => {
      tile.dataset.state = onScreen ? "logo" : "screen";
      schedule(tile);
    }, wait);
  };

  const hold = (tile: HTMLElement, held: boolean) => {
    const state = states.get(tile)!;
    state.held = held;
    if (held) {
      window.clearTimeout(state.timer);
      tile.dataset.state = "screen";
    } else {
      schedule(tile);
    }
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const tile = entry.target as HTMLElement;
        states.get(tile)!.visible = entry.isIntersecting;
        schedule(tile);
      }
    },
    { threshold: 0.4 },
  );

  const cleanups: (() => void)[] = [];
  for (const tile of tiles) {
    observer.observe(tile);
    const owner = tile.closest<HTMLElement>("[data-tile-owner]") ?? tile;
    const on = () => hold(tile, true);
    const off = () => hold(tile, false);
    owner.addEventListener("mouseenter", on);
    owner.addEventListener("mouseleave", off);
    owner.addEventListener("focusin", on);
    owner.addEventListener("focusout", off);
    cleanups.push(() => {
      owner.removeEventListener("mouseenter", on);
      owner.removeEventListener("mouseleave", off);
      owner.removeEventListener("focusin", on);
      owner.removeEventListener("focusout", off);
    });
  }

  const onVisibility = () => tiles.forEach(schedule);
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    observer.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    cleanups.forEach((cleanup) => cleanup());
    states.forEach((state) => window.clearTimeout(state.timer));
  };
}
