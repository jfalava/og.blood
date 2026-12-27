// Bakes out/theme.bin, the theme all checks use: the look of @jfalava/ui-og 0.6.0, the last version that draws with Satori, which the
// checks compare with. The colors and fonts come from its brand package, and the art from ui-og itself.
//   node check/theme.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { bake } from "../wasm/bake.mjs";

const require = createRequire(import.meta.url);
const resvg = require("@resvg/resvg-js");
const { Resvg } = resvg;
const { light, dark } = require("@jfalava/ui-brand/tokens.json").color;
const font = (name) => readFileSync(require.resolve(`@jfalava/ui-brand/ttf/IBMPlexSans-${name}.ttf`));

// ui-og hands resvg the art as a picture inside the card's SVG, so this gets it without copying any of its code.
let source;
resvg.Resvg = class extends Resvg {
  constructor(svg, options) {
    super(svg, options);
    source = svg;
  }
};
const { createShareCards } = await import(require.resolve("@jfalava/ui-og"));
await (await createShareCards({ url: "https://jfa.dev", name: "" }))({ path: "/", title: "" });
const art = Buffer.from(/data:image\/svg\+xml;base64,([^"]+)"/u.exec(source)[1], "base64").toString();
const flat = (fill) => new Resvg(art.replace(/<g filter="url\(#blur\)">.*?<\/g>/su, `<rect width="440" height="630" fill="${fill}"/>`), { font: { loadSystemFonts: false } }).render().pixels;

const muted = light["muted-foreground"].hex;
export const theme = {
  regular: font("Regular"),
  semibold: font("SemiBold"),
  art: { black: flat("#000"), white: flat("#fff") },
  mesh: { background: dark.background.hex, colors: [light.primary.hex, light.ring.hex, dark.accent.hex, dark.background.hex], circles: 5, radius: [0.25, 0.35], opacity: [0.55, 0.4] },
  paper: { left: 72, top: 64, bottom: 570, width: 620, gap: 28 },
  panel: { left: 808, bottom: 574, gap: 8 },
  place: { size: 20, spacing: 0.04, leading: 1.2, color: muted },
  title: { sizes: [120, 108, 96, 84, 72, 64, 56, 48, 40], spacing: -0.05, leading: 0.95, lines: 3, color: light.foreground.hex },
  description: { size: 28, leading: 1.35, lines: 2, color: muted },
  name: { size: 30, spacing: -0.02, color: dark.foreground.hex },
  byline: { size: 30, spacing: -0.02, color: dark.foreground.hex, opacity: 0.8 },
};
mkdirSync(new URL("../out/", import.meta.url), { recursive: true });
writeFileSync(new URL("../out/theme.bin", import.meta.url), bake(theme));
