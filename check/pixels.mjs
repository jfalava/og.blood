// Compares finished cards with what they should look like, worked out with no regard for speed.
//   node check/pixels.mjs [how many cards of each template]
// The reference blurs the mesh pixel by pixel in full precision, puts it behind the art, and has resvg draw the outlines of
// check/layout.mjs four times larger. sharp reads pictures and makes them fit. What counts as close is how close sharp gets when it writes the reference as JPEG with the same settings.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { loadTemplate } from "../wasm/node-pictures.mjs";
import { outliner } from "./outlines.mjs";
import { templates } from "./templates.mjs";

const require = createRequire(import.meta.url);
const sharp = require("sharp");
const { Resvg } = require("@resvg/resvg-js");

const linear = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const display = (l) => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The circles that a seed gives: FNV-1a over it, then mulberry32. */
const circlesOf = ({ colors, circles, width, height, radius, opacity }, seed) => {
  let state = 2166136261;
  for (const c of seed) state = Math.imul(state ^ c.charCodeAt(0), 16777619);
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return Array.from({ length: circles }, () => ({
    color: [...rgb(colors[Math.floor(next() * colors.length)]), 1],
    cx: Math.round(next() * width),
    cy: Math.round(next() * height),
    r: Math.round(radius[0] + next() * radius[1]),
    opacity: Math.round((opacity[0] + next() * opacity[1]) * 100) / 100,
  }));
};

/** The color of a mesh at a pixel of it. As browsers and resvg do, three boxes in linear light stand in for a Gaussian blur. */
const meshOf = (mesh, seed) => {
  const margin = Math.ceil(mesh.blur * 3);
  const [wide, tall] = [mesh.width + 2 * margin, mesh.height + 2 * margin];
  const planes = [0, 1, 2, 3].map(() => new Float64Array(wide * tall));
  for (const { color, cx, cy, r, opacity } of circlesOf(mesh, seed)) {
    for (let y = 0; y < tall; y++) {
      for (let x = 0; x < wide; x++) {
        const cover = Math.min(1, Math.max(0, r - Math.hypot(x + 0.5 - margin - cx, y + 0.5 - margin - cy) + 0.5)) * opacity;
        if (cover > 0) planes.forEach((plane, q) => (plane[y * wide + x] = color[q] * cover + plane[y * wide + x] * (1 - cover)));
      }
    }
  }
  const alpha = planes[3];
  for (const plane of planes.slice(0, 3)) for (let i = 0; i < plane.length; i++) if (alpha[i] > 0) plane[i] = linear(plane[i] / alpha[i]) * alpha[i];
  // Three boxes of an odd width, and as many of the next one as it takes for the blur's variance.
  let low = Math.floor(Math.sqrt(4 * mesh.blur ** 2 + 1));
  if (low % 2 === 0) low--;
  const wider = Math.round((12 * mesh.blur ** 2 - 3 * (low ** 2 - 1)) / ((low + 2) ** 2 - low ** 2));
  const line = new Float64Array(Math.max(wide, tall));
  const blur = (plane, from, step, count) => {
    for (const size of [0, 1, 2].map((i) => (i < wider ? low + 2 : low))) {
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
  const background = rgb(mesh.background);
  return (x, y, q) => {
    const i = (y + margin) * wide + x + margin;
    return background[q] * (1 - alpha[i]) + (alpha[i] > 0 ? display(planes[q][i] / alpha[i]) * alpha[i] : 0);
  };
};

/** Puts the pictures of a card on its pixels. Every place in the templates here has either a top or a bottom in px. */
const addPictures = async (plain, { width, height, pictures }, card) => {
  for (const [name, { left, top, bottom, width: wide, height: tall, radius = 0, fit = "cover" }] of Object.entries(pictures ?? {})) {
    if (!card[name]) continue;
    const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${tall}"><rect width="${wide}" height="${tall}" rx="${radius}"/></svg>`;
    const shape = new Resvg(mask).render().pixels;
    const pixels = await sharp(card[name]).ensureAlpha().resize(wide, tall, { fit, background: "#0000", fastShrinkOnLoad: false }).raw().toBuffer();
    for (let y = 0; y < tall; y++) {
      for (let x = 0; x < Math.min(wide, width - left); x++) {
        const [from, to] = [(y * wide + x) * 4, (((top ?? bottom - tall) + y) * width + left + x) * 3];
        const cover = (pixels[from + 3] * shape[from + 3]) / 255 ** 2;
        for (let q = 0; q < 3; q++) plain[to + q] += (pixels[from + q] - plain[to + q]) * cover;
      }
    }
  }
};

const FINE = 4;
/** A card as it should be. */
const reference = async (template, card, outlines, seed) => {
  const { width, height, art, mesh, texts } = template;
  const { black, white } = ArrayBuffer.isView(art) ? { black: art, white: art } : art;
  const behind = mesh && meshOf(mesh, seed);
  const plain = new Float64Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    for (let q = 0; q < 3; q++) {
      const show = white[i * 4 + q] - black[i * 4 + q];
      plain[i * 3 + q] = black[i * 4 + q] + (show > 0 ? (behind((i % width) - mesh.x, Math.floor(i / width) - mesh.y, q) * show) / 255 : 0);
    }
  }
  await addPictures(plain, template, card);
  const paths = Object.entries(texts).map(([name, { color, opacity = 1 }]) => `<path d="${outlines[name].map(([kind, ...points]) => "MLQ"[kind] + points.join(" ")).join("")}" fill="${color}" opacity="${opacity}"/>`);
  // The texts over black and over white tell their color and how much they cover.
  const [dark, bright] = ["#000", "#fff"].map((fill) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/>${paths.join("")}</svg>`;
    const large = new Resvg(svg, { font: { loadSystemFonts: false }, fitTo: { mode: "zoom", value: FINE } }).render().pixels;
    const out = new Float64Array(width * height * 3);
    for (let y = 0; y < height * FINE; y++) for (let x = 0; x < width * FINE; x++) for (let q = 0; q < 3; q++) out[(Math.floor(y / FINE) * width + Math.floor(x / FINE)) * 3 + q] += large[(y * width * FINE + x) * 4 + q] / FINE ** 2;
    return out;
  });
  return plain.map((value, i) => dark[i] + (value * (bright[i] - dark[i])) / 255);
};

const loss = (pixels, wanted) => 10 * Math.log10((255 ** 2 * pixels.length) / pixels.reduce((sum, value, i) => sum + (value - wanted[i]) ** 2, 0));
/** The largest difference between the averages of 8 by 8 pixels, which is what a wrong color or place would show in. */
const drift = (pixels, wanted, width, height) => {
  let most = 0;
  for (let y = 0; y + 8 <= height; y += 8) {
    for (let x = 0; x + 8 <= width; x += 8) {
      const sums = [0, 0, 0];
      for (let i = 0; i < 64; i++) for (let q = 0; q < 3; q++) sums[q] += pixels[((y + (i >> 3)) * width + x + (i & 7)) * 3 + q] - wanted[((y + (i >> 3)) * width + x + (i & 7)) * 3 + q];
      most = Math.max(most, ...sums.map((sum) => Math.abs(sum) / 64));
    }
  }
  return most;
};

let failed = 0;
for (const { name, template, cards } of templates) {
  const { width, height } = template;
  const draw = loadTemplate(readFileSync(new URL(`../out/${name}.bin`, import.meta.url)));
  const outlines = outliner(name);
  for (const [i, card] of cards.slice(0, Number(process.argv[2] ?? 8)).entries()) {
    const seed = `example.com/${name}/${i}`;
    const wanted = await reference(template, card, outlines(card), seed);
    const file = draw(card, seed);
    const { data: pixels, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.width !== width || info.height !== height) throw new Error(`${name} is ${info.width} by ${info.height}`);
    const theirs = await sharp(Uint8Array.from(wanted, Math.round), { raw: { width, height, channels: 3 } }).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer();
    const best = await sharp(theirs).raw().toBuffer();
    const [ours, sharps, off] = [loss(pixels, wanted), loss(best, wanted), drift(pixels, wanted, width, height)];
    // Letters of overlapping parts, such as the d of Playfair Display, are up to 3.5 levels off where the edges of two parts meet: how
    // much both cover of a pixel gets added up there.
    const bad = sharps - ours > 0.5 || off > 4;
    if (bad) failed++;
    console.log(`${bad ? "BAD " : ""}${name} ${i}: ${ours.toFixed(1)} dB, sharp ${sharps.toFixed(1)}; blocks up to ${off.toFixed(2)} levels off, sharp ${drift(best, wanted, width, height).toFixed(2)}; ${file.length} bytes, sharp ${theirs.length}`);
  }
}
if (failed) process.exit(1);
