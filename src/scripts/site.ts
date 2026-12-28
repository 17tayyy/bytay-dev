import { bindTheme } from "./theme";
import { startReadLine } from "./read-line";
import { startTitle } from "./title";
import { startPageTransitions } from "./page-transitions";

startPageTransitions();
startReadLine();
const title = startTitle();
bindTheme(() => title.tint());
