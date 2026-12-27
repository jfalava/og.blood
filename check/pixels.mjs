// Compares finished cards with what @jfalava/ui-og draws before it writes a JPEG file.
//   node check/pixels.mjs [how many cards]
// It leaves out three things that make today's cards less exact, as they would hide mistakes: resvg rounds the mesh to 8 bits six
// times, which shows as bands, and tells from only 4 by 4 points how much of a pixel text covers, and Satori rounds outlines to
// 0.1 px. So the reference has a mesh in full precision, and resvg draws the outlines of check/layout.mjs, which are where Satori
// has them, four times larger. What counts as close is how close sharp gets with the same settings.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { loadTheme } from "../wasm/node.mjs";
import { cards, texts } from "./cards.mjs";
import { outlines } from "./outlines.mjs";

const require = createRequire(import.meta.url);
const draw = loadTheme(readFileSync(new URL("../out/theme.bin", import.meta.url)));
const sharp = require("sharp");
const resvg = require("@resvg/resvg-js");
const { Resvg } = resvg;
const [WIDTH, HEIGHT, PANEL] = [1200, 630, 760];

let source;
resvg.Resvg = class extends Resvg {
  constructor(svg, options) {
    super(svg, options);
    source = svg;
  }
};
const { createShareCards: theirs } = await import(require.resolve("@jfalava/ui-og"));

const linear = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const display = (l) => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The panel's mesh from the circles in its SVG, blurred pixel by pixel as resvg does, but without rounding. */
const mesh = (svg) => {
  const margin = 200;
  const [wide, tall] = [WIDTH - PANEL + 2 * margin, HEIGHT + 2 * margin];
  const planes = [0, 1, 2, 3].map(() => new Float64Array(wide * tall));
  for (const [, cx, cy, r, fill, opacity] of svg.matchAll(/<circle cx="(.*?)" cy="(.*?)" r="(.*?)" fill="(.*?)" opacity="(.*?)"\/>/gu)) {
    const color = [...rgb(fill), 1];
    for (let y = 0; y < tall; y++) {
      for (let x = 0; x < wide; x++) {
        const cover = Math.min(1, Math.max(0, r - Math.hypot(x + 0.5 - margin - cx, y + 0.5 - margin - cy) + 0.5)) * opacity;
        if (cover > 0) planes.forEach((plane, q) => (plane[y * wide + x] = color[q] * cover + plane[y * wide + x] * (1 - cover)));
      }
    }
  }
  const alpha = planes[3];
  for (const plane of planes.slice(0, 3)) for (let i = 0; i < plane.length; i++) if (alpha[i] > 0) plane[i] = linear(plane[i] / alpha[i]) * alpha[i];
  const line = new Float64Array(Math.max(wide, tall));
  const blur = (plane, from, step, count) => {
    for (const size of [113, 113, 115]) {
      const reach = (size - 1) / 2;
      let sum = 0;
      for (let i = 0; i < count; i++) line[i] = plane[from + i * step];
      for (let i = 0; i < reach; i++) sum += line[i];
      for (let i = 0; i < count; i++) {
        sum += (i + reach < count ? line[i + reach] : 0) - (i > reach ? line[i - reach - 1] : 0);
        plane[from + i * step] = sum / size;
      }
    }
  };
  for (const plane of planes) {
    for (let y = 0; y < tall; y++) blur(plane, y * wide, 1, wide);
    for (let x = 0; x < wide; x++) blur(plane, x, wide, tall);
  }
  const background = rgb(/<rect [^>]*fill="(#\w+)"/u.exec(svg)[1]);
  return (x, y, q) => {
    const i = (y + margin) * wide + x + margin;
    return background[q] * (1 - alpha[i]) + (alpha[i] > 0 ? display(planes[q][i] / alpha[i]) * alpha[i] : 0);
  };
};

const render = (svg, scale = 1) => new Resvg(svg, { font: { loadSystemFonts: false }, fitTo: { mode: "zoom", value: scale } }).render().pixels;

const ART = /data:image\/svg\+xml;base64,([^"]+)"/u;

/** The card in `svg` with the mesh in full precision. `text` draws an SVG file `fine` times larger, which then gets averaged. */
const references = (svg) => {
  const art = Buffer.from(ART.exec(svg)[1], "base64").toString();
  const [dark, bright] = ["#000", "#fff"].map((fill) => render(art.replace(/<g filter="url\(#blur\)">.*?<\/g>/su, `<rect width="${WIDTH - PANEL}" height="${HEIGHT}" fill="${fill}"/>`)));
  const behind = mesh(art);
  const plain = new Float64Array(WIDTH * HEIGHT * 3);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    const x = i % WIDTH;
    for (let q = 0; q < 3; q++) plain[i * 3 + q] = dark[i * 4 + q] + (x < PANEL ? 0 : (behind(x - PANEL, (i - x) / WIDTH, q) * (bright[i * 4 + q] - dark[i * 4 + q])) / 255);
  }
  return (text, fine) => {
    // The text over black and over white tells its color and how much it covers.
    const [black, white] = ["#000", "#fff"].map((fill) => {
      const back = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><rect width="${WIDTH}" height="${HEIGHT}" fill="${fill}"/></svg>`;
      const large = render(text(Buffer.from(back).toString("base64")), fine);
      const out = new Float64Array(WIDTH * HEIGHT * 3);
      for (let y = 0; y < HEIGHT * fine; y++) for (let x = 0; x < WIDTH * fine; x++) for (let q = 0; q < 3; q++) out[(Math.floor(y / fine) * WIDTH + Math.floor(x / fine)) * 3 + q] += large[(y * WIDTH * fine + x) * 4 + q] / fine ** 2;
      return out;
    });
    return plain.map((value, i) => black[i] + (value * (white[i] - black[i])) / 255);
  };
};

const loss = (pixels, wanted, from, to) => {
  let sum = 0;
  for (let y = 0; y < HEIGHT; y++) for (let i = (y * WIDTH + from) * 3; i < (y * WIDTH + to) * 3; i++) sum += (pixels[i] - wanted[i]) ** 2;
  return 10 * Math.log10((255 ** 2 * (to - from) * HEIGHT * 3) / sum);
};
/** The largest difference between the averages of 8 by 8 pixels, which is what a wrong color or place would show in. */
const drift = (pixels, wanted, from) => {
  let most = 0;
  for (let y = 0; y + 8 <= HEIGHT; y += 8) {
    for (let x = from; x < WIDTH; x += 8) {
      const sums = [0, 0, 0];
      for (let i = 0; i < 64; i++) for (let q = 0; q < 3; q++) sums[q] += pixels[((y + (i >> 3)) * WIDTH + x + (i & 7)) * 3 + q] - wanted[((y + (i >> 3)) * WIDTH + x + (i & 7)) * 3 + q];
      most = Math.max(most, ...sums.map((sum) => Math.abs(sum) / 64));
    }
  }
  return most;
};
/** Where the paper ends in every row, by how much of it the pixels around the wave show in green. */
const edge = (pixels) =>
  Array.from({ length: HEIGHT }, (_, y) => {
    const green = (x) => pixels[(y * WIDTH + x) * 3 + 1];
    const panel = (green(770) + green(771) + green(772)) / 3;
    let end = 758;
    for (let x = 758; x < 770; x++) end += Math.min(1, Math.max(0, (green(x) - panel) / (239 - panel)));
    return end;
  });
const apart = (a, b) => Math.sqrt(a.reduce((sum, value, i) => sum + (value - b[i]) ** 2, 0) / a.length);

/** What is left of some pixels after sharp has written them with ui-og's settings. */
const encoded = async (pixels) => {
  const file = await sharp(Uint8Array.from(pixels, Math.round), { raw: { width: WIDTH, height: HEIGHT, channels: 3 } }).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer();
  return sharp(file).raw().toBuffer();
};

let failed = 0;
const worst = { paper: 0, today: 0, panel: 0, drift: 0, edge: 0, size: 0 };
for (const [i, [site, card]] of cards.slice(0, Number(process.argv[2] ?? 24)).entries()) {
  const today = await (await theirs(site))(card);
  const make = references(source);
  const paths = outlines(site, card).map((segments, i) => {
    const d = segments.map(([kind, ...points]) => "MLQ"[kind] + points.join(" ")).join("");
    return `<path d="${d}" fill="${["#894019", "#382132", "#894019", "#f7d695", "#f7d695"][i]}" opacity="${i === 4 ? 0.8 : 1}"/>`;
  });
  const wanted = make((back) => `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><image width="${WIDTH}" height="${HEIGHT}" href="data:image/svg+xml;base64,${back}"/>${paths.join("")}</svg>`, 4);
  const file = draw(texts(site, card));
  const pixels = await sharp(file).removeAlpha().raw().toBuffer();
  const best = await encoded(wanted);
  const coarse = make((back) => source.replace(ART.exec(source)[1], back), 1);
  const [ends, wave] = [edge(pixels), edge(wanted)];
  const found = {
    paper: loss(best, wanted, 0, PANEL) - loss(pixels, wanted, 0, PANEL),
    today: loss(await encoded(coarse), coarse, 0, PANEL) - loss(pixels, coarse, 0, PANEL),
    panel: loss(best, wanted, PANEL, WIDTH) - loss(pixels, wanted, PANEL, WIDTH),
    drift: drift(pixels, wanted, 0),
    edge: apart(ends, wave),
    size: file.length / today.length,
  };
  const bad = found.paper > 0.5 || found.panel > 0.5 || found.drift > 2.5 || found.edge > 0.1 || file.length > 600_000;
  if (bad) failed++;
  for (const key in worst) worst[key] = Math.max(worst[key], found[key]);
  console.log(
    `${bad ? "BAD " : ""}${i}: paper ${loss(pixels, wanted, 0, PANEL).toFixed(1)} dB, sharp ${loss(best, wanted, 0, PANEL).toFixed(1)}, ${found.today.toFixed(1)} apart with today's text; panel ${loss(pixels, wanted, PANEL, WIDTH).toFixed(1)}, sharp ${loss(best, wanted, PANEL, WIDTH).toFixed(1)}; ` +
      `blocks up to ${found.drift.toFixed(2)} levels off, sharp ${drift(best, wanted, 0).toFixed(2)}; wave ${found.edge.toFixed(3)} px off, sharp ${apart(edge(best), wave).toFixed(3)}; ${file.length} bytes, today ${today.length}`,
  );
}
console.log("worst:", Object.entries(worst).map(([key, value]) => `${key} ${value.toFixed(3)}`).join(", "));
if (failed) process.exit(1);
