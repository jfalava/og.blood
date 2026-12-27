// Writes og/unicode_data.blood: the Unicode properties that breaking lines, finding words and joining accents need.
//   node bake/unicode.ts WordBreakProperty.txt DerivedCombiningClass.txt
// Both files are from https://www.unicode.org/Public/17.0.0/ucd/ (auxiliary/ and extracted/). Line breaking classes and
// rules come from npm's `linebreak`, which Satori uses, so that lines break where they do in today's cards.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import Trie from "unicode-trie";
import { nth } from "../wasm/draw.mts";

const require = createRequire(import.meta.url);
const breaker = readFileSync(require.resolve("linebreak"), "utf8");
const trie = new Trie(
  Buffer.from(nth(/toByteArray\("([^"]+)"\)/.exec(breaker) ?? [], 1), "base64"),
);
// SAFETY: every source map has these.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as above
const map = JSON.parse(readFileSync(require.resolve("linebreak") + ".map", "utf8")) as {
  sources: string[];
  sourcesContent: string[];
};
const pairs = nth(
  map.sourcesContent,
  map.sources.findIndex((name) => name.endsWith("pairs.js")),
);

const END = 0x11_00_00;
/** The first character of a text. */
const codeOf = (text: string) => {
  const code = text.codePointAt(0);
  if (code === undefined) {
    throw new Error("a letter without parts");
  }
  return code;
};
/** Lines of a UCD file as `[first, last, value]`. */
const ucd = (file: string): [first: number, last: number, value: string][] =>
  [...readFileSync(file, "utf8").matchAll(/^([0-9A-F]+)(?:\.\.([0-9A-F]+))?\s*;\s*(\w+)/gmu)].map(
    ([, a = "", b = a, value = ""]) => [Number.parseInt(a, 16), Number.parseInt(b, 16), value],
  );

// As in linebreak's mapClass. 33 is a space; what ends a line has become a space by the time lines are broken.
const lineClass = (code: number) => {
  const at = trie.get(code);
  if ([33, 39, 40, 42].includes(at)) {
    return 12;
  }
  return at === 35 ? 5 : at > 33 ? 33 : at;
};
const WORDS: Record<string, number> = {
  Extend: 1,
  Format: 1,
  ZWJ: 2,
  Katakana: 3,
  Hebrew_Letter: 4,
  ALetter: 4,
  Single_Quote: 5,
  Double_Quote: 6,
  MidNumLet: 7,
  MidLetter: 8,
  MidNum: 9,
  Numeric: 10,
  ExtendNumLet: 11,
  Regional_Indicator: 12,
  WSegSpace: 13,
};
const wordClass = new Uint8Array(END);
for (const [first, last, name] of ucd(nth(process.argv, 2))) {
  wordClass.fill(WORDS[name] ?? 0, first, last + 1);
}

const classes: number[] = [];
for (let code = 0; code < END; code++) {
  const surrogate = code >= 0xd8_00 && code < 0xe0_00;
  const value =
    (nth(wordClass, code) << 7) |
    (!surrogate && /\p{Extended_Pictographic}/u.test(String.fromCodePoint(code)) ? 64 : 0) |
    lineClass(code);
  if (value !== (classes.at(-1) ?? -1) % 2048) {
    classes.push(code * 2048 + value);
  }
}

const rows = [...pairs.matchAll(/^ {2}\[(.*?)\]/gmu)].map(([, row = ""]) =>
  row
    .split(",")
    .map((name) => ["DI_BRK", "IN_BRK", "CI_BRK", "CP_BRK", "PR_BRK"].indexOf(name.trim()))
    .join(""),
);
if (rows.length !== 33 || rows.some((row) => !/^[0-4]{33}$/u.test(row))) {
  throw new Error("linebreak's table has changed");
}

// What a letter with an accent is made of, for alphabets that og/shape.blood knows, kana, signs such as ≠, and ideographs that are in Unicode
// twice.
const COMPOSED = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const compose: number[][] = [];
for (let code = 0xa0; code < 0xfb_00; code++) {
  if (
    (code >= 0x5_30 && code < 0x1e_00) ||
    (code >= 0x23_00 && !COMPOSED.test(String.fromCodePoint(code)))
  ) {
    continue;
  }
  const whole = String.fromCodePoint(code);
  // Some letters only stand for another one, such as the Ångström sign, and never come out of putting parts together.
  const same = whole.normalize("NFC");
  if (same !== whole) {
    // The table has 16 bits for each.
    if (same.length === 1) {
      compose.push([code, codeOf(same), 0]);
    }
    continue;
  }
  const parts = Array.from(whole.normalize("NFD"));
  if (parts.length === 1) {
    continue;
  }
  const last = parts.pop() ?? "";
  compose.push([code, codeOf(parts.join("").normalize("NFC")), codeOf(last)]);
}

const marks = Array.from({ length: 0x70 }, () => 0);
for (const [first, last, value] of ucd(nth(process.argv, 3))) {
  for (let code = Math.max(first, 0x3_00); code <= Math.min(last, 0x3_6f); code++) {
    marks[code - 0x3_00] = Number(value);
  }
}

const wrap = (values: number[], width = 16) =>
  values.reduce((out, value, at) => out + (at % width === 0 ? "\n    " : " ") + value + ",", "") +
  "\n";
writeFileSync(
  new URL("../og/unicode_data.blood", import.meta.url),
  `// Written by bake/unicode.ts from Unicode 17.0 and npm's linebreak 1.1.0. Don't edit.
namespace og

/// Where a run of characters with the same properties starts, times 2048, plus those properties: the class for words times 128,
/// 64 for pictographs, and the class for lines.
priv const CLASSES: [u32; ${classes.length}] = [${wrap(classes, 12)}]

/// Whether a line can break between two classes, by row and column: 0 yes, 1 after spaces, 2 and 3 for combining marks, 4 no.
priv const PAIRS: [u8; ${33 * 33}] = b"${rows.join("")}"

/// Letters that have parts, in order, each followed by its first part and its accent. 0 is no accent.
priv const COMPOSED: [u16; ${compose.length * 3}] = [${wrap(compose.flat(), 18)}]

/// Combining classes from U+0300 to U+036F.
priv const MARKS: [u8; 112] = [${wrap(marks)}]
`,
);
// oxlint-disable-next-line no-console -- the result goes to whoever runs this
console.log(classes.length, "runs of classes,", compose.length, "composed letters");
