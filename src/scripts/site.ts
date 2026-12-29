import { bindTheme } from "./theme";
import { startReadLine } from "./read-line";
import { startTitle } from "./title";
import { startPageTransitions } from "./page-transitions";

startPageTransitions();
// Once signed, the mark stays: moving the header to the next page would sign it again.
const mark = document.querySelector("[data-mark]");
mark?.addEventListener("animationend", () => mark.classList.add("signed"), { once: true });
startReadLine();
const title = startTitle();
bindTheme(() => title?.tint());
