// Compares where every glyph goes with what Satori draws for the same layout, by the points of all outlines.
//   node check/layout.mjs
import satori from "satori";
import { outliner } from "./outlines.mjs";
import { templates } from "./templates.mjs";

const fontsOf = ({ fonts }) => Object.entries(fonts).map(([name, data]) => ({ name, data, weight: 400, style: "normal" }));

/** The first of a text's sizes at which it fits, from sizes that Satori measures. */
const sizeOf = async (template, name, words) => {
  const { font, size, spacing = 0, leading, lines, width, slack = 0 } = template.texts[name];
  if (!words) return size[0];
  const measure = async (text, style, width) => {
    let found = { width: 0, height: 0 };
    const node = { type: "div", props: { style: { fontFamily: font, letterSpacing: `${spacing}em`, lineHeight: leading, ...style }, children: text } };
    const all = { type: "div", props: { style: { display: "flex", width }, children: node } };
    await satori(all, { width, fonts: fontsOf(template), embedFont: false, onNodeDetected: (box) => box.textContent === text && box.height >= found.height && (found = box) });
    return found;
  };
  let widest = 0;
  for (const word of words.split(" ")) widest = Math.max(widest, (await measure(word, { fontSize: 100, whiteSpace: "nowrap", flexShrink: 0 }, 9999)).width / 100);
  for (const s of size) {
    if (widest * s > width - slack) continue;
    const { height } = await measure(words, { fontSize: s, display: "block", width }, width);
    if (Math.round(height / (s * leading)) <= lines) return s;
  }
  return size.at(-1);
};

/** The outlines of each text in Satori's SVG, by its color and opacity. */
const read = (svg, { texts }) => {
  const names = Object.fromEntries(Object.entries(texts).map(([name, { color, opacity = 1 }]) => [`${color}/${opacity}`, name]));
  const found = Object.fromEntries(Object.keys(texts).map((name) => [name, []]));
  for (const [, attributes] of svg.matchAll(/<path ([^>]*?)\/?>/gu)) {
    const get = (name) => new RegExp(`(?:^| )${name}="([^"]*)"`, "u").exec(attributes)?.[1];
    const list = found[names[`${get("fill")}/${get("fill-opacity") ?? get("opacity") ?? 1}`]];
    if (!list) continue;
    for (const [, kind, numbers] of get("d").matchAll(/([MLQZ])([^MLQZ]*)/gu)) {
      if (kind !== "Z") list.push([{ M: 0, L: 1, Q: 2 }[kind], ...numbers.match(/-?[\d.]+/gu).map(Number)]);
    }
  }
  return found;
};

/** How far apart two outlines are at most, in px. */
const apart = (ours, theirs) => {
  // Satori adds lines to where a curve already ended, and leaves out some that its rounding makes this short.
  const tiny = (segments, i) => segments[i]?.[0] === 1 && Math.hypot(segments[i][1] - segments[i - 1].at(-2), segments[i][2] - segments[i - 1].at(-1)) < 0.16;
  let [most, i, j] = [0, 0, 0];
  while (i < ours.length || j < theirs.length) {
    const far = ours[i]?.[0] === theirs[j]?.[0] ? Math.max(...ours[i].map((value, k) => Math.abs(value - theirs[j][k]))) : Infinity;
    if (far > 0.0502 && tiny(theirs, j)) j++;
    else if (far > 0.0502 && tiny(ours, i)) i++;
    else {
      if (far === Infinity) return far;
      most = Math.max(most, far);
      i++;
      j++;
    }
  }
  return most;
};

let [worst, failed, contours, total] = [0, 0, 0, 0];
for (const { name, template, cards, satori: tree } of templates) {
  const outlines = outliner(name);
  const sized = Object.keys(template.texts).find((text) => Array.isArray(template.texts[text].size));
  for (const card of cards) {
    const size = sized && (await sizeOf(template, sized, card[sized]));
    const svg = await satori(tree(card, size), { width: template.width, height: template.height, fonts: fontsOf(template) });
    const [want, got] = [read(svg, template), outlines(card)];
    const wrong = [];
    for (const text of Object.keys(want)) {
      contours += got[text].filter(([kind]) => kind === 0).length;
      const off = apart(got[text], want[text]);
      if (off < Infinity) worst = Math.max(worst, off);
      if (off > 0.0502) wrong.push(`${text} is off by ${off.toFixed(3)} px; it starts ${got[text][0]?.map((v) => +v.toFixed(2))}, want ${want[text][0]}`);
    }
    total++;
    if (wrong.length > 0) {
      failed++;
      console.log(`${name} ${JSON.stringify(card)}\n  ${wrong.join("\n  ")}`);
    }
  }
}
console.log(`${total - failed} of ${total} cards are the same as Satori's, ${contours} contours. The furthest point is ${worst.toFixed(3)} px off, and Satori rounds to 0.1 px.`);
process.exit(failed > 0 ? 1 : 0);
