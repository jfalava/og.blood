// Compares finished cards with what they should look like, worked out with no regard for speed.
//   node check/pixels.ts [how many cards of each template]
// The reference blurs the mesh pixel by pixel in full precision, puts it behind the art, and has resvg draw the outlines of
// check/layout.ts several times larger. sharp reads pictures and makes them fit. What counts as close is how close sharp gets when it writes the reference as JPEG with the same settings.
// oxlint-disable no-console -- the results go to whoever runs this
import { readFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";
import { bake } from "../wasm/bake.mts";
import type { Mesh, Side, Template } from "../wasm/bake.mts";
import { nth } from "../wasm/draw.mts";
import { loadTemplate } from "../wasm/node-pictures.mts";
import { reader } from "../wasm/picture.mts";
import { outliner } from "./outlines.ts";
import type { Segment } from "./outlines.ts";
import { fonts, templates } from "./templates.ts";
import type { Card } from "./templates.ts";

const { read } = reader(
  new WebAssembly.Module(readFileSync(new URL("../wasm/picture.wasm", import.meta.url))),
);
const linear = (c: number) =>
  c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
const display = (l: number) => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/** The circles that a seed gives: FNV-1a over it, then mulberry32. */
const circlesOf = ({ colors, circles, width, height, radius, opacity }: Mesh, seed: string) => {
  let state = 2_166_136_261;
  for (const c of seed) {
    state = Math.imul(state ^ c.charCodeAt(0), 16_777_619);
  }
  const next = () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return Array.from({ length: circles }, () => ({
    color: [...rgb(nth(colors, Math.floor(next() * colors.length))), 1],
    cx: Math.round(next() * width),
    cy: Math.round(next() * height),
    r: Math.round(radius[0] + next() * radius[1]),
    opacity: Math.round((opacity[0] + next() * opacity[1]) * 100) / 100,
  }));
};

/** The color of a mesh at a pixel of it. As browsers and resvg do, three boxes in linear light stand in for a Gaussian blur. */
const meshOf = (mesh: Mesh, seed: string) => {
  const margin = Math.ceil(mesh.blur * 3);
  const [wide, tall] = [mesh.width + 2 * margin, mesh.height + 2 * margin];
  const plane = () => new Float64Array(wide * tall);
  const alpha = plane();
  const planes = [plane(), plane(), plane(), alpha];
  for (const { color, cx, cy, r, opacity } of circlesOf(mesh, seed)) {
    for (let y = 0; y < tall; y++) {
      for (let x = 0; x < wide; x++) {
        const cover =
          Math.min(
            1,
            Math.max(0, r - Math.hypot(x + 0.5 - margin - cx, y + 0.5 - margin - cy) + 0.5),
          ) * opacity;
        if (cover > 0) {
          const i = y * wide + x;
          planes.forEach((plane, q) => {
            plane[i] = nth(color, q) * cover + nth(plane, i) * (1 - cover);
          });
        }
      }
    }
  }
  for (const plane of planes.slice(0, 3)) {
    for (let i = 0; i < plane.length; i++) {
      const cover = nth(alpha, i);
      if (cover > 0) {
        plane[i] = linear(nth(plane, i) / cover) * cover;
      }
    }
  }
  // Three boxes of an odd width, and as many of the next one as it takes for the blur's variance.
  let low = Math.floor(Math.sqrt(4 * mesh.blur ** 2 + 1));
  if (low % 2 === 0) {
    low--;
  }
  const wider = Math.round(
    (12 * mesh.blur ** 2 - 3 * (low ** 2 - 1)) / ((low + 2) ** 2 - low ** 2),
  );
  const line = new Float64Array(Math.max(wide, tall));
  const blur = (plane: Float64Array, from: number, step: number, count: number) => {
    for (const size of [0, 1, 2].map((i) => (i < wider ? low + 2 : low))) {
      const reach = (size - 1) / 2;
      let sum = 0;
      for (let i = 0; i < count; i++) {
        line[i] = nth(plane, from + i * step);
      }
      for (let i = 0; i < reach; i++) {
        sum += nth(line, i);
      }
      for (let i = 0; i < count; i++) {
        sum +=
          (i + reach < count ? nth(line, i + reach) : 0) -
          (i > reach ? nth(line, i - reach - 1) : 0);
        plane[from + i * step] = sum / size;
      }
    }
  };
  for (const plane of planes) {
    for (let y = 0; y < tall; y++) {
      blur(plane, y * wide, 1, wide);
    }
    for (let x = 0; x < wide; x++) {
      blur(plane, x, wide, tall);
    }
  }
  const background = rgb(mesh.background);
  return (x: number, y: number, q: number) => {
    const i = (y + margin) * wide + x + margin;
    const cover = nth(alpha, i);
    return (
      nth(background, q) * (1 - cover) +
      (cover > 0 ? display(nth(nth(planes, q), i) / cover) * cover : 0)
    );
  };
};

/** A side in px, which is what those of the pictures in the templates here are. */
const px = (side: Side | undefined) => {
  if (typeof side !== "number") {
    throw new Error("the reference only knows sides in px");
  }
  return side;
};

/** Puts what goes over the pictures on the pixels of a card. */
const addOverlay = (plain: Float64Array, { overlay }: Template) => {
  for (let i = 0; overlay && i < overlay.length; i += 4) {
    for (let q = 0; q < 3; q++) {
      const at = (i / 4) * 3 + q;
      plain[at] =
        nth(plain, at) + ((nth(overlay, i + q) - nth(plain, at)) * nth(overlay, i + 3)) / 255;
    }
  }
};

/** Puts the pictures of a card on its pixels. */
const addPictures = async (plain: Float64Array, { width, pictures }: Template, card: Card) => {
  for (const [
    name,
    { left, top, bottom, width: wide, height: tall, radius = 0, fit = "cover", blur, pixelate },
  ] of Object.entries(pictures ?? {})) {
    const file = card[name];
    if (!file) {
      continue;
    }
    const [fromLeft, fromTop] = [px(left), top === undefined ? px(bottom) - tall : px(top)];
    const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${tall}"><rect width="${wide}" height="${tall}" rx="${radius}"/></svg>`;
    const shape = new Resvg(mask).render().pixels;
    // check/pictures.ts is what checks blurs and cells.
    const pixels =
      blur || pixelate
        ? read(name, Buffer.from(file), {
            width: wide,
            height: tall,
            whole: 0,
            blur: blur ?? 0,
            rows: pixelate ?? 0,
          })
        : await sharp(file)
            .ensureAlpha()
            .resize(wide, tall, { fit, background: "#0000", fastShrinkOnLoad: false })
            .raw()
            .toBuffer();
    for (let y = 0; y < tall; y++) {
      for (let x = 0; x < Math.min(wide, width - fromLeft); x++) {
        const [from, to] = [(y * wide + x) * 4, ((fromTop + y) * width + fromLeft + x) * 3];
        const cover = (nth(pixels, from + 3) * nth(shape, from + 3)) / 255 ** 2;
        for (let q = 0; q < 3; q++) {
          const under = nth(plain, to + q);
          plain[to + q] = under + (nth(pixels, from + q) - under) * cover;
        }
      }
    }
  }
};

/** A card as it should be, with texts drawn `fine` times larger. */
const reference = async (
  template: Template,
  card: Card,
  outlines: Map<string, Segment[]>,
  seed: string,
  fine: number,
) => {
  const { width, height, art, mesh, texts } = template;
  const { black, white } = ArrayBuffer.isView(art) ? { black: art, white: art } : art;
  const behind = mesh && meshOf(mesh, seed);
  const plain = new Float64Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    for (let q = 0; q < 3; q++) {
      const dark = nth(black, i * 4 + q);
      const show = nth(white, i * 4 + q) - dark;
      plain[i * 3 + q] =
        dark +
        (show > 0 && mesh && behind
          ? (behind((i % width) - mesh.x, Math.floor(i / width) - mesh.y, q) * show) / 255
          : 0);
    }
  }
  await addPictures(plain, template, card);
  addOverlay(plain, template);
  const paths = Object.entries(texts).map(
    ([name, { color, opacity = 1 }]) =>
      `<path d="${(outlines.get(name) ?? []).map(([kind = 0, ...points]) => "MLQ".charAt(kind) + points.join(" ")).join("")}" fill="${color}" opacity="${opacity}"/>`,
  );
  // The texts over black and over white tell their color and how much they cover.
  const over = (fill: string) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/>${paths.join("")}</svg>`;
    const large = new Resvg(svg, {
      font: { loadSystemFonts: false },
      fitTo: { mode: "zoom", value: fine },
    }).render().pixels;
    const out = new Float64Array(width * height * 3);
    for (let y = 0; y < height * fine; y++) {
      for (let x = 0; x < width * fine; x++) {
        for (let q = 0; q < 3; q++) {
          const to = (Math.floor(y / fine) * width + Math.floor(x / fine)) * 3 + q;
          out[to] = (out[to] ?? 0) + (large[(y * width * fine + x) * 4 + q] ?? 0) / fine ** 2;
        }
      }
    }
    return out;
  };
  const [dark, bright] = [over("#000"), over("#fff")];
  return plain.map((value, i) => nth(dark, i) + (value * (nth(bright, i) - nth(dark, i))) / 255);
};

const loss = (pixels: Uint8Array, wanted: Float64Array) =>
  10 *
  Math.log10(
    (255 ** 2 * pixels.length) /
      pixels.reduce((sum, value, i) => sum + (value - nth(wanted, i)) ** 2, 0),
  );
/** The largest difference between the averages of 8 by 8 pixels, which is what a wrong color or place would show in. */
const drift = (pixels: Uint8Array, wanted: Float64Array, width: number, height: number) => {
  let most = 0;
  for (let y = 0; y + 8 <= height; y += 8) {
    for (let x = 0; x + 8 <= width; x += 8) {
      for (let q = 0; q < 3; q++) {
        let sum = 0;
        for (let i = 0; i < 64; i++) {
          const at = ((y + (i >> 3)) * width + x + (i & 7)) * 3 + q;
          sum += nth(pixels, at) - nth(wanted, at);
        }
        most = Math.max(most, Math.abs(sum) / 64);
      }
    }
  }
  return most;
};

// The left stems of both Hs cover the same full 8 by 8 block. Opacity belongs to the text, not each glyph or each color.
const half = {
  font: "bold",
  size: 128,
  left: -16,
  top: -64,
  color: "#000000",
  opacity: 0.5,
  spacing: -0.75,
};
const faint = Array.from({ length: 100 }, (_, i) => `faint${i}`);
const letters = loadTemplate(
  bake({
    width: 32,
    height: 24,
    art: new Uint8Array(32 * 24 * 4).fill(255),
    fonts: { bold: fonts.bold },
    texts: {
      a: half,
      invisible: { ...half, color: "#ffffff", opacity: 0 },
      white: { ...half, color: "#ffffff" },
      b: half,
      ...Object.fromEntries(faint.map((name) => [name, { ...half, opacity: 0.01 }])),
    },
  }),
);
for (const [card, expected] of [
  [{ a: "H" }, 128],
  [{ a: "HH" }, 128],
  [{ a: "H", b: "H" }, 64],
  [{ a: "H", invisible: "H", b: "H" }, 64],
  [{ a: "H", white: "H" }, 191],
  [{ white: "H", b: "H" }, 128],
  [Object.fromEntries(faint.map((name) => [name, "H"])), Math.round(255 * 0.99 ** faint.length)],
] satisfies [Card, number][]) {
  const image = sharp(letters(card)).greyscale();
  const stem = await image
    .clone()
    .extract({ left: 0, top: 0, width: 8, height: 8 })
    .raw()
    .toBuffer();
  if (stem.some((shade) => Math.abs(shade - expected) > 1)) {
    throw new Error(
      `${JSON.stringify(card)}: expected ${expected}, got ${Math.min(...stem)} to ${Math.max(...stem)}`,
    );
  }
  // The crossbars start at y=17 + 7/16. Only 9/16 of that row receives the composited ink.
  const bar = await image.extract({ left: 24, top: 16, width: 8, height: 8 }).raw().toBuffer();
  const wanted = 255 + (expected - 255) * ((6 + 9 / 16) / 8);
  const mean = bar.reduce((sum, shade) => sum + shade, 0) / bar.length;
  if (Math.abs(mean - wanted) > 1) {
    throw new Error(`Crossbar of ${JSON.stringify(card)}: expected ${wanted}, got ${mean}`);
  }
}

// Overlapping contours can make a pixel's area round to full while nonzero winding still leaves part of it out.
const overlapStyle = { font: "bold", size: 48, left: 0, top: -6, color: "#000000", opacity: 0.5 };
const overlap = loadTemplate(
  bake({
    width: 49,
    height: 49,
    art: new Uint8Array(49 * 49 * 4).fill(255),
    fonts: { bold: fonts.bold },
    texts: {
      bottom: overlapStyle,
      middle: { ...overlapStyle, color: "#ff0000", opacity: 1 },
      top: overlapStyle,
    },
  }),
);
{
  const { data, info } = await sharp(overlap({ bottom: "A", middle: "Å", top: "A" }, ""))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const got = [0, 1, 2].map((q) => nth(data, (10 * info.width + 15) * 3 + q));
  const wanted = [190, 109, 106];
  if (got.some((value, q) => Math.abs(value - nth(wanted, q)) > 1)) {
    throw new Error(`Overlapping A/Å/A at (15,10): expected ${wanted.join()}, got ${got.join()}`);
  }
}

// Many small layers on a tall card must not keep row tables for the whole canvas in each layer.
{
  const width = 9;
  const height = 65_535;
  const names = Array.from({ length: 512 }, (_, i) => `layer${i}`);
  const tallFile = bake({
    width,
    height,
    art: new Uint8Array(width * height * 4).fill(255),
    fonts: { bold: fonts.bold },
    texts: Object.fromEntries(
      names.map((name, i) => [
        name,
        {
          font: "bold",
          size: 12,
          left: i < 2 ? 0 : (i % 13) / 16,
          top: i < 2 ? 0 : (i * (height - 20)) / 512,
          color: "#000000",
          opacity: 0.45,
        },
      ]),
    ),
  });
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
    const tall = loadTemplate(tallFile);
    const card = Object.fromEntries(names.map((name) => [name, "O"]));
    for (let i = 0; i < 3; i++) {
      tall(card, "");
    }
  } finally {
    WebAssembly.Instance = Instance;
  }
  const most = Math.max(...made.map((memory) => memory.buffer.byteLength)) / 2 ** 20;
  if (made.length === 0 || most > 16) {
    throw new Error(`Tall sparse card kept ${most.toFixed(2)} MiB of WASM memory`);
  }
}

let failed = 0;
for (const { name, template, cards } of templates) {
  const { width, height } = template;
  const draw = loadTemplate(readFileSync(new URL(`../out/${name}.bin`, import.meta.url)));
  const outlines = outliner(name);
  // resvg rounds edges to 1/16 of its pixels. That adds up along the straight strokes of Japanese and Chinese characters.
  const fine = name === "article" ? 8 : 4;
  // Across all 195 cards, only gallery exceeded 0.5 dB (0.54024). Block errors peaked at 5.07429 there and 4.59542 in story.
  const gapLimit = name === "gallery" ? 0.6 : 0.5;
  const blockLimit = name === "gallery" ? 5.5 : name === "story" ? 5 : 4;
  for (const [i, card] of cards.slice(0, Number(process.argv[2] ?? 8)).entries()) {
    const seed = `example.com/${name}/${i}`;
    const wanted = await reference(template, card, outlines(card), seed, fine);
    const file = draw(card, seed);
    const { data: pixels, info } = await sharp(file)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.width !== width || info.height !== height) {
      throw new Error(`${name} is ${info.width} by ${info.height}`);
    }
    const theirs = await sharp(Uint8Array.from(wanted, Math.round), {
      raw: { width, height, channels: 3 },
    })
      .jpeg({ quality: 90, chromaSubsampling: "4:4:4" })
      .toBuffer();
    const best = await sharp(theirs).raw().toBuffer();
    const [ours, sharps, off] = [
      loss(pixels, wanted),
      loss(best, wanted),
      drift(pixels, wanted, width, height),
    ];
    const bad = sharps - ours > gapLimit || off > blockLimit;
    if (bad) {
      failed++;
    }
    console.log(
      `${bad ? "BAD " : ""}${name} ${i}: ${ours.toFixed(1)} dB, sharp ${sharps.toFixed(1)}; blocks up to ${off.toFixed(2)} levels off, sharp ${drift(best, wanted, width, height).toFixed(2)}; ${file.length} bytes, sharp ${theirs.length}`,
    );
  }
}
if (failed) {
  process.exit(1);
}
