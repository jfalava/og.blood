// Compares the outlines of all glyphs with HarfBuzz, and shaping, line breaking and words with HarfBuzz, linebreak and Intl on many random texts.
//   node check/shape.ts [how many texts] [font files]
// oxlint-disable no-console -- the results go to whoever runs this
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename } from "node:path";
import harfbuzz from "harfbuzzjs";
import Breaker from "linebreak";
import { nth } from "../wasm/draw.mts";
import { glyphOutline, put, wasm } from "./outlines.ts";
import type { Segment } from "./outlines.ts";

const require = createRequire(import.meta.url);
const hb = await harfbuzz;
const count = Number(process.argv[2] ?? 20_000);
const files = process.argv[3]
  ? process.argv.slice(3)
  : [
      "open-sans/400Regular/OpenSans_400Regular",
      "open-sans/700Bold/OpenSans_700Bold",
      "playfair-display/700Bold/PlayfairDisplay_700Bold",
      "dotgothic16/400Regular/DotGothic16_400Regular",
      "zcool-xiaowei/400Regular/ZCOOLXiaoWei_400Regular",
      // These make some characters of others that they scale, stretch, turn and mirror, also as parts of parts.
      "kulim-park/400Regular/KulimPark_400Regular",
      "kulim-park/400Regular_Italic/KulimPark_400Regular_Italic",
      "goldman/700Bold/Goldman_700Bold",
      // Many of its glyphs start elsewhere than their outline says, some of them where one of their parts does.
      "della-respira/400Regular/DellaRespira_400Regular",
    ].map((name) => require.resolve(`@expo-google-fonts/${name}.ttf`));

const room = 1 << 16;
const [input, output] = [wasm.blood_alloc(room, 16) >>> 0, wasm.blood_alloc(room, 16) >>> 0];
/** Puts a text at `input`. Returns its size. */
const write = (text: string) =>
  new TextEncoder().encodeInto(text, new Uint8Array(wasm.memory.buffer, input, room)).written;
const numbers = (n: number) => [...new Int32Array(wasm.memory.buffer, output, n)];

let state = 1;
const random = (n: number) => {
  state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
  return Math.floor((state / 2 ** 32) * n);
};
const pick = (list: string[]) => nth(list, random(list.length));

const failures = new Map<string, string[]>();
const compare = (what: string, text: string, mine: unknown, theirs: unknown) => {
  if (JSON.stringify(mine) === JSON.stringify(theirs)) {
    return;
  }
  const all = failures.get(what) ?? [];
  failures.set(what, all);
  all.push(
    `${JSON.stringify(text)} ${Array.from(text, (c) => c.codePointAt(0)?.toString(16)).join(" ")}\n    ours   ${JSON.stringify(mine)}\n    theirs ${JSON.stringify(theirs)}`,
  );
};

// Default Unicode word boundaries, without Intl's dictionary: Han and Hiragana break apart,
// Katakana stays together and a combining mark stays with its base. Ends count code points.
for (const [text, ends] of [
  ["abc日本語42", [3, 4, 5, 6, 8]],
  ["ひらカタカナABC", [1, 2, 6, 9]],
  ["中か\u3099A1_カナ", [1, 3, 8]],
] as const) {
  compare("words", text, numbers(wasm.check_breaks(input, write(text), 1, output, room / 4)), ends);
}

const glyphCount = (font: Buffer) => {
  let at = 12;
  while (font.toString("latin1", at, at + 4) !== "maxp") {
    at += 16;
  }
  return font.readUInt16BE(font.readUInt32BE(at + 8) + 4);
};
/** The contours of an outline, without lines that go nowhere. Each ends where it starts, so what comes first in it doesn't matter. */
const contoursOf = (outline: Segment[]) => {
  const contours: Segment[][] = [];
  let [x, y] = [0, 0];
  for (const segment of outline) {
    const [toX, toY] = [nth(segment, segment.length - 2), nth(segment, segment.length - 1)];
    if (segment[0] === 0) {
      contours.push([]);
    } else if (segment[0] === 2 || Math.hypot(toX - x, toY - y) > 0.01) {
      contours.at(-1)?.push(segment);
    }
    [x, y] = [toX, toY];
  }
  return contours;
};
const sameContour = (a: Segment[], b: Segment[] = []) =>
  a.length === b.length &&
  (a.length === 0 ||
    a.some((_, shift) =>
      a.every((segment, i) =>
        nth(b, (i + shift) % b.length).every(
          (value, k) => Math.abs(value - nth(segment, k)) < 0.01,
        ),
      ),
    ));
/** HarfBuzz's outline of a glyph, turned upside down as ours are. */
const pathOf = (path: string) =>
  [...path.matchAll(/([MLQZ])([^MLQZ]*)/gu)].flatMap(([, kind = "", points = ""]): Segment[] =>
    kind === "Z"
      ? []
      : [
          [
            "MLQ".indexOf(kind),
            ...points.split(/[ ,]/u).map((v, i) => Number(v) * (i % 2 ? -1 : 1)),
          ],
        ],
  );

const words =
  "The quick brown fox jumps over 13 lazy dogs AVATAR To Wa Type fi office affine LT Ty. Yo “quotes” don't it’s e.g. 3.14 1,000 a/b well-known — (see) [x] #1 50% $5 C++ v1.2.3 @scope/name foo_bar README.md Ångström naïve Œuvre Привет мир Ελλάδα ½ 1⁄2 23⁄45 … ¿qué? «oui» https://example.com/docs/a-b 潮が残していったもの、 「海辺の三つの冬」。 ゲームのキャラクター！？ ちょっと待って… 他说：“你好”，然后走了。 《画廊》（角色设定资料集） ＡＢＣ１２３　全角 がぎパ 第3回 ".split(
    " ",
  );
const marks = Array.from("̧̨̛̣̦̭̮̱̀́̂̃̄̆̇̈̉̊̋̌̒̅͂");
for (const file of files) {
  const bytes = readFileSync(file);
  const font = wasm.check_font(put(bytes), bytes.length);
  if (font === 0n) {
    throw new Error(`${file} can't be read`);
  }
  const face = hb.createFace(hb.createBlob(new Uint8Array(bytes)), 0);
  const theirs = hb.createFont(face);
  theirs.setScale(face.upem, face.upem);
  for (let glyph = 0; glyph < glyphCount(bytes); glyph++) {
    const [ours, want] = [glyphOutline(font, glyph), pathOf(theirs.glyphToPath(glyph))];
    const [mine, other] = [contoursOf(ours), contoursOf(want)];
    if (
      mine.length !== other.length ||
      !mine.every((contour, i) => sameContour(contour, other[i]))
    ) {
      compare("outlines", `${basename(file)} ${glyph}`, ours, want);
    }
  }
  // Only the scripts that og.blood shapes: others need right-to-left text or rules of their own. The accents after U+1AB0 are for
  // phonetic notation, and stay in the order they were typed. Ideographs after U+2F800 are others once more, and stay what they are,
  // as do the few before them that stand for one of the ideographs after U+20000.
  const known =
    /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Common}\p{Script=Inherited}]/u;
  const letters = [...face.collectUnicodes()].flatMap((c) =>
    c >= 0x20 &&
    c !== 0x20_0e &&
    c !== 0x20_0f &&
    !(c >= 0xe0_00 && c < 0xf9_00) &&
    !(c >= 0x1a_b0 && c < 0x1b_00) &&
    !(c >= 0x1d_c0 && c < 0x1e_00) &&
    !(c >= 0x2_f8_00 && c < 0x2_fa_20) &&
    !(c < 0x2_00_00 && String.fromCodePoint(c).normalize().length > 1) &&
    known.test(String.fromCodePoint(c))
      ? String.fromCodePoint(c)
      : [],
  );
  const latin = letters.filter((c) => /[\p{L}]/u.test(c));
  const lacking = Array.from(
    "\u1e96\u1e17\u01d8\u1e69\u212b\u01fa\u0231\u1e17\u1e4f\u1ee3\u4e2d\u304c\u30d1\uf900\u{20bb7}",
  );
  for (let i = 0; i < count; i++) {
    let text = "";
    const parts = 1 + random(12);
    const kind = random(4);
    for (let k = 0; k < parts; k++) {
      if (kind === 0) {
        text += (text && random(3) ? " " : "") + pick(words);
      } else if (kind === 1) {
        text += pick(letters);
      } else if (kind === 2) {
        text += pick(latin) + (random(2) ? pick(marks) : "") + (random(4) ? "" : pick(marks));
      } else {
        text += random(5)
          ? pick(random(2) ? latin : letters)
          : random(3)
            ? pick(marks)
            : pick(lacking);
      }
    }
    // The font has another breve for Cyrillic, which only shows where no letter has it built in.
    if (
      !text ||
      (/\p{Script=Cyrillic}/u.test(text) &&
        /[\u0306\u02d8]/u.test(text.normalize("NFD").replaceAll(/[иИуУжЖеЕаА]\u0306/gu, "")))
    ) {
      continue;
    }
    const length = write(text);
    for (const spaced of [0, 1]) {
      const buffer = hb.createBuffer();
      buffer.addText(text);
      buffer.guessSegmentProperties();
      hb.shape(theirs, buffer, spaced ? "-liga,-clig" : undefined);
      // Clusters are UTF-16 offsets there. Glyphs that take no room and aren't drawn may differ.
      const offsets = new Map<number, number>();
      let at16 = 0;
      for (const c of text) {
        offsets.set(at16, offsets.size);
        at16 += c.length;
      }
      const want = buffer.json(theirs).map((g) => [g.g, offsets.get(g.cl), g.ax, g.dx, g.dy]);
      const got: (number | undefined)[][] = [];
      const flat = numbers(wasm.check_shape(font, input, length, spaced, output, room / 4));
      for (let n = 0; n < flat.length; n += 5) {
        got.push(flat.slice(n, n + 5));
      }
      got.forEach((g, n) => {
        const same = want[n];
        if (g[0] === -1 && same) {
          [g[0], g[3], g[4]] = [same[0], same[3], same[4]];
        }
      });
      compare(`${spaced ? "spaced " : ""}shaping`, text, got, want);
      buffer.destroy();
    }
    const clean = text.replaceAll(/\s+/gu, " ").trim();
    if (!clean) {
      continue;
    }
    const size = write(clean);
    const codes = Array.from(clean);
    const ends = (list: number[]) => {
      const out: number[] = [];
      let [unit, code] = [0, 0];
      for (const end of list) {
        while (unit < end) {
          unit += nth(codes, code++).length;
        }
        out.push(code);
      }
      return out;
    };
    const breaker = new Breaker(clean);
    const breaks: number[] = [];
    for (let b = breaker.nextBreak(); b; b = breaker.nextBreak()) {
      breaks.push(b.position);
    }
    compare(
      "line breaks",
      clean,
      numbers(wasm.check_breaks(input, size, 0, output, room / 4)),
      ends(breaks),
    );
    // Intl knows the words of Japanese and Chinese from a dictionary.
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(clean)) {
      continue;
    }
    const segments = [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(clean)].map(
      (s) => s.index + s.segment.length,
    );
    compare(
      "words",
      clean,
      numbers(wasm.check_breaks(input, size, 1, output, room / 4)),
      ends(segments),
    );
  }
}
for (const [what, all] of failures) {
  console.log(
    `${what}: ${all.length} differ, such as\n  ${all
      .sort((a, b) => a.length - b.length)
      .slice(0, 6)
      .join("\n  ")}`,
  );
}
if (failures.size > 0) {
  process.exit(1);
}
console.log(
  `${files.length} fonts, ${count} texts each: outlines, shaping, line breaks and words are the same.`,
);
