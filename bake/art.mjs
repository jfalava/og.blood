// Draws the part of a card that never changes and writes it as wasm/art.bin, in the shape og/art.blood reads: the paper as finished
// JPEG blocks, the panel's grain and wave edge as what they do to the mesh behind them, and Huffman tables that suit these cards.
//   node bake/art.mjs
// The art comes from @jfalava/ui-og itself and resvg, so that it is the same as in today's cards.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { cards } from "../check/cards.mjs";

const require = createRequire(import.meta.url);
const resvg = require("@resvg/resvg-js");
const { Resvg } = resvg;

const [WIDTH, HEIGHT] = [1200, 630];
/** Blocks of 8 by 8 pixels: across the paper, across the card, and down. The last row reaches past the card. */
const [PAPER, WIDE, TALL] = [95, 150, 79];
const PANEL = WIDE - PAPER;
const QUALITY = 90;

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
const MESH = /<g filter="url\(#blur\)">.*?<\/g>/su;
if (!MESH.test(art)) throw new Error("ui-og draws its mesh in another way now");
/** The art with one color where the mesh is. */
const flat = (fill) => new Resvg(art.replace(MESH, `<rect width="${PANEL * 8}" height="${HEIGHT}" fill="${fill}"/>`), { font: { loadSystemFonts: false } }).render().pixels;
const [black, white] = [flat("#000"), flat("#fff")];

const YCC = [
  (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b,
  (r, g, b) => -0.168736 * r - 0.331264 * g + 0.5 * b,
  (r, g, b) => 0.5 * r - 0.418688 * g - 0.081312 * b,
];
/** 64 values of a block, by a function of the pixel's place in the picture. */
const block = (bx, by, value) => Array.from({ length: 64 }, (_, i) => value(4 * (Math.min(by * 8 + (i >> 3), HEIGHT - 1) * WIDTH + bx * 8 + (i & 7))));

const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const cosines = Array.from({ length: 64 }, (_, i) => Math.cos(((2 * (i & 7) + 1) * (i >> 3) * Math.PI) / 16) * (i >> 3 ? 0.5 : Math.SQRT1_2 / 2));
const dct = (pixels) => {
  const rows = new Float64Array(64);
  const out = new Float64Array(64);
  for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) rows[y * 8 + u] += pixels[y * 8 + x] * cosines[u * 8 + x];
  for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) for (let y = 0; y < 8; y++) out[v * 8 + u] += rows[y * 8 + u] * cosines[v * 8 + y];
  return out;
};

/** What a JPEG file has in its headers, and how often each Huffman symbol comes up in its picture. */
const inspect = (file) => {
  const quant = [];
  const tables = {};
  let at = 2;
  while (file[at + 1] !== 0xda) {
    const [kind, size] = [file[at + 1], file.readUInt16BE(at + 2)];
    const end = at + 2 + size;
    let p = at + 4;
    if (kind === 0xc2) throw new Error("the reference is a progressive JPEG");
    while (kind === 0xdb && p < end) {
      const table = (quant[file[p]] = []);
      for (let i = 0; i < 64; i++) table[ZIGZAG[i]] = file[p + 1 + i];
      p += 65;
    }
    while (kind === 0xc4 && p < end) {
      const [id, codes] = [file[p], new Map()];
      let [code, symbol] = [0, p + 17];
      for (let length = 1; length <= 16; length++, code *= 2) for (let i = 0; i < file[p + length]; i++) codes.set((code++) + 65536 * length, file[symbol++]);
      tables[id] = codes;
      p = symbol;
    }
    at = end;
  }
  const bits = [];
  for (let p = at + 2 + file.readUInt16BE(at + 2); p < file.length - 2; p++) {
    bits.push(file[p]);
    if (file[p] === 0xff) p++;
  }
  let next = 0;
  const bit = () => (bits[next >> 3] >> (7 - (next++ & 7))) & 1;
  const read = (codes) => {
    for (let [code, length] = [0, 1]; length <= 16; length++) {
      code = code * 2 + bit();
      if (codes.has(code + 65536 * length)) return codes.get(code + 65536 * length);
    }
    throw new Error("the reference can't be read");
  };
  const counts = [0, 1, 2, 3].map(() => new Array(256).fill(0));
  for (let b = 0; b < WIDE * TALL * 3; b++) {
    const chroma = b % 3 > 0 ? 1 : 0;
    const size = read(tables[chroma]);
    counts[chroma * 2][size]++;
    next += size;
    for (let k = 1; k < 64; k++) {
      const symbol = read(tables[16 + chroma]);
      counts[chroma * 2 + 1][symbol]++;
      if (symbol === 0) break;
      k += symbol >> 4;
      next += symbol & 15;
    }
  }
  return { quant, counts };
};

/** A Huffman table for `counts` with codes of up to 16 bits: how many there are of each length, and the symbols by length. */
const huffman = (counts, symbols) => {
  // Every symbol gets a code, as text can need any. One more takes the code of all ones, which JPEG doesn't allow.
  let nodes = [...symbols.map((symbol) => ({ weight: counts[symbol] + 1, symbols: [symbol] })), { weight: 0, symbols: [-1] }];
  const lengths = new Map(nodes.map(({ symbols: [symbol] }) => [symbol, 0]));
  while (nodes.length > 1) {
    nodes.sort((a, b) => b.weight - a.weight);
    const [a, b] = [nodes.pop(), nodes.pop()];
    const both = { weight: a.weight + b.weight, symbols: [...a.symbols, ...b.symbols] };
    for (const symbol of both.symbols) lengths.set(symbol, lengths.get(symbol) + 1);
    nodes.push(both);
  }
  const amounts = new Array(64).fill(0);
  for (const length of lengths.values()) amounts[length]++;
  // As in annex K.3 of the standard: two codes that are too long make room for one, next to a shorter one.
  for (let i = 63; i > 16; i--) {
    while (amounts[i] > 0) {
      let j = i - 2;
      while (amounts[j] === 0) j--;
      amounts[i] -= 2;
      amounts[i - 1]++;
      amounts[j + 1] += 2;
      amounts[j]--;
    }
  }
  let last = 16;
  while (amounts[last] === 0) last--;
  amounts[last]--;
  const sorted = [...symbols].sort((a, b) => lengths.get(a) - lengths.get(b) || counts[b] - counts[a]);
  return { amounts: amounts.slice(1, 17), symbols: sorted };
};

const total = [0, 1, 2, 3].map(() => new Array(256).fill(0));
let quant;
for (const [site, card] of cards.slice(0, 48)) {
  const found = inspect(Buffer.from(await (await createShareCards(site))(card)));
  quant = found.quant;
  found.counts.forEach((counts, table) => counts.forEach((count, symbol) => (total[table][symbol] += count)));
}
const sizes = Array.from({ length: 12 }, (_, i) => i);
const pairs = [0, 0xf0, ...Array.from({ length: 160 }, (_, i) => ((i / 10) << 4) | ((i % 10) + 1))];
const tables = total.map((counts, i) => huffman(counts, i % 2 ? pairs : sizes));
const codes = tables.map(({ amounts, symbols }) => {
  const out = new Map();
  let [code, at] = [0, 0];
  amounts.forEach((amount, i) => {
    for (let k = 0; k < amount; k++) out.set(symbols[at++], [code++, i + 1]);
    code *= 2;
  });
  return out;
});

// The paper: every block's pixels for where text goes, and its bits for where it doesn't.
const pixels = new Int8Array(PAPER * TALL * 192);
const starts = new Uint32Array(PAPER * TALL * 3 + 1);
const levels = new Int16Array(PAPER * TALL * 3);
const bits = [];
const write = (value, length) => {
  for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
};
const put = (table, symbol, value = 0, size = 0) => {
  write(...codes[table].get(symbol));
  write(value < 0 ? value + (1 << size) - 1 : value, size);
};
const sizeOf = (value) => 32 - Math.clz32(Math.abs(value));
for (let b = 0; b < PAPER * TALL; b++) {
  for (let q = 0; q < 3; q++) {
    const values = block(b % PAPER, Math.floor(b / PAPER), (i) => Math.round(YCC[q](black[i], black[i + 1], black[i + 2]) - (q ? 0 : 128)));
    pixels.set(values, (b * 3 + q) * 64);
    const table = q ? 2 : 0;
    const coefficients = dct(values).map((value, i) => Math.round(value / quant[q ? 1 : 0][i]));
    starts[b * 3 + q] = bits.length;
    levels[b * 3 + q] = coefficients[0];
    // Rows start from 0, as what comes before them is the panel's.
    const difference = coefficients[0] - (b % PAPER ? levels[b * 3 + q - 3] : 0);
    put(table, sizeOf(difference), difference, sizeOf(difference));
    let run = 0;
    for (let k = 1; k < 64; k++) {
      const value = coefficients[ZIGZAG[k]];
      if (value === 0) {
        run++;
        continue;
      }
      for (; run > 15; run -= 16) put(table + 1, 0xf0);
      put(table + 1, (run << 4) | sizeOf(value), value, sizeOf(value));
      run = 0;
    }
    if (run > 0) put(table + 1, 0);
  }
}
starts[PAPER * TALL * 3] = bits.length;
const packed = Buffer.alloc((bits.length >> 3) + 9);
bits.forEach((bit, i) => (packed[i >> 3] |= bit << (7 - (i & 7))));

// The panel: a pixel is `add` plus the mesh times `show` / 255. Only the wave, in the first column of blocks, adds any color.
const add = new Uint8Array(PANEL * TALL * 64);
const show = new Uint8Array(PANEL * TALL * 64);
const edge = new Int8Array(TALL * 128);
// The rest of it also as coefficients, for a mesh that hardly changes within a block: pairs of a constant and what to multiply
// by the mesh, both divided by the quantizer, in JPEG's zigzag order. The first of a block is left out, as `means` has it: `add`
// and `show` on average.
const grain = new Int16Array((PANEL - 1) * TALL * 128);
const means = new Float32Array((PANEL - 1) * TALL * 2);
const fixed = (value) => {
  const rounded = Math.round(value);
  if (Math.abs(rounded) > 32767) throw new Error("the grain is too strong for 16 bits");
  return rounded;
};
for (let by = 0; by < TALL; by++) {
  for (let bx = 0; bx < PANEL; bx++) {
    const at = (by * PANEL + bx) * 64;
    const adds = [0, 1, 2].map((q) => block(PAPER + bx, by, (i) => Math.round(YCC[q](black[i], black[i + 1], black[i + 2]))));
    const shows = block(PAPER + bx, by, (i) => white[i] - black[i]);
    add.set(adds[0], at);
    show.set(shows, at);
    if (bx === 0) {
      edge.set([...adds[1], ...adds[2]], by * 128);
      continue;
    }
    if ([...adds[1], ...adds[2]].some((value) => value !== 0)) throw new Error("the grain has colors");
    const b = by * (PANEL - 1) + bx - 1;
    const [a, s] = [dct(adds[0]), dct(shows.map((value) => value / 255))];
    means.set([a[0] / 8, s[0] / 8], b * 2);
    for (let k = 1; k < 64; k++) {
      const i = ZIGZAG[k];
      grain.set([fixed((a[i] / quant[0][i]) * 2 ** 11), fixed((s[i] / quant[0][i]) * 2 ** 19)], b * 128 + k * 2);
    }
  }
}

const sections = [
  Uint8Array.from(quant.flat()),
  ...tables.flatMap(({ amounts, symbols }) => [Uint8Array.from([...amounts, ...symbols])]),
  levels, starts, packed, pixels, add, show, edge, grain, means,
].map((values) => Buffer.from(values.buffer, values.byteOffset, values.byteLength));
const head = Buffer.alloc(16 + 4 * sections.length + 16);
head.write("og.blood art 1\n");
let size = Math.ceil(head.length / 16) * 16;
const file = [Buffer.concat([head], size)];
sections.forEach((bytes, i) => {
  file[0].writeUInt32LE(size, 16 + i * 4);
  const padded = Math.ceil(bytes.length / 16) * 16;
  file.push(Buffer.concat([bytes], padded));
  size += padded;
});
writeFileSync(new URL("../wasm/art.bin", import.meta.url), Buffer.concat(file));
console.log(`${size} bytes: ${sections.map((bytes) => bytes.length).join(", ")}`);
