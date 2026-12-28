import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  existsSync,
} from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import matter from "gray-matter";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

const figtree = (weight) =>
  readFileSync(resolve(root, `node_modules/@fontsource/figtree/files/figtree-latin-${weight}-normal.woff`));

function h(type, props, ...children) {
  return {
    $$typeof: Symbol.for("react.element"),
    type,
    key: null,
    ref: null,
    props: {
      ...(props ?? {}),
      children:
        children.length === 0
          ? undefined
          : children.length === 1
            ? children[0]
            : children,
    },
    _owner: null,
  };
}

const WIDTH = 1200;
const HEIGHT = 630;

// The dark theme's colors
const BG = "#000000";
const INK = "#ffffff";
const MUT = "#969696";
const SOFT = "#131313";
const LINE = "#2e2e2e";
const ORANGE = "#f97316";

const FONTS = [
  { name: "Figtree", data: figtree(400), weight: 400, style: "normal" },
  { name: "Figtree", data: figtree(700), weight: 700, style: "normal" },
];

async function renderPng(element) {
  const svg = await satori(element, {
    width: WIDTH,
    height: HEIGHT,
    fonts: FONTS,
  });
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: WIDTH } });
  return resvg.render().asPng();
}

// The name as the home page draws it: each cell of a grid becomes a dot as big as
// the ink it covers.
async function renderSiteOg() {
  const cell = 6;
  const svg = await satori(
    h(
      "div",
      {
        style: {
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          paddingLeft: 60,
          paddingBottom: 60,
          color: "#000",
          fontFamily: "Figtree",
          fontSize: 143,
          fontWeight: 700,
          letterSpacing: "-2.1px",
          whiteSpace: "nowrap",
        },
      },
      "Oscar Fernandez",
    ),
    { width: WIDTH, height: HEIGHT, fonts: FONTS },
  );
  const { pixels, width } = new Resvg(svg).render();

  let dots = "";
  for (let y = 0; y < HEIGHT; y += cell) {
    for (let x = 0; x < WIDTH; x += cell) {
      let ink = 0;
      for (let j = 0; j < cell; j++)
        for (let i = 0; i < cell; i++) ink += pixels[((y + j) * width + x + i) * 4 + 3];
      ink /= 255 * cell * cell;
      if (ink < 0.1) continue;
      dots += `<circle cx="${x + cell / 2}" cy="${y + cell / 2}" r="${(Math.sqrt(ink) * cell * 0.5).toFixed(2)}"/>`;
    }
  }

  const caption = await satori(
    h(
      "div",
      {
        style: {
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          padding: "0 60px 54px",
          color: MUT,
          fontFamily: "Figtree",
          fontSize: 32,
          letterSpacing: "-0.4px",
        },
      },
      h("div", {}, "Co-founder & CTO at Intake"),
      h("div", {}, "bytay.dev"),
    ),
    { width: WIDTH, height: HEIGHT, fonts: FONTS },
  );
  const page = caption.replace(
    /(<svg[^>]*>)/,
    `$1<rect width="${WIDTH}" height="${HEIGHT}" fill="${BG}"/><g fill="${INK}">${dots}</g>`,
  );
  return new Resvg(page).render().asPng();
}

function buildPostOg(title) {
  return h(
    "div",
    {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: BG,
        padding: "64px 60px 54px",
        fontFamily: "Figtree",
      },
    },
    h(
      "div",
      { style: { fontSize: 76, fontWeight: 700, color: INK, letterSpacing: "-2.6px", lineHeight: 1.04 } },
      title,
    ),
    h(
      "div",
      { style: { display: "flex", justifyContent: "space-between", fontSize: 32, color: MUT, letterSpacing: "-0.4px" } },
      h("div", {}, "Oscar Fernandez"),
      h("div", {}, "bytay.dev"),
    ),
  );
}

console.log("Generating OG images...\n");

const siteOgPath = resolve(root, "public", "og.png");
writeFileSync(siteOgPath, await renderSiteOg());
console.log(`  ✓ og.png`);

const blogDir = resolve(root, "src", "content", "blog");
const outDir = resolve(root, "public", "og", "blog");
mkdirSync(outDir, { recursive: true });

const posts = readdirSync(blogDir)
  .filter((f) => /\.mdx?$/.test(f))
  .map((f) => {
    const raw = readFileSync(resolve(blogDir, f), "utf-8");
    const { data } = matter(raw);
    const slug = f.replace(/\.mdx?$/, "");
    return { slug, title: data.title, draft: data.draft };
  })
  .filter((p) => !p.draft);

// What global.css gives the classes the cover SVGs draw with
const COVER_STYLE = `<style>
  .ill-bg { fill: ${SOFT} } .ill-paper { fill: ${BG} }
  .ill-fill, .ill-text { fill: ${INK} } .ill-accent, .fig-bar { fill: ${ORANGE} }
  .ill-fill-2, .ill-text-2, .ill-text-3 { fill: ${MUT} }
  .ill-accent-dim { fill: rgba(249, 115, 22, 0.08) } .fig-bar-2 { fill: #533b2b }
  .ill-line { fill: none; stroke: ${INK} } .ill-line-accent { fill: none; stroke: ${ORANGE} }
  .ill-line-2 { fill: none; stroke: ${MUT} } .ill-line-3 { fill: none; stroke: ${LINE} }
</style>`;

function renderCover(path) {
  const svg = readFileSync(path, "utf-8").replace(/(<svg[^>]*>)/, `$1${COVER_STYLE}`);
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: WIDTH },
    background: BG,
  });
  return resvg.render().asPng();
}

for (const post of posts) {
  const coverPath = resolve(root, "src", "assets", "blog", post.slug, "cover.svg");
  if (existsSync(coverPath)) {
    writeFileSync(resolve(outDir, `${post.slug}.png`), renderCover(coverPath));
    console.log(`  ✓ og/blog/${post.slug}.png (cover)`);
    continue;
  }
  const png = await renderPng(buildPostOg(post.title));
  writeFileSync(resolve(outDir, `${post.slug}.png`), png);
  console.log(`  ✓ og/blog/${post.slug}.png`);
}

console.log(`\n✓ Generated ${posts.length + 1} OG images`);
