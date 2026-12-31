// Compares where every glyph goes with what Satori draws for the same layout, by the points of all outlines.
//   node check/layout.ts
// oxlint-disable no-console -- the results go to whoever runs this
import { deepStrictEqual, ok } from "node:assert/strict";
import { unlinkSync, writeFileSync } from "node:fs";
import Breaker from "linebreak";
import satori from "satori";
import { bake } from "../wasm/bake.mts";
import { nth } from "../wasm/draw.mts";
import type { Template, Text } from "../wasm/bake.mts";
import { outliner, put, wasm } from "./outlines.ts";
import type { Segment } from "./outlines.ts";
import { after, familyOf, fonts as faces, templates, textOf } from "./templates.ts";
import type { Element, Style } from "./templates.ts";

/** Where a font has its units per em, how far its lines reach above and below the baseline, and how wide a space is. */
const placesIn = (font: Buffer) => {
  const table = (tag: string) => {
    let at = 12;
    while (font.toString("latin1", at, at + 4) !== tag) {
      at += 16;
    }
    return font.readUInt32BE(at + 8);
  };
  const reach = table("hhea") + 4;
  const out = wasm.blood_alloc(20, 16) >>> 0;
  wasm.check_shape(wasm.check_font(put(font), font.length), put(Buffer.from(" ")), 1, 0, out, 5);
  const [space = 0] = new Int32Array(wasm.memory.buffer, out, 1);
  // The last glyphs of a font can share one width.
  if (space >= font.readUInt16BE(reach + 30)) {
    throw new Error("a space without a width of its own");
  }
  const units = font.readUInt16BE(table("head") + 18);
  return { units, reach, below: reach + 2, space: table("hmtx") + space * 4 };
};

/** How much wider than in the first font a space is in others for Satori, in ems: fonts only have whole units. */
const drift = new Map<string, number>();

/**
 * The fonts of a template for Satori, and once more for texts that have them after another one. Satori moves a line down for characters in a
 * taller font, and takes a space from the font of the character before it, or measures one that it draws in another. og.blood takes both
 * from the first font, as CSS does for lines with a height of their own, so there the others get them from that.
 */
const fontsOf = ({ fonts, texts }: Template) => {
  const all = new Map(Object.entries(fonts).map(([name, data]) => [name, Buffer.from(data)]));
  for (const { font } of Object.values(texts)) {
    const [first = "", ...others] = [font].flat();
    const model = all.get(first);
    for (const name of others) {
      const copy = Buffer.from(all.get(name) ?? "");
      const [from, to] = [placesIn(model ?? copy), placesIn(copy)];
      for (const key of ["reach", "below", "space"] as const) {
        const size = ((model ?? copy).readInt16BE(from[key]) * to.units) / from.units;
        copy.writeInt16BE(Math.round(size), to[key]);
        drift.set(after(name, first), Math.abs(Math.round(size) - size) / to.units);
      }
      all.set(after(name, first), copy);
    }
  }
  return Array.from(all, ([name, data]) => ({
    name,
    data,
    weight: 400 as const,
    style: "normal" as const,
  }));
};

const EASTERN = /[\u2e80-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]/u;
/** What has to fit on a line: everything between two spaces, or between two places where a line can end next to a Japanese or Chinese character. */
const unbroken = (text: string) =>
  text.split(" ").flatMap((word) => {
    const breaker = new Breaker(word);
    const parts: string[] = [];
    let from = 0;
    for (let next = breaker.nextBreak(); next; next = breaker.nextBreak()) {
      const { position } = next;
      if (position === word.length || EASTERN.test(word.slice(position - 1, position + 1))) {
        parts.push(word.slice(from, position));
        from = position;
      }
    }
    return parts;
  });

/** The first of a text's sizes at which it fits, from sizes that Satori measures. */
const sizeOf = async (
  template: Template,
  fonts: ReturnType<typeof fontsOf>,
  name: string,
  words: string,
) => {
  const text = textOf(template, name);
  const { font, spacing = 0, leading = 0, lines = 0, width = 0, slack = 0 } = text;
  const sizes = [text.size].flat();
  if (!words) {
    return nth(sizes, 0);
  }
  const measure = async (text: string, style: Style, width: number) => {
    let found = { width: 0, height: 0 };
    const node = {
      type: "div",
      props: {
        style: {
          fontFamily: familyOf(font),
          letterSpacing: `${spacing}em`,
          lineHeight: leading,
          ...style,
        },
        children: text,
      },
    };
    const all: Element = {
      type: "div",
      props: { style: { display: "flex", width }, children: node },
    };
    await satori(all, {
      width,
      fonts,
      embedFont: false,
      onNodeDetected: (box) => {
        if (box.textContent === text && box.height >= found.height) {
          found = box;
        }
      },
    });
    return found;
  };
  let widest = 0;
  for (const word of unbroken(words)) {
    widest = Math.max(
      widest,
      (await measure(word, { fontSize: 100, whiteSpace: "nowrap", flexShrink: 0 }, 9999)).width /
        100,
    );
  }
  for (const s of sizes) {
    if (widest * s > width - slack) {
      continue;
    }
    const { height } = await measure(words, { fontSize: s, display: "block", width }, width);
    if (Math.round(height / (s * leading)) <= lines) {
      return s;
    }
  }
  return nth(sizes, sizes.length - 1);
};

/** The outlines of each text in Satori's SVG, by its color and opacity. */
const read = (svg: string, { texts }: Template) => {
  const names = new Map(
    Object.entries(texts).map(([name, { color, opacity = 1 }]) => [`${color}/${opacity}`, name]),
  );
  const found = new Map(Object.keys(texts).map((name): [string, Segment[]] => [name, []]));
  for (const [, attributes = ""] of svg.matchAll(/<path ([^>]*?)\/?>/gu)) {
    const get = (name: string) => new RegExp(`(?:^| )${name}="([^"]*)"`, "u").exec(attributes)?.[1];
    const look = `${get("fill")}/${get("fill-opacity") ?? get("opacity") ?? 1}`;
    const list = found.get(names.get(look) ?? "");
    if (!list) {
      continue;
    }
    for (const [, kind = "", numbers = ""] of (get("d") ?? "").matchAll(/([MLQZ])([^MLQZ]*)/gu)) {
      if (kind !== "Z") {
        list.push([
          ["M", "L", "Q"].indexOf(kind),
          ...(numbers.match(/-?[\d.]+/gu) ?? []).map(Number),
        ]);
      }
    }
  }
  return found;
};

/** Satori adds lines to where a curve already ended, and leaves out some that its rounding makes this short. */
const tiny = (segments: Segment[], i: number) => {
  const [segment, before] = [segments[i], segments[i - 1]];
  return (
    segment?.[0] === 1 &&
    before !== undefined &&
    Math.hypot(
      nth(segment, 1) - nth(before, before.length - 2),
      nth(segment, 2) - nth(before, before.length - 1),
    ) < 0.16
  );
};

/** How far apart the outlines of a text can be, in px: Satori rounds to 0.1 px, and spaces add their `drift`. */
const allowed = ({ font, size }: Text, words: string) =>
  0.0502 +
  Math.max(
    ...familyOf(font)
      .split(",")
      .map((name) => drift.get(name) ?? 0),
  ) *
    nth([size].flat(), 0) *
    (words.split(" ").length - 1);

/** How far apart two outlines are at most, in px. Neither has to have the parts that are too small for Satori if that makes it more than `limit`. */
const apart = (ours: Segment[], theirs: Segment[], limit: number) => {
  let [most, i, j] = [0, 0, 0];
  while (i < ours.length || j < theirs.length) {
    const [mine, other] = [ours[i], theirs[j]];
    const far =
      mine && other && mine[0] === other[0]
        ? Math.max(...mine.map((value, k) => Math.abs(value - nth(other, k))))
        : Infinity;
    if (far > limit && tiny(theirs, j)) {
      j++;
    } else if (far > limit && tiny(ours, i)) {
      i++;
    } else {
      if (far === Infinity) {
        return far;
      }
      most = Math.max(most, far);
      i++;
      j++;
    }
  }
  return most;
};

// Compare followers to identical marks at fixed coordinates, independently of Satori's box model.
const checkFollowers = () => {
  const mark = { font: "text", size: 32, leading: 1, color: "#000000" };
  const before = { next: "start", gap: 70 };
  const photo = { next: "photo", gap: 13 };
  const middle = { next: "middle", gap: 13 };
  const texts: Record<string, Text> = {
    start: { ...mark, top: 28 },
    middle: { ...mark, left: before, top: before, bottom: 160, vertical: "center" },
    photoMark: { ...mark, left: photo, top: photo },
    belowMark: { ...mark, left: middle, top: middle },
    aboveMark: { ...mark, left: middle, bottom: middle },
    // Open Sans at 32 px: H advances 1510/64 px, and the first line ends at y=60.
    photoControl: { ...mark, left: 1510 / 64, top: 60 },
    belowControl: { ...mark, left: 1510 / 64, top: 110 },
    aboveControl: { ...mark, left: 1510 / 64, bottom: 110 },
    // WWW on the first line reaches further than i… on the second. Ignore the wrapping space.
    wrapped: { ...mark, top: 0, lines: 2, width: 100 },
    wrappedMark: { ...mark, top: 0, left: { next: "wrapped" } },
    wrappedControl: { ...mark, top: 0, left: (3 * 1891) / 64 },
  };
  const card: Record<string, string> = Object.fromEntries(
    Object.keys(texts).map((key) => [key, "H"]),
  );
  card.middle = "   ";
  card.wrapped = "WWW i WWWWWWWWW";
  const aligned = ["left", "center", "right"] as const;
  for (const [i, align] of aligned.entries()) {
    texts[align] = { ...mark, top: 0, lines: 1, width: 100, align };
    texts[`${align}Mark`] = { ...mark, top: 0, left: { next: align, gap: 13 } };
    // WW… advances (1891 + 1891 + 1593)/64 px. Placement rounds its alignment shift to whole pixels.
    texts[`${align}Control`] = { ...mark, top: 0, left: 5375 / 64 + i * 8 + 13 };
    card[align] = "W".repeat(18);
    card[`${align}Mark`] = "H";
    card[`${align}Control`] = "H";
  }
  const name = `followers-${process.pid}`;
  const path = new URL(`../out/${name}.bin`, import.meta.url);
  writeFileSync(
    path,
    bake({
      width: 384,
      height: 192,
      art: new Uint8Array(384 * 192 * 4).fill(255),
      fonts: { text: faces.text },
      texts,
      pictures: { photo: { width: 20, height: 20, top: before, left: before } },
    }),
  );
  try {
    const got = outliner(name)(card);
    for (const key of ["photo", "below", "above", "wrapped", ...aligned]) {
      const control = got.get(`${key}Control`);
      ok(control?.length);
      deepStrictEqual(got.get(`${key}Mark`)?.[0], control[0], key);
    }
  } finally {
    unlinkSync(path);
  }
};
checkFollowers();

let [worst, failed, contours, total] = [0, 0, 0, 0];
for (const { name, template, cards, satori: tree } of templates) {
  const outlines = outliner(name);
  // Satori keeps every array of fonts it gets in memory.
  const fonts = fontsOf(template);
  const sized = Object.keys(template.texts).find((text) =>
    Array.isArray(template.texts[text]?.size),
  );
  for (const card of cards) {
    const size =
      sized === undefined
        ? undefined
        : await sizeOf(template, fonts, sized, card[sized]?.toString() ?? "");
    const svg = await satori(tree(card, size), {
      width: template.width,
      height: template.height,
      fonts,
    });
    const [want, got] = [read(svg, template), outlines(card)];
    const wrong: string[] = [];
    for (const [text, theirs] of want) {
      const ours = got.get(text) ?? [];
      contours += ours.filter(([kind]) => kind === 0).length;
      const limit = allowed(textOf(template, text), card[text]?.toString() ?? "");
      const off = apart(ours, theirs, limit);
      if (off < Infinity) {
        worst = Math.max(worst, off);
      }
      if (off > limit) {
        wrong.push(
          `${text} is off by ${off.toFixed(3)} px; it starts ${ours[0]?.map((v) => +v.toFixed(2)).join()}, want ${theirs[0]?.join()}`,
        );
      }
    }
    total++;
    if (wrong.length > 0) {
      failed++;
      console.log(`${name} ${JSON.stringify(card)}\n  ${wrong.join("\n  ")}`);
    }
  }
}
console.log(
  `${total - failed} of ${total} cards are the same as Satori's, ${contours} contours. The furthest point is ${worst.toFixed(3)} px off, and Satori rounds to 0.1 px.`,
);
process.exit(failed > 0 ? 1 : 0);
