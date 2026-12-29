const COPIED_MS = 1500;
const LANGUAGES: Record<string, string> = { console: "shell", sh: "shell", bash: "bash", plaintext: "", text: "" };

const scrollTo = (el: Element) => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
};

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function addCodeHeads(prose: Element) {
  for (const pre of prose.querySelectorAll<HTMLPreElement>(":scope pre")) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-btn";
    button.textContent = "Copy";
    button.addEventListener("click", async () => {
      const done = await copy(pre.querySelector("code")?.innerText ?? pre.innerText);
      button.textContent = done ? "Copied" : "Press Ctrl+C";
      button.classList.add("is-copied");
      window.setTimeout(() => {
        button.textContent = "Copy";
        button.classList.remove("is-copied");
      }, COPIED_MS);
    });

    const language = pre.dataset.language ?? "";
    const label = document.createElement("span");
    label.textContent = LANGUAGES[language] ?? language;

    const head = document.createElement("div");
    head.className = "code-head";
    head.append(label, button);
    const block = document.createElement("div");
    block.className = "code-block";
    pre.replaceWith(block);
    block.append(head, pre);
  }
}

function bindAnchors(prose: Element) {
  for (const anchor of prose.querySelectorAll<HTMLAnchorElement>(".heading-anchor")) {
    anchor.addEventListener("click", async (event) => {
      event.preventDefault();
      history.replaceState(history.state, "", anchor.hash);
      scrollTo(anchor.parentElement!);
      if (!(await copy(anchor.href))) return;
      anchor.textContent = "Link copied";
      anchor.classList.add("is-copied");
      window.setTimeout(() => {
        anchor.textContent = "#";
        anchor.classList.remove("is-copied");
      }, COPIED_MS);
    });
  }
}

function followContents(prose: Element, contents: HTMLElement, signal: AbortSignal) {
  const links = [...contents.querySelectorAll<HTMLAnchorElement>("a")];
  const sections = links.map((link) => document.getElementById(decodeURIComponent(link.hash.slice(1)))!);
  const wide = [...prose.querySelectorAll(".figure-wide")];

  const update = () => {
    const line = innerHeight * 0.3;
    const current = sections.findLastIndex((section) => section.getBoundingClientRect().top < line);
    links.forEach((link, i) => {
      if (i === current) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });
    const box = contents.getBoundingClientRect();
    const covered = wide.some((figure) => {
      const { top, bottom } = figure.getBoundingClientRect();
      return top < box.bottom + 16 && bottom > box.top - 16;
    });
    contents.toggleAttribute("data-covered", covered);
  };

  links.forEach((link, i) => {
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      history.replaceState(history.state, "", link.hash);
      scrollTo(sections[i]);
    });
  });
  addEventListener("scroll", update, { passive: true, signal });
  addEventListener("resize", update, { signal });
  update();
}

export function startPost() {
  const prose = document.querySelector("[data-post-header] ~ .columns .prose");
  if (!prose) return;
  const page = new AbortController();
  document.addEventListener("astro:before-swap", () => page.abort(), { once: true });

  addCodeHeads(prose);
  bindAnchors(prose);
  const contents = document.querySelector<HTMLElement>("[data-contents]");
  if (contents) followContents(prose, contents, page.signal);
}
