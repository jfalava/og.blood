// Compares cards that bring a font themselves with those of a template that has the same font, which have to have the same bytes. Also draws
// a character with a mirrored part.
//   node check/fonts.ts
// oxlint-disable no-console -- the results go to whoever runs this
import { throws } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import sharp from "sharp";
import { bake } from "../wasm/bake.mts";
import { loadTemplate } from "../wasm/node.mts";
import { nth } from "../wasm/draw.mts";
import { templates } from "./templates.ts";
import type { Card } from "./templates.ts";

const { template, cards } = nth(
  templates.filter(({ name }) => name === "article"),
  0,
);
const { ja: japanese, zh: chinese, ...fonts } = template.fonts;
const [ja, zh] = [Uint8Array.from(japanese ?? []), Uint8Array.from(chinese ?? [])];
const article = bake(template);
const baked = loadTemplate(article);
const brought = loadTemplate(bake({ ...template, fonts, cardFonts: ["ja", "zh"] }));
const texts = (card: Card) =>
  Object.fromEntries(Object.entries(card).map(([name, text]) => [name, text.toString()]));
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;
const wrong: string[] = [];
const expect = (good: boolean, what: string) => {
  if (!good) {
    wrong.push(what);
  }
};

const plain = { title: "Without any of them", summary: "Only letters" };
for (const [i, card] of cards.entries()) {
  const want = baked(texts(card), `${i}`);
  expect(same(brought(texts(card), `${i}`, { ja, zh }), want), `card ${i}`);
  // Another copy of a font is another font to the loader, and one that is gone has to leave nothing behind.
  if (i % 8 === 0) {
    const [first, second] = [brought(texts(card)), brought(texts(card), "", { ja: ja.slice() })];
    expect(!same(first, second), `card ${i} without fonts`);
    expect(same(brought(texts(card)), first), `card ${i} after fonts are gone`);
    expect(same(brought(plain, "", { zh }), baked(plain, "")), `letters after card ${i}`);
  }
}

const problem = (run: () => Uint8Array) => {
  try {
    run();
  } catch (error) {
    return String(error);
  }
  return "none";
};
const title = nth([template.texts["title"]], 0) ?? { font: "", size: 1, color: "" };
const only = (font: string[]) => () =>
  bake({ ...template, fonts, cardFonts: ["ja"], texts: { title: { ...title, font } } });
const card = texts(nth(cards, 0));
const broken = Buffer.from(ja);
const record = broken.indexOf("cmap", 12);
const cmap = broken.readUInt32BE(record + 8);
const outside = Buffer.from(ja);
outside.writeUInt32BE(broken.readUInt32BE(record + 12), cmap + 8);
for (let i = 0; i < broken.readUInt16BE(cmap + 2); i++) {
  broken.writeUInt32BE(0x7f_ff_ff_ff, cmap + 8 + i * 8);
}
const errors: [run: () => Uint8Array, wanted: RegExp][] = [
  [() => brought(card, "", { ja: new Uint8Array() }), /the font ja isn't a TrueType/u],
  [() => brought(card, "", { ja: outside }), /the font ja isn't a TrueType/u],
  [() => brought(card, "", { ja: broken }), /the font ja isn't a TrueType/u],
  [() => bake({ ...template, fonts: { ...template.fonts, ja: broken } }), /fonts can't be read/u],
  [() => brought(card, "", { ko: ja }), /no font from cards named ko/u],
  [() => brought(card, "", { ja: Buffer.from("wOF2 and more") }), /the font ja isn't a TrueType/u],
  [only(["serif", "ko"]), /has the font ko, which isn't one of/u],
  [only(["ja", "serif"]), /needs a first font that is in the template/u],
  [only([]), /needs a first font/u],
  [() => bake({ ...template, cardFonts: ["ja"] }), /the font ja is both/u],
  [() => bake({ ...template, fonts: { serif: Buffer.from("OTTO") } }), /serif isn't a TrueType/u],
];
for (const [run, wanted] of errors) {
  const found = problem(run);
  expect(wanted.test(found), `the error ${String(wanted)} was: ${found}`);
}
expect(same(brought(card, "", { ja, zh }), baked(card, "")), "a card after errors");

const damaged = Buffer.from(article);
const length = damaged.readUInt32LE(28);
for (const short of [0, length - 8, length - 1]) {
  damaged.writeUInt32LE(short, 28);
  throws(() => loadTemplate(damaged), /og: this isn't a template/u);
}
damaged.writeUInt32LE(length, 28);
const art = damaged.readUInt32LE(16);
damaged.writeUInt32LE(0xff_ff_ff_ff, art + 16);
throws(() => loadTemplate(damaged), /og: this isn't a template/u);
expect(same(loadTemplate(article)(card), baked(card)), "a card after template errors");

// Kulim Park has a plus of two dashes. With the second one mirrored, and on the right of the first, the two touch in the middle of a pixel.
// Moved to the left, they cover the same place in opposite directions, which makes a hole in browsers too.
const kulim = readFileSync(
  createRequire(import.meta.url).resolve(
    "@expo-google-fonts/kulim-park/400Regular/KulimPark_400Regular.ttf",
  ),
);
const turned = kulim.indexOf(Buffer.from("0256000300004000c0000000", "hex"));
for (const [offset, open] of [
  [1090, []],
  [840, [33, 51]],
] satisfies [number, number[]][]) {
  const mirrored = Buffer.from(kulim);
  [offset, 0, -0x40_00, 0, 0, 0x40_00].forEach((v, i) => mirrored.writeInt16BE(v, turned + i * 2));
  const file = loadTemplate(
    bake({
      width: 160,
      height: 160,
      art: new Uint8Array(160 * 160 * 4).fill(255),
      fonts: { mirrored },
      texts: { dashes: { font: "mirrored", size: 100, color: "#000000", top: 16 } },
    }),
  )({ dashes: "+" });
  const pixels = await sharp(file).greyscale().raw().toBuffer();
  const dark = Array.from({ length: 160 }, (_, y) => y).filter(
    (y) => nth(pixels, y * 160 + 15) < 40,
  );
  const middle = nth(dark, dark.length >> 1);
  const [from = 0, to = 0] = open;
  for (let x = 8; x < (offset - 50) / 10 - 2; x++) {
    // Close to the hole it can be either.
    const hole = x >= from && x <= to;
    if (open.length > 0 && !hole && x > from - 6 && x < to + 6) {
      continue;
    }
    const shade = nth(pixels, middle * 160 + x);
    expect(hole ? shade > 200 : shade < 40, `${shade} at ${x} with parts at ${offset}`);
  }
}

console.log(
  wrong.length > 0
    ? `Wrong: ${wrong.join("; ")}`
    : `${cards.length} cards are the same with fonts of their own as with those in the template.`,
);
process.exit(wrong.length > 0 ? 1 : 0);
