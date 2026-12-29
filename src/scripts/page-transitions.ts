import type { TransitionBeforePreparationEvent, TransitionBeforeSwapEvent } from "astro:transitions/client";

// What two pages share gets the same view-transition-name in both, so it travels from
// one to the other instead of being swapped.
const isList = (path: string) => /^\/blog\/(tags\/[^/]+\/)?$/.test(path);
const isPost = (path: string) => /^\/blog\/[^/]+\/$/.test(path);

// The parts of a list of posts that stay put from one topic to another
const LIST_PARTS = ["title-desc", "topics", "first-line"];

let from = "";
let to = "";
let post = "";

// Where the post that one of the pages is about shows up on the page at this path
export function sharedPost(doc: Document, here: string): HTMLElement | null {
  if (!post) return null;
  return doc.querySelector(here === post ? "[data-post-header]" : `[data-post="${post}"]`);
}

function nameShared(doc: Document, here: string) {
  const covers = (scope: ParentNode) => scope.querySelector<HTMLElement>("[data-cover]");
  if (post) {
    const scope = sharedPost(doc, here);
    const cover = scope && covers(scope);
    if (cover) cover.style.viewTransitionName = "post-cover";
  } else if (isList(from) && isList(to)) {
    for (const part of LIST_PARTS) {
      const same = doc.querySelector<HTMLElement>(`.${part}`);
      if (same) same.style.viewTransitionName = part;
    }
    for (const row of doc.querySelectorAll<HTMLElement>("[data-post]")) {
      const cover = covers(row);
      if (cover) cover.style.viewTransitionName = `cover-${row.dataset.post!.split("/")[2]}`;
    }
  }
}

function clearNames() {
  for (const el of document.querySelectorAll<HTMLElement>(["[data-cover]", ...LIST_PARTS.map((part) => `.${part}`)].join()))
    el.style.viewTransitionName = "";
}

function markCurrent() {
  for (const link of document.querySelectorAll<HTMLAnchorElement>(".nav-link")) {
    if (location.pathname.startsWith(new URL(link.href).pathname)) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

export function startPageTransitions() {
  let next = () => document;

  document.addEventListener("astro:before-preparation", (event) => {
    const trip = event as TransitionBeforePreparationEvent;
    from = trip.from.pathname;
    to = trip.to.pathname;
    // Going back from one post to another, it is the one being left that has a place there.
    post = [from, to].filter(isPost).at(trip.direction === "back" ? 0 : -1) ?? "";

    next = () => trip.newDocument;

    // If the site was published again since this tab opened, load the page for real:
    // swapping it in would leave both versions of the scripts running.
    const load = trip.loader;
    trip.loader = async () => {
      await load();
      if (trip.newDocument.documentElement.dataset.build === document.documentElement.dataset.build) return;
      if (trip.navigationType === "traverse") location.reload();
      else location.assign(trip.to);
      await new Promise(() => {});
    };
  });
  document.addEventListener("astro:after-preparation", () => {
    // With no place on the next page, a cover fades with the rest instead of lingering over it.
    if (!post || sharedPost(next(), to)) nameShared(document, from);
  });
  document.addEventListener("astro:before-swap", (event) => {
    const swap = event as TransitionBeforeSwapEvent;
    nameShared(swap.newDocument, to);
    swap.viewTransition.finished.finally(clearNames);
  });
  document.addEventListener("astro:after-swap", markCurrent);
}
