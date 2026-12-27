// Makes a theme: the one file that has everything a brand decides about its cards. For Node.js and Bun, when a site or package is built.
// The part of a card that never changes is drawn ahead of time, in the shape og/art.blood reads: the paper as finished JPEG blocks,
// the panel's grain and wave edge as what they do to the mesh behind them, and Huffman tables that suit the theme's cards.
import { loadTheme } from "./node.mjs";

const [WIDTH, HEIGHT] = [1200, 630];
/** Blocks of 8 by 8 pixels: across the paper, across the card, and down. The last row reaches past the card. */
const [PAPER, WIDE, TALL] = [95, 150, 79];
const PANEL = WIDE - PAPER;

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


/** The JPEG standard's quantizers for luma and chroma, at quality 90. */
const quant = [
  [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99],
  [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, ...new Array(38).fill(99)],
].map((table) => table.map((value) => Math.floor((value * 20 + 50) / 100)));

/** How often each Huffman symbol comes up in a card: for DC and AC of luma, then of chroma. */
const countSymbols = (file) => {
  const tables = {};
  let at = 2;
  while (file[at + 1] !== 0xda) {
    const [kind, size] = [file[at + 1], file.readUInt16BE(at + 2)];
    const end = at + 2 + size;
    let p = at + 4;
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
    throw new Error("the card can't be read");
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
  return counts;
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

/** The art of a card from its pixels with black and with white where the mesh is. `counts` is how often each Huffman symbol comes up. */
const bakeArt = ({ black, white }, counts) => {
  const sizes = Array.from({ length: 12 }, (_, i) => i);
  const pairs = [0, 0xf0, ...Array.from({ length: 160 }, (_, i) => ((i / 10) << 4) | ((i % 10) + 1))];
  const tables = counts.map((counts, i) => huffman(counts, i % 2 ? pairs : sizes));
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

  return pack("og.blood art 1\n", 4, [
    Uint8Array.from(quant.flat()),
    ...tables.map(({ amounts, symbols }) => Uint8Array.from([...amounts, ...symbols])),
    levels, starts, packed, pixels, add, show, edge, grain, means,
  ]);
};

/** Sections after a header, each at a multiple of 16 bytes. The header has where they start and, in entries of 8 bytes, how long they are. */
const pack = (name, entry, sections) => {
  const parts = sections.map((values) => Buffer.from(values.buffer, values.byteOffset, values.byteLength));
  const padded = (size) => Math.ceil(size / 16) * 16;
  let size = padded(16 + entry * parts.length);
  const head = Buffer.alloc(size);
  head.write(name);
  const file = [head];
  parts.forEach((bytes, i) => {
    head.writeUInt32LE(size, 16 + i * entry);
    if (entry === 8) head.writeUInt32LE(bytes.length, 20 + i * entry);
    file.push(Buffer.concat([bytes], padded(bytes.length)));
    size += padded(bytes.length);
  });
  return Buffer.concat(file);
};

const rgb = (hex) => {
  if (!/^#[\da-f]{6}$/iu.test(hex)) throw new Error(`og: ${hex} isn't a color such as #1b1924`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
};
const look = ({ size = 0, spacing = 0, leading = 0, color, opacity = 1 }) => [size, spacing, leading, ...rgb(color), opacity];

/** Every number of a theme, in the order card/theme.blood reads them. */
const numbers = ({ mesh, paper, panel, place, description, title, name, byline }) => [
  ...rgb(mesh.background), mesh.circles, ...mesh.radius, ...mesh.opacity, mesh.colors.length, ...mesh.colors.flatMap(rgb),
  paper.left, paper.top, paper.bottom, paper.width, paper.gap,
  panel.left, panel.bottom, panel.gap,
  ...look(place),
  ...look(description), description.lines,
  ...look(title), title.lines,
  ...look(name),
  ...look(byline),
  title.sizes.length, ...title.sizes,
];

/** Cards of many lengths, to fit the Huffman tables to. */
const samples = () => {
  const words = "It was a bright cold day in April, and the clocks were striking thirteen. AV To We Type-safe (stop) — ever: 1,234.5 %".split(" ");
  let state = 7;
  const random = (n) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
  const sentence = (n) => Array.from({ length: n }, () => words[random(words.length)]).join(" ");
  return Array.from({ length: 48 }, (_, i) => ({
    seed: `example.com/${i}`,
    place: `example.com / ${sentence(1 + (i % 4))}`,
    title: sentence(1 + (i % 12)),
    description: i % 5 ? sentence(4 + random(30)) : "",
    name: sentence(1),
    byline: sentence(2),
  }));
};

/**
 * How a text looks. `size` is in px, `spacing` between letters and `leading`, the height of a line, are in ems. Without a leading, the
 * font has its own. Colors are like `#1b1924`.
 * @typedef {{ size: number, spacing?: number, leading?: number, color: string, opacity?: number }} Look
 */

/**
 * @typedef {object} Theme
 * @property {Uint8Array} regular A TrueType font, for the place, the description and the byline.
 * @property {Uint8Array} semibold A TrueType font, for the title and the name.
 * @property {{ black: Uint8Array, white: Uint8Array }} art The card without text as 1200 by 630 RGBA pixels, with black and with white where
 *   the mesh is. The paper is on the left. The panel starts at 760 px, and can only have gray over the mesh after its first 8 px.
 * @property {{ background: string, colors: string[], circles: number, radius: [number, number], opacity: [number, number] }} mesh Blurred
 *   circles in random colors of these. A radius, as a part of the card's height, and an opacity are the first number plus up to the second.
 * @property {{ left: number, top: number, bottom: number, width: number, gap: number }} paper Where its texts go, in px from the card's corner.
 * @property {{ left: number, bottom: number, gap: number }} panel Where the name and the byline go.
 * @property {Look} place
 * @property {Omit<Look, "size"> & { sizes: number[], lines: number }} title Gets the first size at which it fits in so many lines.
 * @property {Look & { lines: number }} description
 * @property {Look} name
 * @property {Look} byline
 */

/**
 * Makes the file that `loadTheme` takes.
 *
 * @param {Theme} theme
 * @returns {Uint8Array<ArrayBuffer>}
 */
export const bake = (theme) => {
  for (const pixels of [theme.art.black, theme.art.white]) if (pixels.length !== WIDTH * HEIGHT * 4) throw new Error("og: the art has to be 1200 by 630 RGBA pixels");
  const values = Float64Array.from(numbers(theme));
  if (values.some((value) => !Number.isFinite(value))) throw new Error("og: a number of the theme is missing");
  const make = (counts) => new Uint8Array(pack("og.blood theme 1", 8, [bakeArt(theme.art, counts), theme.regular, theme.semibold, values]));
  // The tables have to suit the theme's cards, which take tables to draw. What a card's symbols are doesn't depend on them.
  const counts = [0, 1, 2, 3].map(() => new Array(256).fill(0));
  const draw = loadTheme(make(counts));
  for (const card of samples()) countSymbols(Buffer.from(draw(card))).forEach((found, table) => found.forEach((count, symbol) => (counts[table][symbol] += count)));
  return make(counts);
};
