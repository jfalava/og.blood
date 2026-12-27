// Compares cards that bring a font themselves with those of a template that has the same font, which have to have the same bytes.
//   node check/fonts.ts
// oxlint-disable no-console -- the results go to whoever runs this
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
const baked = loadTemplate(bake(template));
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
const errors: [run: () => Uint8Array, wanted: RegExp][] = [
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

console.log(
  wrong.length > 0
    ? `Wrong: ${wrong.join("; ")}`
    : `${cards.length} cards are the same with fonts of their own as with those in the template.`,
);
process.exit(wrong.length > 0 ? 1 : 0);
