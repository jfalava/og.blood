// Compares where every glyph goes with what Satori draws for today's cards, by the points of all outlines.
//   node check/layout.mjs
import { createRequire } from "node:module";
import { cards } from "./cards.mjs";
import { outlines } from "./outlines.mjs";

const require = createRequire(import.meta.url);
const resvg = require("@resvg/resvg-js");
let svg;
resvg.Resvg = class {
  constructor(source) {
    svg = source;
    throw new Error("layout only");
  }
};
const { createShareCards } = await import(require.resolve("@jfalava/ui-og"));

const ours = (site, card) => {
  const [place, title, description, name, byline] = outlines(site, card);
  return { small: [...place, ...description], title, name, byline };
};
const theirs = () => {
  const found = { small: [], title: [], name: [], byline: [] };
  const names = { "#894019/1": "small", "#382132/1": "title", "#f7d695/1": "name", "#f7d695/0.8": "byline" };
  for (const [, attributes] of svg.replace(/<image[^>]*>/gu, "").matchAll(/<path ([^>]*?)\/?>/gu)) {
    const get = (name) => new RegExp(`(?:^| )${name}="([^"]*)"`, "u").exec(attributes)?.[1];
    const list = found[names[`${get("fill")}/${get("fill-opacity") ?? get("opacity") ?? 1}`]];
    if (!list) continue;
    for (const [, kind, numbers] of get("d").matchAll(/([MLQZ])([^MLQZ]*)/gu)) {
      if (kind !== "Z") list.push([{ M: 0, L: 1, Q: 2 }[kind], ...numbers.match(/-?[\d.]+/gu).map(Number)]);
    }
  }
  return found;
};

let worst = 0;
let failed = 0;
let glyphs = 0;
for (const [site, card] of cards) {
  const draw = await createShareCards(site);
  await draw(card).catch((error) => {
    if (error.message !== "layout only") throw error;
  });
  const want = theirs();
  const got = ours(site, card);
  const wrong = [];
  for (const text of Object.keys(want)) {
    // Theirs repeats a point after a curve that ends a contour.
    const a = got[text];
    const b = want[text].filter(([kind, x, y], i, all) => !(kind === 1 && i > 0 && Math.abs(all[i - 1].at(-2) - x) < 0.01 && Math.abs(all[i - 1].at(-1) - y) < 0.01));
    const c = a.filter(([kind, x, y], i) => !(kind === 1 && Math.abs(Math.round(a[i - 1].at(-2) * 10) - Math.round(x * 10)) < 1 && Math.abs(Math.round(a[i - 1].at(-1) * 10) - Math.round(y * 10)) < 1));
    glyphs += c.filter(([kind]) => kind === 0).length;
    let off = c.length === b.length ? 0 : Infinity;
    if (off === 0) c.forEach((segment, i) => segment.forEach((value, k) => (off = Math.max(off, k === 0 && value !== b[i][0] ? Infinity : Math.abs(value - b[i][k])))));
    if (off < Infinity) worst = Math.max(worst, off);
    if (off > 0.0502) wrong.push(`${text}: ${c.length} parts, want ${b.length}, off by ${off.toFixed(3)} px; starts ${c[0]?.map((v) => +v.toFixed(2))} want ${b[0]}`);
  }
  if (wrong.length > 0) {
    failed++;
    console.log(`${JSON.stringify([site.name, card])}\n  ${wrong.join("\n  ")}`);
  }
}
console.log(`${cards.length - failed} of ${cards.length} cards are the same as Satori's, ${glyphs} contours. The furthest point is ${worst.toFixed(3)} px off, and Satori rounds to 0.1 px.`);
process.exit(failed > 0 ? 1 : 0);
