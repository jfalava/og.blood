// Makes a template: the one file that has everything about a card but what it says. For Node.js and Bun, when a site or package is built.
// The part of a card that never changes is drawn ahead of time, in the shape og/art.blood reads: blocks without a mesh behind them as
// finished JPEG, the others as what they do to the mesh, and Huffman tables that suit the template's cards.
import { loadTemplate } from "./node-pictures.mjs";

const YCC = [
  (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b,
  (r, g, b) => -0.168736 * r - 0.331264 * g + 0.5 * b,
  (r, g, b) => 0.5 * r - 0.418688 * g - 0.081312 * b,
];
/** 64 values of a block, by a function of the pixel's place in the picture. Blocks that reach past the picture repeat its last pixels. */
const block = (width, height, bx, by, value) =>
  Array.from({ length: 64 }, (_, i) => value(4 * (Math.min(by * 8 + (i >> 3), height - 1) * width + Math.min(bx * 8 + (i & 7), width - 1))));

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

/** How often each Huffman symbol comes up in a card of so many blocks: for DC and AC of luma, then of chroma. */
const countSymbols = (file, blocks) => {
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
  for (let b = 0; b < blocks * 3; b++) {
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

/** Bits one after another, the first one at the top of a byte. */
const bitWriter = () => {
  const bytes = [];
  let [last, length] = [0, 0];
  return {
    length: () => length,
    write: (value, size) => {
      for (let i = size - 1; i >= 0; i--) {
        last = last * 2 + ((value >> i) & 1);
        if (++length % 8 === 0) {
          bytes.push(last);
          last = 0;
        }
      }
    },
    // With room after the end, as the reader takes 8 bytes at a time.
    finish: () => Uint8Array.from([...bytes, last << (8 - (length % 8)), ...new Array(8).fill(0)]),
  };
};

/** Kinds of blocks, as og/art.blood has them. */
const [STILL, SMOOTH, MIXED] = [0, 1, 2];
/** Within a smooth block, what shows of the mesh can differ by this much of 255. The mesh counts as even there, which would show at an edge. */
const EVEN = 64;

/** What the art does in every block. */
const readBlocks = ({ width, height, black, white }) => {
  const blocks = [];
  for (let by = 0; by < Math.ceil(height / 8); by++) {
    for (let bx = 0; bx < Math.ceil(width / 8); bx++) {
      const read = (value) => block(width, height, bx, by, value);
      const shows = read((i) => white[i] - black[i]);
      for (const q of [1, 2]) {
        if (read((i) => white[i + q] - black[i + q]).some((value, i) => Math.abs(value - shows[i]) > 2)) throw new Error("og: the art lets some colors of the mesh through more than others");
      }
      if (shows.some((value) => value < 0)) throw new Error("og: the art is darker over white than over black");
      const colors = YCC.map((value) => read((i) => Math.round(value(black[i], black[i + 1], black[i + 2]))));
      if (shows.every((value) => value === 0)) {
        blocks.push({ kind: STILL, bx, by, colors });
        continue;
      }
      const found = { kind: MIXED, bx, by, colors, shows };
      blocks.push(found);
      if ([...colors[1], ...colors[2]].some((value) => value !== 0) || Math.max(...shows) - Math.min(...shows) > EVEN) continue;
      // Also as coefficients, for a mesh that hardly changes within a block: pairs of a constant and what to multiply by the mesh, both
      // divided by the quantizer, in JPEG's zigzag order. The first of a block is left out, as `means` has it: the averages.
      const [a, s] = [dct(colors[0]), dct(shows.map((value) => value / 255))];
      const grain = ZIGZAG.flatMap((i, k) => (k === 0 ? [0, 0] : [Math.round((a[i] / quant[0][i]) * 2 ** 11), Math.round((s[i] / quant[0][i]) * 2 ** 19)]));
      if (grain.every((value) => Math.abs(value) <= 32767)) Object.assign(found, { kind: SMOOTH, grain, means: [a[0] / 8, s[0] / 8] });
    }
  }
  return blocks;
};

/** The art as og/art.blood reads it. `counts` is how often each Huffman symbol comes up. */
const bakeArt = ({ width, height }, blocks, counts) => {
  const sizes = Array.from({ length: 12 }, (_, i) => i);
  const pairs = [0, 0xf0, ...Array.from({ length: 160 }, (_, i) => (Math.floor(i / 10) << 4) | ((i % 10) + 1))];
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
  const [still, smooth, mixed] = [STILL, SMOOTH, MIXED].map((kind) => blocks.filter((found) => found.kind === kind));

  // Still blocks: their pixels for where text goes, once for all that look the same, and their bits for where it doesn't.
  const [pixels, known] = [[], new Map()];
  const places = new Uint32Array(still.length);
  const starts = new Uint32Array(still.length * 3 + 1);
  const levels = new Int16Array(still.length * 3);
  const bits = bitWriter();
  const put = (table, symbol, value = 0, size = 0) => {
    bits.write(...codes[table].get(symbol));
    bits.write(value < 0 ? value + (1 << size) - 1 : value, size);
  };
  const sizeOf = (value) => 32 - Math.clz32(Math.abs(value));
  still.forEach(({ bx, by, colors }, n) => {
    const values = colors.map((color, q) => (q ? color.map((value) => Math.min(value, 127)) : color.map((value) => value - 128)));
    const look = values.join();
    if (!known.has(look)) {
      known.set(look, pixels.length * 192);
      pixels.push(values.flat());
    }
    places[n] = known.get(look);
    // The first coefficient is relative to the block before, or to 0 where that isn't a still one in the same row.
    const before = n > 0 && bx > 0 && still[n - 1].by === by && still[n - 1].bx === bx - 1;
    values.forEach((component, q) => {
      const table = q ? 2 : 0;
      const coefficients = dct(component).map((value, i) => Math.round(value / quant[q ? 1 : 0][i]));
      starts[n * 3 + q] = bits.length();
      levels[n * 3 + q] = coefficients[0];
      const difference = coefficients[0] - (before ? levels[n * 3 + q - 3] : 0);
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
    });
  });
  starts[still.length * 3] = bits.length();

  // The others: a pixel is `add` plus the mesh times `show` / 255.
  const shown = [...smooth, ...mixed];
  const next = [0, 0, 0];
  return pack("og.blood art 2\n", 4, [
    Uint8Array.from(quant.flat()),
    ...tables.map(({ amounts, symbols }) => Uint8Array.from([...amounts, ...symbols])),
    Uint32Array.of(width, height, smooth.length),
    Uint32Array.from(blocks, ({ kind }) => next[kind]++ + kind * 2 ** 30),
    levels, starts, bits.finish(), places,
    Int8Array.from(pixels.flat()),
    Uint8Array.from(shown.flatMap(({ colors }) => colors[0])),
    Uint8Array.from(shown.flatMap(({ shows }) => shows)),
    Int8Array.from(mixed.flatMap(({ colors }) => [...colors[1], ...colors[2]].map((value) => Math.min(value, 127)))),
    Int16Array.from(smooth.flatMap(({ grain }) => grain)),
    Float32Array.from(smooth.flatMap(({ means }) => means)),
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

/** The mesh and its circles, in the order card/template.blood reads them. */
const meshNumbers = (mesh, blocks) => {
  const shown = blocks.filter(({ kind }) => kind !== STILL);
  if (!mesh || shown.length === 0) {
    if (shown.length > 0) throw new Error("og: the art has a place for a mesh, but there is none");
    return new Array(19).fill(0);
  }
  const { x, y, width, height, background, colors, circles, radius, opacity, blur } = mesh;
  if (!(blur >= 16)) throw new Error("og: a mesh needs a blur of 16 px or more");
  if (!(circles >= 0) || colors.length === 0) throw new Error("og: a mesh needs circles and colors");
  for (const range of [radius, opacity]) if (range.length !== 2) throw new Error("og: a mesh needs two numbers for its radius and its opacity");
  // Blocks are in reading order.
  const [top, bottom] = [shown[0].by, shown.at(-1).by + 1];
  const left = shown.reduce((least, { bx }) => Math.min(least, bx), Infinity);
  const right = shown.reduce((most, { bx }) => Math.max(most, bx), 0) + 1;
  if (left * 8 <= x - 8 || top * 8 <= y - 8 || right * 8 >= x + width + 8 || bottom * 8 >= y + height + 8) throw new Error("og: the art shows the mesh outside of its place");
  // Three boxes of this width blur as much as a Gaussian, less what cells already do to the edges of circles.
  const cell = Math.round(blur / 3.5);
  const box = 2 * Math.sqrt(blur ** 2 - cell ** 2 / 12);
  const curve = (t) => (t < 0.5 ? 0.75 - t * t : Math.max(1.5 - t, 0) ** 2 / 2);
  const half = Array.from({ length: Math.ceil((1.5 * box) / cell) }, (_, i) => curve((i * cell) / box));
  const sum = half.reduce((sum, value, i) => sum + value * (i ? 2 : 1), 0);
  return [
    circles, width, height, ...radius, ...opacity, colors.length, ...colors.flatMap(rgb),
    x, y, ...rgb(background), left, top, right - left, bottom - top, cell, half.length, ...half.map((value) => value / sum).reverse(),
  ];
};

/** The names of the texts and pictures, so that each comes after those it is next to. */
const inOrder = (items) => {
  const [order, open] = [[], new Set()];
  const visit = (name) => {
    if (order.includes(name)) return;
    if (open.has(name)) throw new Error(`og: where ${name} goes depends on itself`);
    if (!Object.hasOwn(items, name)) throw new Error(`og: there is no text or picture named ${name}`);
    open.add(name);
    for (const side of [items[name].left, items[name].top, items[name].bottom]) if (side?.next !== undefined) visit(side.next);
    order.push(name);
  };
  Object.keys(items).forEach(visit);
  return order;
};

const share = (words, word = words[0]) => {
  if (!words.includes(word)) throw new Error(`og: ${word} isn't one of ${words.join(", ")}`);
  return words.indexOf(word) / 2;
};

/** A side of a text or picture, in the order card/template.blood reads it. */
const sideNumbers = (at, order) => (at === undefined ? [0, 0, 0] : typeof at === "number" ? [1, at, 0] : [2, at.gap ?? 0, order.indexOf(at.next)]);

/** A picture, in the order card/template.blood reads it. */
const pictureNumbers = (name, { left = 0, top, bottom, width, height, radius = 0 }, order) => {
  const fail = (problem) => {
    throw new Error(`og: ${name} ${problem}`);
  };
  if ((top === undefined) === (bottom === undefined)) fail("needs either a top or a bottom");
  for (const size of [width, height]) if (!(Number.isInteger(size) && size > 0)) fail("needs a width and a height in whole px");
  if (!(radius >= 0)) fail("needs a radius of 0 px or more");
  return [1, ...[left, top, bottom].flatMap((side) => sideNumbers(side, order)), width, height, radius];
};

/** A text, in the order card/template.blood reads it. */
const textNumbers = (name, text, fonts, order) => {
  const { font, size, slack = 0, spacing = 0, leading = 0, color, opacity = 1, lines, left = 0, top, bottom, width = 0, align, vertical } = text;
  const fail = (problem) => {
    throw new Error(`og: ${name} ${problem}`);
  };
  if (!fonts.includes(font)) fail(`has the font ${font}, which isn't one of ${fonts.join(", ")}`);
  if (top === undefined && bottom === undefined) fail("needs a top or a bottom");
  if (align && !lines) fail("is one line of any length without lines, which can't have an align");
  if (vertical && (top === undefined || bottom === undefined)) fail("needs a top and a bottom to have a vertical");
  if (lines !== undefined && !(Number.isInteger(lines) && lines > 0)) fail("needs a whole number of lines");
  const sizes = [size].flat();
  if (sizes.length === 0 || !sizes.every((size) => size > 0)) fail("needs a size");
  return [
    0, fonts.indexOf(font), slack, spacing, leading, ...rgb(color), opacity, lines ?? 1, lines ? 1 : 0,
    ...[left, top, bottom].flatMap((side) => sideNumbers(side, order)), width, share(["left", "center", "right"], align), share(["top", "center", "bottom"], vertical),
    sizes.length, ...sizes,
  ];
};

/** So many cards with texts of many lengths, to fit the Huffman tables to. */
const samples = (texts, count) => {
  const words = "It was a bright cold day in April, and the clocks were striking thirteen. AV To We Type-safe (stop) — ever: 1,234.5 %".split(" ");
  let state = 7;
  const random = (n) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
  const sentence = (n) => Array.from({ length: n }, () => words[random(words.length)]).join(" ");
  return Array.from({ length: count }, () => Object.fromEntries(Object.entries(texts).map(([name, { lines }]) => [name, sentence(lines ? 1 + random(lines * 8) : 1 + random(2))])));
};

/**
 * Where a side of a text or picture is: so many px from the card's left or top, or next to another text or picture, with a gap in px between
 * them. One that is empty on a card takes no room, and there is no gap to it then.
 * @typedef {number | { next: string, gap?: number }} Side
 */

/**
 * @typedef {object} Text
 * @property {string} font The name of one of the template's fonts.
 * @property {number | number[]} size In px. Of a list, the first size at which the text fits in its lines, or the last one.
 * @property {string} color Such as `#1b1924`.
 * @property {number} [opacity] From 0 to 1, which is the default.
 * @property {number} [spacing] Between letters, in ems.
 * @property {number} [leading] The height of a line in ems. The font has its own.
 * @property {number} [lines] After so many lines comes an ellipsis. Without this, the text is one line, however long.
 * @property {Side} [left] The card's left side without this.
 * @property {Side} [top] A text needs this or a bottom.
 * @property {Side} [bottom]
 * @property {number} [width] How wide lines get, in px. Up to the card's right side without this.
 * @property {"left" | "center" | "right"} [align] Where lines go in the width.
 * @property {"top" | "center" | "bottom"} [vertical] Where the text goes between its top and its bottom.
 * @property {number} [slack] With a list of sizes: how much narrower than the width every word has to be, in px.
 */

/**
 * The place of a picture that every card has its own of. Pictures go under all texts, and each over those before it.
 * @typedef {object} Picture
 * @property {number} width In whole px.
 * @property {number} height
 * @property {Side} [left] The card's left side without this.
 * @property {Side} [top] A picture needs either this or a bottom.
 * @property {Side} [bottom]
 * @property {number} [radius] Of its corners, in px. Half of its width makes a circle of a square.
 * @property {"cover" | "contain"} [fit] What to do with a picture of another shape: `cover`, the default, fills the place and cuts off what is
 *   too much on two sides. `contain` shows all of it, with the card on two sides of it.
 */

/**
 * Circles in random places, which depend on a card's seed, behind a blur. Sizes are in px.
 * @typedef {object} Mesh
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 * @property {string} background
 * @property {string[]} colors Each circle has a random one of these.
 * @property {number} circles How many there are.
 * @property {[number, number]} radius The first number plus up to the second.
 * @property {[number, number]} opacity The same, from 0 to 1.
 * @property {number} blur The standard deviation, as in SVG and CSS. At least 16.
 */

/**
 * @typedef {object} Template
 * @property {number} width In px.
 * @property {number} height
 * @property {Uint8Array | { black: Uint8Array, white: Uint8Array }} art The card without its texts and pictures, as RGBA pixels. For a card with a mesh,
 *   once with black and once with white where the mesh is. The mesh shows through whatever lets both through.
 * @property {Mesh} [mesh]
 * @property {Record<string, Uint8Array>} fonts TrueType fonts by a name of your own.
 * @property {Record<string, Text>} texts By a name of your own, which is what a card has its texts under.
 * @property {Record<string, Picture>} [pictures] The same. No text can have the name of a picture.
 */

/**
 * Makes the file that `loadTemplate` takes.
 *
 * @param {Template} template
 * @returns {Uint8Array<ArrayBuffer>}
 */
export const bake = ({ width, height, art, mesh, fonts, texts, pictures = {} }) => {
  for (const size of [width, height]) if (!(Number.isInteger(size) && size > 0 && size < 65536)) throw new Error("og: a card needs a width and a height in whole px");
  const { black, white } = ArrayBuffer.isView(art) ? { black: art, white: art } : art;
  for (const pixels of [black, white]) if (pixels.length !== width * height * 4) throw new Error(`og: the art has to be ${width} by ${height} RGBA pixels`);
  for (const name in texts) if (Object.hasOwn(pictures, name)) throw new Error(`og: there is both a text and a picture named ${name}`);
  const [order, names] = [inOrder({ ...texts, ...pictures }), Object.keys(fonts)];
  const colors = order.filter((name) => Object.hasOwn(texts, name)).map((name) => texts[name].color);
  if (colors.filter((color, i) => color !== colors[i - 1]).length > 31) throw new Error("og: the texts change their color more than 31 times");
  const blocks = readBlocks({ width, height, black, white });
  const under = Object.keys(pictures).map((name) => order.indexOf(name));
  const values = Float64Array.from([...meshNumbers(mesh, blocks), names.length, order.length, ...order.flatMap((name) => (Object.hasOwn(texts, name) ? textNumbers(name, texts[name], names, order) : pictureNumbers(name, pictures[name], order))), under.length, ...under]);
  if (values.some((value) => !Number.isFinite(value))) throw new Error("og: a number of the template is missing");
  // What the loader has to know: the names, and how to read the pictures.
  const items = order.map((name) => {
    if (!Object.hasOwn(pictures, name)) return { name };
    const { width, height, fit } = pictures[name];
    return { name, picture: { width, height, whole: share(["cover", "contain"], fit) * 2 } };
  });
  const make = (counts) =>
    new Uint8Array(pack("og.blood card 2\n", 8, [bakeArt({ width, height }, blocks, counts), values, new TextEncoder().encode(JSON.stringify(items)), ...Object.values(fonts)]));
  // The tables have to suit the template's cards, which take tables to draw. What a card's symbols are doesn't depend on them.
  const counts = [0, 1, 2, 3].map(() => new Array(256).fill(0));
  const draw = loadTemplate(make(counts));
  // Large cards have enough symbols in fewer of them.
  samples(texts, Math.min(48, Math.ceil(600_000 / blocks.length))).forEach((card, i) => countSymbols(Buffer.from(draw(card, `${i}`)), blocks.length).forEach((found, table) => found.forEach((count, symbol) => (counts[table][symbol] += count))));
  return make(counts);
};
