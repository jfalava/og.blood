// Makes a template: the one file that has everything about a card but what it says. For Node.js and Bun, when a site or package is built.
// The part of a card that never changes is drawn ahead of time, in the shape og/art.blood reads: blocks without a mesh behind them as
// finished JPEG, the others as what they do to the mesh, and Huffman tables that suit the template's cards.
import { nth } from "./draw.mts";
import type { Contents, Item } from "./draw.mts";
import { loadTemplate } from "./node-pictures.mts";

/** 8 by 8 pixels of the art, by its kind. `colors` is luma and both of chroma. The rest is about the mesh, and empty where it doesn't count. */
interface Block {
  kind: number;
  readonly bx: number;
  readonly by: number;
  readonly colors: number[][];
  readonly shows: number[];
  grain: number[];
  means: number[];
  /** What the overlay does there, if it shows: its colors times how much it hides, and that, from 0 to 255. */
  readonly cover?: { colors: number[][]; hides: number[] };
}

/** A Huffman table: how many codes there are of each length, and the symbols by length. */
interface Table {
  readonly amounts: number[];
  readonly symbols: number[];
}

const add = (list: number[], place: number, amount: number) => {
  list[place] = nth(list, place) + amount;
};
/** What a map has for a key that is always in it. */
const lookUp = <K, V>(map: ReadonlyMap<K, V> | undefined, key: K): V => {
  const found = map?.get(key);
  if (found === undefined) {
    throw new Error(`og: nothing for ${String(key)}`);
  }
  return found;
};
const own = <V,>(record: Readonly<Record<string, V>>, name: string): V | undefined =>
  Object.hasOwn(record, name) ? record[name] : undefined;
const zeros = (length: number) => Array.from({ length }, () => 0);

const YCC = [
  (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b,
  (r: number, g: number, b: number) => -0.168736 * r - 0.331264 * g + 0.5 * b,
  (r: number, g: number, b: number) => 0.5 * r - 0.418688 * g - 0.081312 * b,
];
/** 64 values of a block, by a function of the pixel's place in the picture. Blocks that reach past the picture repeat its last pixels. */
const block = (
  width: number,
  height: number,
  bx: number,
  by: number,
  value: (at: number) => number,
) =>
  Array.from({ length: 64 }, (_, i) =>
    value(
      4 * (Math.min(by * 8 + (i >> 3), height - 1) * width + Math.min(bx * 8 + (i & 7), width - 1)),
    ),
  );

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];
const cosines = Array.from(
  { length: 64 },
  (_, i) =>
    Math.cos(((2 * (i & 7) + 1) * (i >> 3) * Math.PI) / 16) * (i >> 3 ? 0.5 : Math.SQRT1_2 / 2),
);
const dct = (pixels: number[]) => {
  const rows = new Float64Array(64);
  const out = new Float64Array(64);
  for (let y = 0; y < 8; y++) {
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let x = 0; x < 8; x++) {
        sum += nth(pixels, y * 8 + x) * nth(cosines, u * 8 + x);
      }
      rows[y * 8 + u] = sum;
    }
  }
  for (let v = 0; v < 8; v++) {
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let y = 0; y < 8; y++) {
        sum += nth(rows, y * 8 + u) * nth(cosines, v * 8 + y);
      }
      out[v * 8 + u] = sum;
    }
  }
  return out;
};

/** The JPEG standard's quantizers for luma and chroma, at quality 90. */
const quant = [
  [
    16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
    14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113,
    92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
  ],
  [
    17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99,
    47, 66,
  ].concat(Array.from({ length: 38 }, () => 99)),
].map((table) => table.map((value) => Math.floor((value * 20 + 50) / 100)));
/** Coefficients in JPEG's zigzag order, divided by their quantizers. */
const quantize = (coefficients: ArrayLike<number>, table: number) =>
  ZIGZAG.map((i) => nth(coefficients, i) / nth(nth(quant, table), i));

/** How often each Huffman symbol comes up in a card of so many blocks: for DC and AC of luma, then of chroma. */
const countSymbols = (file: Buffer, blocks: number) => {
  const tables = new Map<number, Map<number, number>>();
  let at = 2;
  while (file[at + 1] !== 0xda) {
    const [kind, size] = [nth(file, at + 1), file.readUInt16BE(at + 2)];
    const end = at + 2 + size;
    let p = at + 4;
    while (kind === 0xc4 && p < end) {
      const [id, codes] = [nth(file, p), new Map<number, number>()];
      let [code, symbol] = [0, p + 17];
      for (let length = 1; length <= 16; length++, code *= 2) {
        for (let i = 0; i < nth(file, p + length); i++) {
          codes.set(code++ + 65_536 * length, nth(file, symbol++));
        }
      }
      tables.set(id, codes);
      p = symbol;
    }
    at = end;
  }
  const bits: number[] = [];
  for (let p = at + 2 + file.readUInt16BE(at + 2); p < file.length - 2; p++) {
    bits.push(nth(file, p));
    if (file[p] === 0xff) {
      p++;
    }
  }
  let next = 0;
  const bit = () => (nth(bits, next >> 3) >> (7 - (next++ & 7))) & 1;
  const read = (id: number) => {
    const codes = tables.get(id);
    for (let [code, length] = [0, 1]; length <= 16; length++) {
      code = code * 2 + bit();
      const symbol = codes?.get(code + 65_536 * length);
      if (symbol !== undefined) {
        return symbol;
      }
    }
    throw new Error("the card can't be read");
  };
  const counts = [0, 1, 2, 3].map(() => zeros(256));
  for (let b = 0; b < blocks * 3; b++) {
    const chroma = b % 3 > 0 ? 1 : 0;
    const size = read(chroma);
    add(nth(counts, chroma * 2), size, 1);
    next += size;
    for (let k = 1; k < 64; k++) {
      const symbol = read(16 + chroma);
      add(nth(counts, chroma * 2 + 1), symbol, 1);
      if (symbol === 0) {
        break;
      }
      k += symbol >> 4;
      next += symbol & 15;
    }
  }
  return counts;
};

/** A Huffman table for `counts` with codes of up to 16 bits. */
const huffman = (counts: number[], symbols: number[]): Table => {
  // Every symbol gets a code, as text can need any. One more takes the code of all ones, which JPEG doesn't allow.
  const nodes = [
    ...symbols.map((symbol) => ({ weight: nth(counts, symbol) + 1, symbols: [symbol] })),
    { weight: 0, symbols: [-1] },
  ];
  const lengths = new Map([...symbols, -1].map((symbol) => [symbol, 0]));
  while (nodes.length > 1) {
    nodes.sort((a, b) => b.weight - a.weight);
    const [a, b] = [nth(nodes, nodes.length - 1), nth(nodes, nodes.length - 2)];
    nodes.length -= 2;
    const both = { weight: a.weight + b.weight, symbols: [...a.symbols, ...b.symbols] };
    for (const symbol of both.symbols) {
      lengths.set(symbol, lookUp(lengths, symbol) + 1);
    }
    nodes.push(both);
  }
  const amounts = zeros(64);
  for (const length of lengths.values()) {
    add(amounts, length, 1);
  }
  // As in annex K.3 of the standard: two codes that are too long make room for one, next to a shorter one.
  for (let i = 63; i > 16; i--) {
    while (nth(amounts, i) > 0) {
      let j = i - 2;
      while (amounts[j] === 0) {
        j--;
      }
      add(amounts, i, -2);
      add(amounts, i - 1, 1);
      add(amounts, j + 1, 2);
      add(amounts, j, -1);
    }
  }
  let last = 16;
  while (amounts[last] === 0) {
    last--;
  }
  add(amounts, last, -1);
  const sorted = [...symbols].sort(
    (a, b) => lookUp(lengths, a) - lookUp(lengths, b) || nth(counts, b) - nth(counts, a),
  );
  return { amounts: amounts.slice(1, 17), symbols: sorted };
};

/** Bits one after another, the first one at the top of a byte. */
const bitWriter = () => {
  const bytes: number[] = [];
  let [last, length] = [0, 0];
  return {
    length: () => length,
    write: (value: number, size: number) => {
      for (let i = size - 1; i >= 0; i--) {
        last = last * 2 + ((value >> i) & 1);
        if (++length % 8 === 0) {
          bytes.push(last);
          last = 0;
        }
      }
    },
    // With room after the end, as the reader takes 8 bytes at a time.
    finish: () => Uint8Array.from([...bytes, last << (8 - (length % 8)), ...zeros(8)]),
  };
};

/** Kinds of blocks, as og/art.blood has them. */
const [STILL, SMOOTH, MIXED] = [0, 1, 2];
/** Within a smooth block, what shows of the mesh can differ by this much of 255. The mesh counts as even there, which would show at an edge. */
const EVEN = 64;

/** What the art does in every block. */
const readBlocks = ({
  width,
  height,
  black,
  white,
  overlay,
}: {
  width: number;
  height: number;
  black: Uint8Array;
  white: Uint8Array;
  overlay?: Uint8Array | undefined;
}) => {
  const blocks: Block[] = [];
  for (let by = 0; by < Math.ceil(height / 8); by++) {
    for (let bx = 0; bx < Math.ceil(width / 8); bx++) {
      const read = (value: (at: number) => number) => block(width, height, bx, by, value);
      const shows = read((i) => nth(white, i) - nth(black, i));
      for (const q of [1, 2]) {
        if (
          read((i) => nth(white, i + q) - nth(black, i + q)).some(
            (value, i) => Math.abs(value - nth(shows, i)) > 2,
          )
        ) {
          throw new Error("og: the art lets some colors of the mesh through more than others");
        }
      }
      if (shows.some((value) => value < 0)) {
        throw new Error("og: the art is darker over white than over black");
      }
      const colors = YCC.map((value) =>
        read((i) => Math.round(value(nth(black, i), nth(black, i + 1), nth(black, i + 2)))),
      );
      const hides = overlay ? read((i) => nth(overlay, i + 3)) : [];
      const cover = overlay &&
        hides.some((value) => value > 0) && {
          hides,
          colors: YCC.map((value, q) =>
            read((i) =>
              Math.min(
                Math.round(
                  (value(nth(overlay, i), nth(overlay, i + 1), nth(overlay, i + 2)) *
                    nth(overlay, i + 3)) /
                    255,
                ),
                // Chroma has a sign.
                q ? 127 : 255,
              ),
            ),
          ),
        };
      const base = { bx, by, colors, shows, grain: [], means: [], ...(cover && { cover }) };
      if (shows.every((value) => value === 0)) {
        blocks.push({ kind: STILL, ...base });
        continue;
      }
      const found: Block = { kind: MIXED, ...base };
      blocks.push(found);
      if (
        cover ||
        colors
          .slice(1)
          .flat()
          .some((value) => value !== 0) ||
        Math.max(...shows) - Math.min(...shows) > EVEN
      ) {
        continue;
      }
      // Also as coefficients, for a mesh that hardly changes within a block: pairs of a constant and what to multiply by the mesh, both
      // divided by the quantizer, in JPEG's zigzag order. The first of a block is left out, as `means` has it: the averages.
      const [a, s] = [dct(nth(colors, 0)), dct(shows.map((value) => value / 255))];
      const [constant, factor] = [quantize(a, 0), quantize(s, 0)];
      const grain = constant.flatMap((value, k) =>
        k === 0 ? [0, 0] : [Math.round(value * 2 ** 11), Math.round(nth(factor, k) * 2 ** 19)],
      );
      if (grain.every((value) => Math.abs(value) <= 32_767)) {
        Object.assign(found, { kind: SMOOTH, grain, means: [nth(a, 0) / 8, nth(s, 0) / 8] });
      }
    }
  }
  return blocks;
};

/** How many bits a coefficient takes. */
const sizeOf = (value: number) => 32 - Math.clz32(Math.abs(value));

/** The art as og/art.blood reads it. `counts` is how often each Huffman symbol comes up. */
const bakeArt = (
  { width, height }: { width: number; height: number },
  blocks: Block[],
  counts: number[][],
) => {
  const sizes = Array.from({ length: 12 }, (_, i) => i);
  const pairs = [
    0,
    0xf0,
    ...Array.from({ length: 160 }, (_, i) => (Math.floor(i / 10) << 4) | ((i % 10) + 1)),
  ];
  const tables = counts.map((counts, i) => huffman(counts, i % 2 ? pairs : sizes));
  const codes = tables.map(({ amounts, symbols }) => {
    const out = new Map<number, [code: number, length: number]>();
    let [code, at] = [0, 0];
    amounts.forEach((amount, i) => {
      for (let k = 0; k < amount; k++) {
        out.set(nth(symbols, at++), [code++, i + 1]);
      }
      code *= 2;
    });
    return out;
  });
  const ofKind = (kind: number) => blocks.filter((found) => found.kind === kind);
  const [still, smooth, mixed] = [ofKind(STILL), ofKind(SMOOTH), ofKind(MIXED)];

  // Still blocks: their pixels for where text goes, once for all that look the same, and their bits for where it doesn't.
  const pixels: number[][] = [];
  const known = new Map<string, number>();
  const places = new Uint32Array(still.length);
  const starts = new Uint32Array(still.length * 3 + 1);
  const levels = new Int16Array(still.length * 3);
  const bits = bitWriter();
  const put = (table: number, symbol: number, value = 0, size = 0) => {
    bits.write(...lookUp(codes[table], symbol));
    bits.write(value < 0 ? value + (1 << size) - 1 : value, size);
  };
  still.forEach(({ bx, by, colors, cover }, n) => {
    const values = colors.map((color, q) =>
      q ? color.map((value) => Math.min(value, 127)) : color.map((value) => value - 128),
    );
    const look = values.join();
    let place = known.get(look);
    if (place === undefined) {
      place = pixels.length * 192;
      known.set(look, place);
      pixels.push(values.flat());
    }
    places[n] = place;
    // The first coefficient is relative to the block before, or to 0 where that isn't a still one in the same row.
    const last = still[n - 1];
    const before = bx > 0 && last?.by === by && last.bx === bx - 1;
    values.forEach((plain, q) => {
      // Finished blocks have the overlay on them, and the pixels don't, as pictures go in between.
      const component = cover
        ? plain.map(
            (value, i) =>
              (value + (q ? 0 : 128)) * (1 - nth(cover.hides, i) / 255) +
              nth(nth(cover.colors, q), i) -
              (q ? 0 : 128),
          )
        : plain;
      const table = q ? 2 : 0;
      const coefficients = quantize(dct(component), q ? 1 : 0).map(Math.round);
      const level = nth(coefficients, 0);
      starts[n * 3 + q] = bits.length();
      levels[n * 3 + q] = level;
      const difference = level - (before ? nth(levels, n * 3 + q - 3) : 0);
      put(table, sizeOf(difference), difference, sizeOf(difference));
      let run = 0;
      for (let k = 1; k < 64; k++) {
        const value = nth(coefficients, k);
        if (value === 0) {
          run++;
          continue;
        }
        for (; run > 15; run -= 16) {
          put(table + 1, 0xf0);
        }
        put(table + 1, (run << 4) | sizeOf(value), value, sizeOf(value));
        run = 0;
      }
      if (run > 0) {
        put(table + 1, 0);
      }
    });
  });
  starts[still.length * 3] = bits.length();

  // The overlay, once for all blocks where it looks the same.
  const covers = new Map<string, number>();
  const covered = blocks.map(({ cover }) => {
    if (!cover) {
      return 0;
    }
    const look = [...cover.colors, cover.hides].join();
    const place = covers.get(look) ?? covers.size + 1;
    covers.set(look, place);
    return place;
  });

  // The others: a pixel is `add` plus the mesh times `show` / 255.
  const shown = [...smooth, ...mixed];
  const next = [0, 0, 0];
  return pack("og.blood art 3\n", 4, [
    Uint8Array.from(quant.flat()),
    ...tables.map(({ amounts, symbols }) => Uint8Array.from([...amounts, ...symbols])),
    Uint32Array.of(width, height, smooth.length, covers.size),
    Uint32Array.from(blocks, ({ kind }) => {
      const place = nth(next, kind);
      next[kind] = place + 1;
      return place + kind * 2 ** 30;
    }),
    levels,
    starts,
    bits.finish(),
    places,
    Int8Array.from(pixels.flat()),
    Uint8Array.from(shown.flatMap(({ colors }) => nth(colors, 0))),
    Uint8Array.from(shown.flatMap(({ shows }) => shows)),
    Int8Array.from(
      mixed.flatMap(({ colors }) =>
        colors
          .slice(1)
          .flat()
          .map((value) => Math.min(value, 127)),
      ),
    ),
    Int16Array.from(smooth.flatMap(({ grain }) => grain)),
    Float32Array.from(smooth.flatMap(({ means }) => means)),
    Uint32Array.from(covered),
    Uint8Array.from([...covers.keys()].flatMap((look) => look.split(",").map(Number))),
  ]);
};

const padded = (size: number) => Math.ceil(size / 16) * 16;

/** Sections after a header, each at a multiple of 16 bytes. The header has where they start and, in entries of 8 bytes, how long they are. */
const pack = (name: string, entry: number, sections: ArrayBufferView[]) => {
  const parts = sections.map((values) =>
    Buffer.from(values.buffer, values.byteOffset, values.byteLength),
  );
  let size = padded(16 + entry * parts.length);
  const head = Buffer.alloc(size);
  head.write(name);
  const file = [head];
  parts.forEach((bytes, i) => {
    head.writeUInt32LE(size, 16 + i * entry);
    if (entry === 8) {
      head.writeUInt32LE(bytes.length, 20 + i * entry);
    }
    file.push(Buffer.concat([bytes], padded(bytes.length)));
    size += padded(bytes.length);
  });
  return Buffer.concat(file);
};

const rgb = (hex: string) => {
  if (!/^#[\da-f]{6}$/iu.test(hex)) {
    throw new Error(`og: ${hex} isn't a color such as #1b1924`);
  }
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
};

/** Three boxes of width 1 after one another, at a distance from their middle. */
const curve = (t: number) => (t < 0.5 ? 0.75 - t * t : Math.max(1.5 - t, 0) ** 2 / 2);

/** The mesh and its circles, in the order card/template.blood reads them. */
const meshNumbers = (mesh: Mesh | undefined, blocks: Block[]) => {
  if (mesh) {
    const [base, span] = mesh.opacity;
    if (!(base >= 0 && base <= 1 && base + span >= 0 && base + span <= 1)) {
      throw new Error("og: a mesh needs an opacity from 0 to 1 at both ends");
    }
  }
  const shown = blocks.filter(({ kind }) => kind !== STILL);
  if (!mesh || shown.length === 0) {
    if (shown.length > 0) {
      throw new Error("og: the art has a place for a mesh, but there is none");
    }
    return zeros(19);
  }
  const { x, y, width, height, background, colors, circles, radius, opacity, blur } = mesh;
  if (!(blur >= 16)) {
    throw new Error("og: a mesh needs a blur of 16 px or more");
  }
  if (!(circles >= 0) || colors.length === 0) {
    throw new Error("og: a mesh needs circles and colors");
  }
  for (const range of [radius, opacity]) {
    // Templates of sites without types can have anything here.
    if ([...range].length !== 2) {
      throw new Error("og: a mesh needs two numbers for its radius and its opacity");
    }
  }
  // Blocks are in reading order.
  const [top, bottom] = [nth(shown, 0).by, nth(shown, shown.length - 1).by + 1];
  const left = shown.reduce((least, { bx }) => Math.min(least, bx), Infinity);
  const right = shown.reduce((most, { bx }) => Math.max(most, bx), 0) + 1;
  if (
    left * 8 <= x - 8 ||
    top * 8 <= y - 8 ||
    right * 8 >= x + width + 8 ||
    bottom * 8 >= y + height + 8
  ) {
    throw new Error("og: the art shows the mesh outside of its place");
  }
  // Three boxes of this width blur as much as a Gaussian, less what cells already do to the edges of circles.
  const cell = Math.round(blur / 3.5);
  const box = 2 * Math.sqrt(blur ** 2 - cell ** 2 / 12);
  const half = Array.from({ length: Math.ceil((1.5 * box) / cell) }, (_, i) =>
    curve((i * cell) / box),
  );
  const sum = half.reduce((sum, value, i) => sum + value * (i ? 2 : 1), 0);
  return [
    circles,
    width,
    height,
    ...radius,
    ...opacity,
    colors.length,
    ...colors.flatMap(rgb),
    x,
    y,
    ...rgb(background),
    left,
    top,
    right - left,
    bottom - top,
    cell,
    half.length,
    ...half.map((value) => value / sum).reverse(),
  ];
};

/** The names of the texts and pictures, so that each comes after those it is next to. */
const inOrder = (items: Record<string, { left?: Side; top?: Side; bottom?: Side }>) => {
  const order: string[] = [];
  const open = new Set<string>();
  const visit = (name: string) => {
    if (order.includes(name)) {
      return;
    }
    if (open.has(name)) {
      throw new Error(`og: where ${name} goes depends on itself`);
    }
    const item = own(items, name);
    if (!item) {
      throw new Error(`og: there is no text or picture named ${name}`);
    }
    open.add(name);
    for (const side of [item.left, item.top, item.bottom]) {
      if (typeof side === "object") {
        visit(side.next);
      }
    }
    order.push(name);
  };
  Object.keys(items).forEach(visit);
  return order;
};

/** The place of a word among those there are, where 1 is two further. The first one is the default. */
const share = (words: string[], word: string | undefined) => {
  const place = word === undefined ? 0 : words.indexOf(word);
  if (place < 0) {
    throw new Error(`og: ${word} isn't one of ${words.join(", ")}`);
  }
  return place / 2;
};

/** A side of a text or picture, in the order card/template.blood reads it. */
const sideNumbers = (at: Side | undefined, order: string[]) =>
  at === undefined
    ? [0, 0, 0]
    : typeof at === "number"
      ? [1, at, 0]
      : [2, at.gap ?? 0, order.indexOf(at.next)];

/** A picture, in the order card/template.blood reads it. */
const pictureNumbers = (
  name: string,
  { left = 0, top, bottom, width, height, radius = 0, blur, pixelate }: Picture,
  order: string[],
) => {
  const fail = (problem: string) => {
    throw new Error(`og: ${name} ${problem}`);
  };
  if ((top === undefined) === (bottom === undefined)) {
    fail("needs either a top or a bottom");
  }
  for (const size of [width, height]) {
    if (!(Number.isInteger(size) && size > 0)) {
      fail("needs a width and a height in whole px");
    }
  }
  if (!(radius >= 0)) {
    fail("needs a radius of 0 px or more");
  }
  // Without this, a picture that was meant to be hidden would be sharp.
  if (blur !== undefined && !(blur >= 1 && blur < Infinity)) {
    fail("needs a blur of 1 px or more");
  }
  if (
    pixelate !== undefined &&
    !(Number.isInteger(pixelate) && pixelate > 0 && pixelate < height)
  ) {
    fail("needs a whole number of cells to pixelate it to, smaller than its height in px");
  }
  if (blur !== undefined && pixelate !== undefined) {
    fail("can have a blur or be pixelated, not both");
  }
  return [
    1,
    ...[left, top, bottom].flatMap((side) => sideNumbers(side, order)),
    width,
    height,
    radius,
  ];
};

/** A text, in the order card/template.blood reads it. */
const textNumbers = (
  name: string,
  text: Text,
  fonts: { baked: string[]; brought: string[] },
  order: string[],
) => {
  const {
    font,
    size,
    slack = 0,
    spacing = 0,
    leading = 0,
    color,
    opacity = 1,
    lines,
    left = 0,
    top,
    bottom,
    width = 0,
    align,
    vertical,
  } = text;
  const fail = (problem: string) => {
    throw new Error(`og: ${name} ${problem}`);
  };
  const names = [font].flat();
  const known = [...fonts.baked, ...fonts.brought];
  for (const one of names) {
    if (!known.includes(one)) {
      fail(`has the font ${one}, which isn't one of ${known.join(", ")}`);
    }
  }
  if (!fonts.baked.includes(names[0] ?? "")) {
    fail("needs a first font that is in the template, as the height of its lines depends on that");
  }
  if (top === undefined && bottom === undefined) {
    fail("needs a top or a bottom");
  }
  if (align && !lines) {
    fail("is one line of any length without lines, which can't have an align");
  }
  if (vertical && (top === undefined || bottom === undefined)) {
    fail("needs a top and a bottom to have a vertical");
  }
  if (lines !== undefined && !(Number.isInteger(lines) && lines > 0)) {
    fail("needs a whole number of lines");
  }
  if (!(opacity >= 0 && opacity <= 1)) {
    fail("needs an opacity from 0 to 1");
  }
  const sizes = [size].flat();
  if (sizes.length === 0 || !sizes.every((size) => size > 0)) {
    fail("needs a size");
  }
  return [
    0,
    slack,
    spacing,
    leading,
    ...rgb(color),
    opacity,
    lines ?? 1,
    lines ? 1 : 0,
    ...[left, top, bottom].flatMap((side) => sideNumbers(side, order)),
    width,
    share(["left", "center", "right"], align),
    share(["top", "center", "bottom"], vertical),
    sizes.length,
    ...sizes,
    names.length,
    ...names.map((one) => known.indexOf(one)),
  ];
};

/** So many cards with texts of many lengths, to fit the Huffman tables to. */
const samples = (texts: Record<string, Text>, count: number) => {
  const words =
    "It was a bright cold day in April, and the clocks were striking thirteen. AV To We Type-safe (stop) — ever: 1,234.5 %".split(
      " ",
    );
  let state = 7;
  const random = (n: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
  const sentence = (n: number) =>
    Array.from({ length: n }, () => nth(words, random(words.length))).join(" ");
  return Array.from({ length: count }, () =>
    Object.fromEntries(
      Object.entries(texts).map(([name, { lines }]) => [
        name,
        sentence(lines ? 1 + random(lines * 8) : 1 + random(2)),
      ]),
    ),
  );
};

/**
 * Where a side of a text or picture is: so many px from the card's left or top, or next to another text or picture, with a gap in px between
 * them. One that is empty on a card takes no room, and there is no gap to it then.
 */
export type Side = number | { next: string; gap?: number };

export interface Text {
  /** The name of one of the template's fonts. Of a list, each character is in the first font that has it. */
  font: string | string[];
  /** In px. Of a list, the first size at which the text fits in its lines, or the last one. */
  size: number | number[];
  /** Such as `#1b1924`. */
  color: string;
  /** From 0 to 1, which is the default. */
  opacity?: number;
  /** Between letters, in ems. */
  spacing?: number;
  /** The height of a line in ems. The font has its own. */
  leading?: number;
  /** After so many lines comes an ellipsis. Without this, the text is one line, however long. */
  lines?: number;
  /** The card's left side without this. */
  left?: Side;
  /** A text needs this or a bottom. */
  top?: Side;
  bottom?: Side;
  /** How wide lines get, in px. Up to the card's right side without this. */
  width?: number;
  /** Where lines go in the width. */
  align?: "left" | "center" | "right";
  /** Where the text goes between its top and its bottom. */
  vertical?: "top" | "center" | "bottom";
  /** With a list of sizes: how much narrower than the width every word has to be, in px. */
  slack?: number;
}

/** The place of a picture that every card has its own of. Pictures go under all texts, and each over those before it. */
export interface Picture {
  /** In whole px. */
  width: number;
  height: number;
  /** The card's left side without this. */
  left?: Side;
  /** A picture needs either this or a bottom. */
  top?: Side;
  bottom?: Side;
  /** Of its corners, in px. Half of its width makes a circle of a square. */
  radius?: number;
  /**
   * What to do with a picture of another shape: `cover`, the default, fills the place and cuts off what is too much on two sides. `contain`
   * shows all of it, with the card on two sides of it.
   */
  fit?: "cover" | "contain";
  /** The standard deviation of a blur in px, as in CSS. The sides of the picture stay as strong as the rest. */
  blur?: number;
  /** Shows the picture as large cells of one color each, so many of them high. They are as close to squares as whole ones can be. */
  pixelate?: number;
}

/** Circles in random places, which depend on a card's seed, behind a blur. Sizes are in px. */
export interface Mesh {
  x: number;
  y: number;
  width: number;
  height: number;
  background: string;
  /** Each circle has a random one of these. */
  colors: string[];
  /** How many there are. */
  circles: number;
  /** The first number plus up to the second. */
  radius: [number, number];
  /** The same, from 0 to 1. */
  opacity: [number, number];
  /** The standard deviation, as in SVG and CSS. At least 16. */
  blur: number;
}

export interface Template {
  /** In px. */
  width: number;
  height: number;
  /**
   * The card without its texts and pictures, as RGBA pixels. For a card with a mesh, once with black and once with white where the mesh is.
   * The mesh shows through whatever lets both through.
   */
  art: Uint8Array | { black: Uint8Array; white: Uint8Array };
  mesh?: Mesh;
  /**
   * What goes over the pictures and under the texts, the same on every card, as RGBA pixels of the whole card. Colors are as they are in PNG
   * files: not multiplied by their opacity.
   */
  overlay?: Uint8Array;
  /** TrueType fonts by a name of your own. */
  fonts: Record<string, Uint8Array>;
  /**
   * Names for fonts that each card brings itself, such as one with only the Japanese or Chinese characters of its texts. They go after one of
   * `fonts` in the `font` of a text.
   */
  cardFonts?: string[];
  /** By a name of your own, which is what a card has its texts under. */
  texts: Record<string, Text>;
  /** The same. No text can have the name of a picture. */
  pictures?: Record<string, Picture>;
}

/** Makes the file that `loadTemplate` takes. */
export const bake = ({
  width,
  height,
  art,
  mesh,
  overlay,
  fonts,
  cardFonts = [],
  texts,
  pictures = {},
}: Template): Uint8Array<ArrayBuffer> => {
  for (const size of [width, height]) {
    if (!(Number.isInteger(size) && size > 0 && size < 65_536)) {
      throw new Error("og: a card needs a width and a height in whole px");
    }
  }
  const { black, white } = ArrayBuffer.isView(art) ? { black: art, white: art } : art;
  for (const pixels of [black, white]) {
    if (pixels.length !== width * height * 4) {
      throw new Error(`og: the art has to be ${width} by ${height} RGBA pixels`);
    }
  }
  if (overlay && overlay.length !== width * height * 4) {
    throw new Error(`og: the overlay has to be ${width} by ${height} RGBA pixels`);
  }
  for (const name in texts) {
    if (Object.hasOwn(pictures, name)) {
      throw new Error(`og: there is both a text and a picture named ${name}`);
    }
  }
  for (const [name, [a, b, c, d]] of Object.entries(fonts)) {
    // OpenType fonts with PostScript outlines start with OTTO, and web fonts with wOFF or wOF2.
    if (a !== 0 || b !== 1 || c !== 0 || d !== 0) {
      throw new Error(`og: the font ${name} isn't a TrueType font`);
    }
  }
  for (const name of cardFonts) {
    if (Object.hasOwn(fonts, name)) {
      throw new Error(`og: the font ${name} is both in the template and from cards`);
    }
  }
  const order = inOrder({ ...texts, ...pictures });
  const names = { baked: Object.keys(fonts), brought: cardFonts };
  const colors = order.flatMap((name) => own(texts, name)?.color ?? []);
  if (colors.filter((color, i) => color !== colors[i - 1]).length > 31) {
    throw new Error("og: the texts change their color more than 31 times");
  }
  const blocks = readBlocks({ width, height, black, white, overlay });
  const under = Object.keys(pictures).map((name) => order.indexOf(name));
  const values = Float64Array.from([
    ...meshNumbers(mesh, blocks),
    names.baked.length,
    cardFonts.length,
    order.length,
    ...order.flatMap((name) => {
      const [text, picture] = [own(texts, name), own(pictures, name)];
      return [
        ...(text ? textNumbers(name, text, names, order) : []),
        ...(picture ? pictureNumbers(name, picture, order) : []),
      ];
    }),
    under.length,
    ...under,
  ]);
  if (values.some((value) => !Number.isFinite(value))) {
    throw new Error("og: a number of the template is missing");
  }
  const items = order.map((name): Item => {
    const picture = own(pictures, name);
    if (!picture) {
      return { name };
    }
    const { width, height, fit, blur, pixelate } = picture;
    const whole = share(["cover", "contain"], fit) * 2;
    return {
      name,
      picture: {
        width,
        height,
        whole,
        ...(blur && { blur }),
        ...(pixelate && { rows: pixelate }),
      },
    };
  });
  const contents: Contents = { items, fonts: cardFonts };
  const make = (counts: number[][]) =>
    new Uint8Array(
      pack("og.blood card 4\n", 8, [
        bakeArt({ width, height }, blocks, counts),
        values,
        new TextEncoder().encode(JSON.stringify(contents)),
        ...Object.values(fonts),
      ]),
    );
  // The tables have to suit the template's cards, which take tables to draw. What a card's symbols are doesn't depend on them.
  const counts = [0, 1, 2, 3].map(() => zeros(256));
  const draw = loadTemplate(make(counts));
  // Large cards have enough symbols in fewer of them.
  samples(texts, Math.min(48, Math.ceil(600_000 / blocks.length))).forEach((card, i) => {
    countSymbols(Buffer.from(draw(card, `${i}`)), blocks.length).forEach((found, table) => {
      found.forEach((count, symbol) => add(nth(counts, table), symbol, count));
    });
  });
  return make(counts);
};
