// Compares pictures as og.blood reads them with what sharp makes of the same files, and tries files that are damaged or too large.
//   node check/pictures.ts
// oxlint-disable no-console -- the results go to whoever runs this
import { readFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";
import type { Sharp } from "sharp";
import { bake } from "../wasm/bake.mts";
import { load, nth } from "../wasm/draw.mts";
import { reader } from "../wasm/picture.mts";
import type { Size } from "../wasm/picture.mts";
import { fonts } from "./templates.ts";

interface Drawing {
  readonly straight: Buffer;
  readonly width: number;
  readonly height: number;
  readonly sharp: () => Sharp;
}

const module = new WebAssembly.Module(
  readFileSync(new URL("../wasm/picture.wasm", import.meta.url)),
);
const { read, done } = reader(module);

// No two sides or corners look the same, so that a picture that is turned, flipped or cut wrongly differs a lot.
const draw = (width: number, height: number, background: boolean): Drawing => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 300 200" preserveAspectRatio="none"><linearGradient id="sky" x2="1" y2="1"><stop stop-color="#fa4"/><stop offset="1" stop-color="#25c"/></linearGradient>${background ? '<rect width="300" height="200" fill="url(#sky)"/>' : ""}<circle cx="90" cy="70" r="50" fill="#2a6" opacity="0.7"/><path d="M150 190 290 150 220 40Z" fill="#c25"/><path d="M10 180C80 120 120 220 180 150" fill="none" stroke="#fff" stroke-width="6"/><rect x="250" y="10" width="40" height="14" fill="#103"/></svg>`;
  const { pixels, width: w, height: h } = new Resvg(svg).render();
  // Resvg has colors multiplied by their opacity.
  const straight = Buffer.from(pixels);
  for (let i = 0; i < straight.length; i += 4) {
    const alpha = nth(straight, i + 3);
    for (let q = 0; q < 3 && alpha > 0; q++) {
      straight[i + q] = Math.min(255, Math.round((nth(straight, i + q) * 255) / alpha));
    }
  }
  return {
    straight,
    width: w,
    height: h,
    sharp: () => sharp(straight, { raw: { width: w, height: h, channels: 4 } }),
  };
};

/** Formats that sharp doesn't write, in their simplest form. */
const ppm = ({ straight, width, height }: Drawing) =>
  Buffer.concat([Buffer.from(`P6 ${width} ${height} 255\n`), straight.filter((_, i) => i % 4 < 3)]);
const qoi = ({ straight, width, height }: Drawing) => {
  const head = Buffer.from("qoif\0\0\0\0\0\0\0\0\u0004\0", "latin1");
  head.writeUInt32BE(width, 4);
  head.writeUInt32BE(height, 8);
  const pixels = Buffer.alloc(width * height * 5);
  for (let i = 0; i < width * height; i++) {
    pixels.set([0xff, ...straight.subarray(i * 4, i * 4 + 4)], i * 5);
  }
  return Buffer.concat([head, pixels, Buffer.from([0, 0, 0, 0, 0, 0, 0, 1])]);
};
const bmp = ({ straight, width, height }: Drawing) => {
  const head = Buffer.alloc(54);
  head.write("BM");
  const line = Math.ceil((width * 3) / 4) * 4;
  const fields: [at: number, value: number][] = [
    [2, 54 + line * height],
    [10, 54],
    [14, 40],
    [18, width],
    [22, height],
    [26, 1 + 24 * 65_536],
    [34, line * height],
  ];
  for (const [at, value] of fields) {
    head.writeUInt32LE(value, at);
  }
  const pixels = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let q = 0; q < 3; q++) {
        pixels[(height - 1 - y) * line + x * 3 + q] = nth(straight, (y * width + x) * 4 + 2 - q);
      }
    }
  }
  return Buffer.concat([head, pixels]);
};

let failed = 0;
const report = (good: boolean, text: string) => {
  if (!good) {
    failed++;
  }
  console.log(`${good ? "" : "BAD "}${text}`);
};

/** The average and the largest difference of two pictures of `width`, once with their opacity multiplied in. */
const compare = (ours: Uint8Array, theirs: Uint8Array): [average: number, largest: number] => {
  let [sum, most] = [0, 0];
  for (let i = 0; i < ours.length; i++) {
    const [mine, other] = [nth(ours, i), nth(theirs, i)];
    const off =
      i % 4 === 3 ? mine - other : (mine * nth(ours, i | 3) - other * nth(theirs, i | 3)) / 255;
    sum += Math.abs(off);
    most = Math.max(most, Math.abs(off));
  }
  return [sum / ours.length, most];
};
// Of pictures of 640 by 400, upright or on their side, all of these show whole pixels, so sharp doesn't round what it cuts off either.
const places: Size[] = [
  { width: 96, height: 96, whole: 0 },
  { width: 240, height: 120, whole: 0 },
  { width: 240, height: 160, whole: 1 },
  { width: 80, height: 200, whole: 1 },
  { width: 320, height: 320, whole: 0 },
];
interface Limits {
  readonly limit: number;
  readonly most: number;
}
/** `same` is a PNG file of the same picture, for formats that sharp can't read. */
const check = async (
  label: string,
  file: Uint8Array,
  { limit = 0.6, most: allowed = 40 }: Partial<Limits> = {},
  same = file,
) => {
  let [worst, most] = [0, 0];
  for (const place of places) {
    const { width, height, whole } = place;
    const ours = read(label, file, place);
    const theirs = await sharp(same)
      .autoOrient()
      .ensureAlpha()
      .resize(width, height, {
        fit: whole ? "contain" : "cover",
        background: "#0000",
        fastShrinkOnLoad: false,
      })
      .raw()
      .toBuffer();
    const [average, largest] = compare(ours, theirs);
    [worst, most] = [Math.max(worst, average), Math.max(most, largest)];
  }
  report(
    worst <= limit && most <= allowed,
    `${label}: ${worst.toFixed(2)} of 255 off on average, ${most.toFixed(0)} at most`,
  );
};

const [photo, clear] = [draw(640, 400, true), draw(640, 400, false)];
const formats: Record<string, Sharp> = {
  PNG: photo.sharp().png(),
  "PNG with transparency": clear.sharp().png(),
  "PNG of 256 colors": photo.sharp().png({ palette: true }),
  "PNG, interlaced": clear.sharp().png({ progressive: true }),
  "PNG of grays": photo.sharp().removeAlpha().grayscale().png(),
  "PNG of 16 bits": photo.sharp().removeAlpha().toColorspace("rgb16").png(),
  JPEG: photo.sharp().jpeg({ quality: 90 }),
  "JPEG, progressive": photo.sharp().jpeg({ quality: 90, progressive: true }),
  "JPEG, 4:4:4": photo.sharp().jpeg({ quality: 90, chromaSubsampling: "4:4:4" }),
  "JPEG of grays": photo.sharp().grayscale().jpeg({ quality: 90 }),
  "JPEG of CMYK": photo.sharp().removeAlpha().toColorspace("cmyk").jpeg({ quality: 95 }),
  WebP: photo.sharp().webp({ quality: 90 }),
  "WebP with transparency": clear.sharp().webp({ quality: 90 }),
  "WebP, lossless": clear.sharp().webp({ lossless: true }),
  GIF: clear.sharp().gif(),
};
// Of 16 bits, the lower 8 are dropped instead of rounded. sharp converts CMYK with a color profile, and og.blood without.
const limits: Record<string, Partial<Limits>> = {
  "PNG of 16 bits": { limit: 0.5 },
  "JPEG of CMYK": { limit: 15, most: 110 },
};
for (const [label, file] of Object.entries(formats)) {
  await check(label, await file.toBuffer(), limits[label]);
}
const [opaque, transparent] = [
  await photo.sharp().png().toBuffer(),
  await clear.sharp().png().toBuffer(),
];
const written: [label: string, file: Buffer, same: Buffer][] = [
  ["PPM", ppm(photo), opaque],
  ["QOI", qoi(clear), transparent],
  ["BMP", bmp(photo), opaque],
];
for (const [label, file, same] of written) {
  await check(label, file, {}, same);
}
for (let orientation = 1; orientation <= 8; orientation++) {
  await check(
    `JPEG with orientation ${orientation}`,
    await photo.sharp().withMetadata({ orientation }).jpeg({ quality: 90 }).toBuffer(),
  );
}
await check(
  "PNG with orientation 6",
  await photo.sharp().withMetadata({ orientation: 6 }).png().toBuffer(),
);
await check(
  "WebP with orientation 8",
  await photo.sharp().withMetadata({ orientation: 8 }).webp({ quality: 90 }).toBuffer(),
);
await check(
  "JPEG of 10 megapixels",
  await draw(4096, 2560, true).sharp().jpeg({ quality: 90 }).toBuffer(),
);
await check(
  "JPEG of 50 megapixels, on its side",
  await sharp(opaque)
    .resize(8960, 5600, { fit: "fill" })
    .withMetadata({ orientation: 6 })
    .jpeg({ quality: 90 })
    .toBuffer(),
);
// Here both round, each in its own way, by less than half a pixel.
await check(
  "JPEG of odd sizes",
  await draw(1283, 857, true).sharp().jpeg({ quality: 90 }).toBuffer(),
  { limit: 2, most: 255 },
);
await check("PNG of 1 by 1", await draw(1, 1, true).sharp().png().toBuffer());

// Enlarged pictures, which sharp puts a part of a pixel off: 4 levels more with every pixel, in the middle of a picture of 60 by 60.
const slope = await sharp(
  Buffer.from(Array.from({ length: 60 * 60 * 3 }, (_, i) => (Math.floor(i / 3) % 60) * 4)),
  { raw: { width: 60, height: 60, channels: 3 } },
)
  .png()
  .toBuffer();
const large = read("slope", slope, { width: 97, height: 97, whole: 0 });
const off = Math.max(
  ...Array.from({ length: 77 }, (_, i) =>
    Math.abs(nth(large, (48 * 97 + i + 10) * 4) - (((i + 10.5) * 60) / 97 - 0.5) * 4),
  ),
);
report(off <= 1, `Enlarged: ${off.toFixed(2)} levels off at most`);

// Blurs, next to the same picture blurred pixel by pixel, which goes on mirrored past its sides. Blood's `resize`
// makes shapes on a clear background cover a little more, as it can't go below nothing next to them.
const [wide, tall] = [150, 110];
const plainly = (file: Uint8Array) => read("blur", file, { width: wide, height: tall, whole: 0 });
const mirrored = (at: number, size: number) => {
  const turn = ((at % (size * 2)) + size * 2) % (size * 2);
  return Math.min(turn, size * 2 - 1 - turn);
};
const slowBlur = (pixels: Uint8Array, blur: number, width: number, height: number) => {
  // Colors count as much as they cover.
  let values = Array.from(pixels, (value, i) =>
    i % 4 === 3 ? value : (value * nth(pixels, i | 3)) / 255,
  );
  const reach = Math.ceil(blur * 4);
  const weights = Array.from({ length: reach * 2 + 1 }, (_, i) =>
    Math.exp(-0.5 * ((i - reach) / blur) ** 2),
  );
  const sum = weights.reduce((all, weight) => all + weight, 0);
  for (const [stepX, stepY] of [
    [1, 0],
    [0, 1],
  ] satisfies [number, number][]) {
    values = values.map((_, i) => {
      const [x, y] = [(i >> 2) % width, Math.floor((i >> 2) / width)];
      return weights.reduce((all, weight, k) => {
        const fromX = mirrored(x + (k - reach) * stepX, width);
        const fromY = mirrored(y + (k - reach) * stepY, height);
        return all + (nth(values, (fromY * width + fromX) * 4 + (i & 3)) * weight) / sum;
      }, 0);
    });
  }
  return Uint8Array.from(values, (value, i) =>
    Math.round(i % 4 === 3 ? value : Math.min(255, (value * 255) / (nth(values, i | 3) || 1))),
  );
};
for (const [label, file, limit] of [
  ["a photo", opaque, 0.5],
  ["a picture with transparency", transparent, 2.5],
] satisfies [string, Buffer, number][]) {
  for (const blur of [1, 3, 12, 40]) {
    const [average, most] = compare(
      read("blur", file, { width: wide, height: tall, whole: 0, blur }),
      slowBlur(plainly(file), blur, wide, tall),
    );
    report(
      average <= limit && most <= 6,
      `A blur of ${blur} px on ${label}: ${average.toFixed(2)} of 255 off on average, ${most.toFixed(0)} at most`,
    );
  }
}

// At 200 px the reduced image has two columns but just one row. Every row must match, even at rounding boundaries.
const pattern = await sharp(
  Buffer.from(Array.from({ length: 40_000 }, (_, i) => (i * 71 + Math.floor(i / 400) * 67) % 256)),
  { raw: { width: 100, height: 100, channels: 4 } },
)
  .png()
  .toBuffer();
const strip = { width: 100, height: 17, whole: 0 };
const blurred = read("strip", pattern, { ...strip, blur: 200 });
const [mean, peak] = compare(
  blurred,
  slowBlur(read("strip", pattern, strip), 200, strip.width, strip.height),
);
report(
  mean <= 0.5 && peak <= 1,
  `Single-row blur: ${mean.toFixed(2)} off on average, ${peak} at most`,
);
report(
  blurred.every((value, i) => value === blurred[i % (strip.width * 4)]),
  "Identical rows after single-row blur",
);

// Cells, next to plain averages of the pixels that they cover. sharp's sizes don't do for this, as its filter sharpens like Blood's.
const shows = { left: 47, top: 0, width: 545, height: 400 };
/** How much of a pixel is in a cell, of a side of `size` pixels in `cells`. */
const within = (pixel: number, cell: number, size: number, cells: number) =>
  Math.max(
    0,
    Math.min(pixel + 1, ((cell + 1) * size) / cells) - Math.max(pixel, (cell * size) / cells),
  );
const averages = (pixels: Uint8Array, columns: number, rows: number) => {
  const sums = new Float64Array(columns * rows * 4);
  for (let row = 0; row < rows; row++) {
    for (let y = 0; y < shows.height; y++) {
      const down = within(y, row, shows.height, rows);
      for (let column = 0; down > 0 && column < columns; column++) {
        const first = Math.floor((column * shows.width) / columns);
        const last = Math.ceil(((column + 1) * shows.width) / columns);
        for (let x = first; x < Math.min(last, shows.width); x++) {
          const at = (y * shows.width + x) * 4;
          const share = down * within(x, column, shows.width, columns) * nth(pixels, at + 3);
          const to = (row * columns + column) * 4;
          for (let q = 0; q < 4; q++) {
            sums[to + q] = nth(sums, to + q) + share * (q === 3 ? 1 : nth(pixels, at + q));
          }
        }
      }
    }
  }
  const area = (shows.width * shows.height) / (columns * rows);
  return Uint8Array.from(sums, (sum, i) =>
    Math.round(i % 4 === 3 ? sum / area : sum / (nth(sums, i | 3) || 1)),
  );
};
for (const [label, file] of [
  ["a photo", opaque],
  ["a picture with transparency", transparent],
] satisfies [string, Buffer][]) {
  const pixels = await sharp(file).ensureAlpha().extract(shows).raw().toBuffer();
  for (const [rows, columns] of [
    [21, 29],
    [1, 1],
    [109, 149],
  ] satisfies [number, number][]) {
    const cells = averages(pixels, columns, rows);
    const actual = read("cells", file, { width: wide, height: tall, whole: 0, rows });
    const first: number[] = [];
    let uniform = true;
    const [average, most] = compare(
      actual,
      Uint8Array.from({ length: wide * tall * 4 }, (_, i) => {
        const [x, y] = [(i >> 2) % wide, Math.floor((i >> 2) / wide)];
        const row = Math.floor(((y + 0.5) * rows) / tall);
        const column = Math.floor(((x + 0.5) * columns) / wide);
        const at = (row * columns + column) * 4 + (i & 3);
        const value = nth(actual, i);
        first[at] ??= value;
        uniform &&= first[at] === value;
        return nth(cells, at);
      }),
    );
    report(uniform, `Identical RGBA within each cell of ${label} at ${rows} rows`);
    report(
      most <= 1.5,
      `${rows} rows of ${columns} cells of ${label}: ${average.toFixed(2)} of 255 off on average, ${most.toFixed(1)} at most`,
    );
  }
}

/** What reading a file ends in, which has to be pixels or an error that names the picture. */
const outcome = (file: Uint8Array, [width, height]: readonly [number, number] = [60, 40]) => {
  try {
    read("avatar", file, { width, height, whole: 0 });
    done();
    return "drawn";
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }
    return error.name === "RuntimeError" ? `trap: ${error.message}` : error.message;
  }
};
const plain = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#123" } });
const text = (value: string) => new TextEncoder().encode(value);
// Uncompressed 2×2 BGR. Without the TGA 2.0 footer, image.inspect itself would refuse it.
const tga = Buffer.concat([
  Buffer.from([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2, 0, 24, 0]),
  Buffer.alloc(2 * 2 * 3 + 8),
  text("TRUEVISION-XFILE.\0"),
]);
const strange: [label: string, file: Uint8Array, wanted: RegExp][] = [
  ["a TGA file", tga, /avatar isn't a PNG/u],
  ["an HTML page", text("<!doctype html><title>Not found</title>"), /avatar isn't a PNG/u],
  ["one byte", text("x"), /avatar isn't a PNG/u],
  ["an SVG file", text('<svg xmlns="http://www.w3.org/2000/svg"/>'), /avatar isn't a PNG/u],
  ["an AVIF file", await photo.sharp().avif().toBuffer(), /avatar isn't a PNG/u],
  [
    "a TIFF file",
    await photo.sharp().tiff({ compression: "none" }).toBuffer(),
    /avatar isn't a PNG/u,
  ],
  ["a PNG file of 3000 by 3000", await plain(3000, 3000).png().toBuffer(), /drawn/u],
  [
    "a PNG file of 3001 by 3000",
    await plain(3001, 3000).png().toBuffer(),
    /avatar has too many pixels/u,
  ],
];
for (const [label, file, wanted] of strange) {
  report(wanted.test(outcome(file)), `${label}: ${outcome(file)}`);
}
// The most pixels that JPEG files can have, and one row or column more. A place of 1200 by 630 needs half the size of a file 3000 wide.
const avatar: [number, number] = [60, 40];
const wideCard: [number, number] = [1200, 630];
const jpeg = (width: number, height: number, progressive: boolean, chromaSubsampling = "4:2:0") =>
  plain(width, height).jpeg({ progressive, chromaSubsampling }).toBuffer();
const full = await jpeg(4001, 4000, true, "4:4:4");
const jpegs: [label: string, file: Uint8Array, place: [number, number], fits: boolean][] = [
  ["8192 by 8192", await jpeg(8192, 8192, false), avatar, true],
  ["8193 by 8192", await jpeg(8193, 8192, false), avatar, false],
  ["8192 by 8192, shown large", await jpeg(8192, 8192, false), wideCard, true],
  ["3000 by 8333, shown large", await jpeg(3000, 8333, false), wideCard, true],
  ["3000 by 8334, shown large", await jpeg(3000, 8334, false), wideCard, false],
  ["5000 by 5000, progressive", await jpeg(5000, 5000, true), avatar, true],
  ["5001 by 5000, progressive", await jpeg(5001, 5000, true), avatar, false],
  ["4000 by 4000, progressive in 4:4:4", await jpeg(4000, 4000, true, "4:4:4"), avatar, true],
  ["4001 by 4000, progressive in 4:4:4", full, avatar, false],
  [
    "4001 by 4000, with a marker that has no size",
    Buffer.concat([full.subarray(0, 2), Buffer.from([0xff, 0xd0]), full.subarray(2)]),
    avatar,
    false,
  ],
];
for (const [label, file, place, fits] of jpegs) {
  const end = outcome(file, place);
  report(
    fits ? end === "drawn" : end.includes("avatar has too many pixels"),
    `a JPEG file of ${label}: ${end}`,
  );
}

// Every format cut short in many places, and with random bytes changed.
let state = 7;
const random = (n: number) => {
  state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
  return Math.floor((state / 2 ** 32) * n);
};
const [little, littleClear] = [draw(90, 60, true), draw(90, 60, false)];
const small = {
  PNG: await littleClear.sharp().png().toBuffer(),
  JPEG: await little.sharp().withMetadata({ orientation: 6 }).jpeg().toBuffer(),
  "progressive JPEG": await little.sharp().jpeg({ progressive: true }).toBuffer(),
  WebP: await littleClear.sharp().webp().toBuffer(),
  "lossless WebP": await littleClear.sharp().webp({ lossless: true }).toBuffer(),
  GIF: await littleClear.sharp().gif().toBuffer(),
  PPM: ppm(little),
  QOI: qoi(littleClear),
  BMP: bmp(little),
};
for (const [label, file] of Object.entries(small)) {
  const found = new Map<string, number>();
  for (let i = 0; i < 400; i++) {
    const broken = Buffer.from(i % 2 ? file.subarray(0, random(file.length)) : file);
    if (i % 2 === 0) {
      for (let k = 0; k <= random(4); k++) {
        broken[random(broken.length)] = random(256);
      }
    }
    const end = outcome(broken);
    found.set(end, (found.get(end) ?? 0) + 1);
  }
  report(
    ![...found.keys()].some((end) => end.startsWith("trap")),
    `400 damaged ${label} files: ${Array.from(
      found,
      ([end, n]) => `${n} ${end.replace("og: avatar ", "")}`,
    ).join(", ")}`,
  );
}
const renderer = new WebAssembly.Module(readFileSync(new URL("../wasm/og.wasm", import.meta.url)));
// Compare a drawing with independently specified pixels through layout, compositing and JPEG.
const decorate = load(
  renderer,
  bake({
    width: 24,
    height: 16,
    art: new Uint8Array(24 * 16 * 4).fill(255),
    fonts: {},
    texts: {},
    pictures: {
      bands: { left: 1, top: 2, width: 18, height: 14 },
      box: { left: 6, top: 1, width: 5, height: 5 },
      dots: { left: 11, top: 2, width: 3, height: 1 },
    },
  }),
  reader(module),
);
const png = async (width: number, pixels: number[][]) =>
  Uint8Array.from(
    await sharp(Buffer.from(pixels.flat()), {
      raw: { width, height: pixels.length / width, channels: 4 },
    })
      .png()
      .toBuffer(),
  );
const red = [255, 0, 0, 255];
const blue = [0, 0, 255, 255];
const white = [255, 255, 255, 255];
// The period crosses block boundaries, ends partway through a repeat, and sits behind two pictures.
const row = Array.from({ length: 18 }, (_, i) => (i < 9 ? red : blue));
const dotted = row.map((color, i) => (i % 3 === 1 ? white : color));
const black = (alpha: number) => [0, 0, 0, alpha];
// A 3 by 3 white square with rounded corners and a black shadow one pixel below.
const upper = [248, 248, 248, 208];
const lower = [237, 237, 237, 218];
const files = decorate({
  bands: await png(18, Array.from({ length: 14 }, (_, y) => (y % 3 === 1 ? dotted : row)).flat()),
  box: await png(5, [
    black(3),
    black(6),
    black(8),
    black(6),
    black(3),
    black(11),
    upper,
    white,
    upper,
    black(11),
    black(26),
    white,
    white,
    white,
    black(26),
    black(32),
    lower,
    white,
    lower,
    black(32),
    black(26),
    black(60),
    black(75),
    black(60),
    black(26),
  ]),
  dots: await png(3, [red, red, blue]),
});
const shapes = decorate({
  bands: {
    kind: "bands",
    colors: ["#ff0000", "#0000ff"],
    dots: { period: 3, radius: 0.5, opacity: 1 },
  },
  box: {
    kind: "rect",
    width: 3,
    height: 3,
    radius: 1,
    color: "#ffffff",
    shadow: { y: 1, blur: 1, opacity: 0.5 },
  },
  dots: {
    kind: "discs",
    discs: [
      { x: 0.5, y: 0.5, radius: 1.75, color: "#ff0000" },
      { x: 2.5, y: 0.5, radius: 1.5, color: "#0000ff" },
    ],
  },
});
report(
  Buffer.from(files).equals(shapes),
  "Dotted bands, rounded shadow and overlapping discs match PNGs",
);
// Repeated 8x8 blocks cross rows and follow different DC levels. A box edge can change
// just the last pixels of a block even when its first pixel is still transparent.
const frame = { width: 768, height: 512, top: 0 };
const repeated = bake({
  width: frame.width,
  height: frame.height,
  art: new Uint8Array(frame.width * frame.height * 4).fill(255),
  fonts: {},
  texts: {},
  pictures: { strip: frame, box: frame },
});
const stripes = {
  kind: "bands",
  colors: ["#ff0000", "#0000ff"],
  dots: { period: 10, radius: 1.5, opacity: 1 },
} as const;
const bandPixels = Buffer.alloc(frame.width * frame.height * 4);
const box = Buffer.alloc(bandPixels.length);
for (let y = 0; y < frame.height; y++) {
  for (let x = 0; x < frame.width; x++) {
    const at = (y * frame.width + x) * 4;
    const dx = (x % 384) % 10;
    const dy = y % 10;
    const dot = (dx === 4 || dx === 5) && (dy === 4 || dy === 5);
    bandPixels.set(dot ? white : x < 384 ? red : blue, at);
    if (x >= 87 && x < 685 && y >= 63 && y < 367) {
      box.set(white, at);
    } else if (x >= 94 && x < 692 && y >= 68 && y < 372) {
      box[at + 3] = 128;
    }
  }
}
// The reference reader passes through the independently drawn RGBA planes.
const raw = { read: (_name: string, bytes: Uint8Array) => bytes, done: () => {} };
const render = load(renderer, repeated, raw);
report(
  Buffer.from(render({ strip: bandPixels, box })).equals(
    render({
      strip: stripes,
      box: {
        kind: "rect",
        left: 87,
        top: 63,
        width: 598,
        height: 304,
        color: "#ffffff",
        shadow: { x: 7, y: 5, blur: 0.01, opacity: 0.5 },
      },
    }),
  ),
  "Repeated dots and offset shadow spans match independent pixels across JPEG blocks",
);
const place = (i: number) => ({ left: i * 171, top: 0, width: 171, height: 300 });
const template = bake({
  width: 1200,
  height: 300,
  art: new Uint8Array(1200 * 300 * 4),
  fonts,
  texts: {},
  pictures: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`p${i}`, place(i)])),
});
const seven = (file: Uint8Array<ArrayBuffer>) =>
  Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`p${i}`, file]));
// Count all WASM memory allocated before collection. Start each case cold, sharing one reader across its templates.
const measure = (label: string, most: number, count: number, run: () => void) => {
  const Instance = WebAssembly.Instance;
  const made: WebAssembly.Memory[] = [];
  WebAssembly.Instance = class extends Instance {
    constructor(source: WebAssembly.Module, imports?: WebAssembly.Imports) {
      super(source, imports);
      const { memory } = this.exports;
      if (!memory || !("buffer" in memory)) {
        throw new Error("Missing WASM memory");
      }
      made.push(memory);
    }
  };
  try {
    run();
  } finally {
    WebAssembly.Instance = Instance;
  }
  const all = made.reduce((sum, memory) => sum + memory.buffer.byteLength, 0) / 2 ** 20;
  report(
    made.length >= count && all > 0 && all <= most,
    `${label}: ${all} MiB from ${made.length} instances`,
  );
};
const memoryOf = (label: string, most: number, count: number, file: Uint8Array<ArrayBuffer>) => {
  measure(label, most, count + 1, () => {
    const pictures = reader(module);
    for (let i = 0; i < count; i++) {
      load(renderer, template, pictures)(seven(file));
    }
  });
};
// A different translucent picture in every block exhausts the scan budget. Repeated draws
// must still encode every pixel without accumulating a cache across cards.
const noise = Uint8Array.from({ length: bandPixels.length }, (_, i) =>
  i % 4 === 3 ? 192 : random(256),
);
const expected = Buffer.from(render({ strip: bandPixels, box: noise }));
measure("Repeated bands with a noisy upper picture", 11, 1, () => {
  const fresh = load(renderer, repeated, raw);
  for (let i = 0; i < 3; i++) {
    report(expected.equals(fresh({ strip: stripes, box: noise })), `Noisy bands draw ${i + 1}`);
  }
});
const [huge, usual] = [
  Uint8Array.from(await plain(2000, 2500).png().toBuffer()),
  Uint8Array.from(await plain(1280, 1260).png().toBuffer()),
];
memoryOf("Seven pictures of 5 megapixels", 64, 1, huge);
memoryOf("Six templates with pictures of 1.6 megapixels", 64, 6, usual);
memoryOf("Seven JPEG pictures of 67 megapixels", 32, 1, Uint8Array.from(nth(jpegs, 0)[1]));
if (failed) {
  process.exit(1);
}
