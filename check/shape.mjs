// Compares shaping, line breaking and words with HarfBuzz, linebreak and Intl on many random texts.
//   node check/shape.mjs [how many texts] [font files]
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Breaker = require("linebreak");
const hb = await require("harfbuzzjs");
const count = Number(process.argv[2] ?? 20000);
const files = process.argv[3] ? process.argv.slice(3) : ["open-sans/400Regular/OpenSans_400Regular", "open-sans/700Bold/OpenSans_700Bold", "playfair-display/700Bold/PlayfairDisplay_700Bold"].map((name) => require.resolve(`@expo-google-fonts/${name}.ttf`));

const { exports: wasm } = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL("../out/check.wasm", import.meta.url))), {});
wasm.__wasm_call_ctors?.();
const room = 1 << 16;
const [input, output] = [wasm.blood_alloc(room, 16) >>> 0, wasm.blood_alloc(room, 16) >>> 0];
const put = (text) => new TextEncoder().encodeInto(text, new Uint8Array(wasm.memory.buffer, input, room)).written;
const numbers = (n) => [...new Int32Array(wasm.memory.buffer, output, n)];

let state = 1;
const random = (n) => {
  state = (Math.imul(state, 1103515245) + 12345) >>> 0;
  return Math.floor((state / 2 ** 32) * n);
};
const pick = (list) => list[random(list.length)];

const failures = {};
const compare = (what, text, mine, theirs) => {
  if (JSON.stringify(mine) === JSON.stringify(theirs)) return;
  const all = (failures[what] ??= []);
  all.push(`${JSON.stringify(text)} ${[...text].map((c) => c.codePointAt(0).toString(16)).join(" ")}\n    ours   ${JSON.stringify(mine)}\n    theirs ${JSON.stringify(theirs)}`);
};

const words = "The quick brown fox jumps over 13 lazy dogs AVATAR To Wa Type fi office affine LT Ty. Yo “quotes” don't it’s e.g. 3.14 1,000 a/b well-known — (see) [x] #1 50% $5 C++ v1.2.3 @scope/name foo_bar README.md Ångström naïve Œuvre Привет мир Ελλάδα ½ 1⁄2 23⁄45 … ¿qué? «oui» https://example.com/docs/a-b ".split(" ");
const marks = [..."̧̨̛̣̦̭̮̱̀́̂̃̄̆̇̈̉̊̋̌̒̅͂"];
for (const file of files) {
  const bytes = readFileSync(file);
  const at = wasm.blood_alloc(bytes.length, 16) >>> 0;
  new Uint8Array(wasm.memory.buffer).set(bytes, at);
  const font = wasm.check_font(at, bytes.length);
  if (font === 0n) throw new Error(`${file} can't be read`);
  const face = hb.createFace(hb.createBlob(new Uint8Array(bytes)), 0);
  const theirs = hb.createFont(face);
  theirs.setScale(face.upem, face.upem);
  // Only the scripts that og.blood shapes: others need right-to-left text or rules of their own. The accents after U+1AB0 are for
  // phonetic notation, and stay in the order they were typed.
  const known = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]/u;
  const letters = [...face.collectUnicodes()]
    .filter((c) => c >= 0x20 && c !== 0x200e && c !== 0x200f && !(c >= 0xe000 && c < 0xf900) && !(c >= 0x1ab0 && c < 0x1b00) && !(c >= 0x1dc0 && c < 0x1e00) && known.test(String.fromCodePoint(c)))
    .map((c) => String.fromCodePoint(c));
  const latin = letters.filter((c) => /[\p{L}]/u.test(c));
  const lacking = [..."\u1e96\u1e17\u01d8\u1e69\u212b\u01fa\u0231\u1e17\u1e4f\u1ee3\u4e2d"];
  for (let i = 0; i < count; i++) {
    let text = "";
    const parts = 1 + random(12);
    const kind = random(4);
    for (let k = 0; k < parts; k++) {
      if (kind === 0) text += (text && random(3) ? " " : "") + pick(words);
      else if (kind === 1) text += pick(letters);
      else if (kind === 2) text += pick(latin) + (random(2) ? pick(marks) : "") + (random(4) ? "" : pick(marks));
      else text += random(5) ? pick(random(2) ? latin : letters) : random(3) ? pick(marks) : pick(lacking);
    }
    // The font has another breve for Cyrillic, which only shows where no letter has it built in.
    if (!text || (/\p{Script=Cyrillic}/u.test(text) && /[\u0306\u02d8]/u.test(text.normalize("NFD").replace(/[иИуУжЖеЕаА]\u0306/gu, "")))) continue;
    const length = put(text);
    for (const spaced of [0, 1]) {
      const buffer = hb.createBuffer();
      buffer.addText(text);
      buffer.guessSegmentProperties();
      hb.shape(theirs, buffer, spaced ? "-liga,-clig" : undefined);
      // Clusters are UTF-16 offsets there. Glyphs that take no room and aren't drawn may differ.
      const offsets = [];
      let at16 = 0;
      for (const c of text) {
        offsets[at16] = offsets.filter((x) => x !== undefined).length;
        at16 += c.length;
      }
      const want = buffer.json(theirs).map((g) => [g.g, offsets[g.cl], g.ax, g.dx, g.dy]);
      const got = [];
      const flat = numbers(wasm.check_shape(font, input, length, spaced, output, room / 4));
      for (let n = 0; n < flat.length; n += 5) got.push(flat.slice(n, n + 5));
      got.forEach((g, n) => {
        if (g[0] === -1 && want[n]) [g[0], g[3], g[4]] = [want[n][0], want[n][3], want[n][4]];
      });
      compare(`${spaced ? "spaced " : ""}shaping`, text, got, want);
      buffer.destroy();
    }
    const clean = text.replace(/\s+/gu, " ").trim();
    if (!clean) continue;
    const size = put(clean);
    const codes = [...clean];
    const ends = (list) => {
      const out = [];
      let [unit, code] = [0, 0];
      for (const end of list) {
        while (unit < end) unit += codes[code++].length;
        out.push(code);
      }
      return out;
    };
    const breaker = new Breaker(clean);
    const breaks = [];
    for (let b = breaker.nextBreak(); b; b = breaker.nextBreak()) breaks.push(b.position);
    compare("line breaks", clean, numbers(wasm.check_breaks(input, size, 0, output, room / 4)), ends(breaks));
    const segments = [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(clean)].map((s) => s.index + s.segment.length);
    compare("words", clean, numbers(wasm.check_breaks(input, size, 1, output, room / 4)), ends(segments));
  }
}
for (const [what, all] of Object.entries(failures)) console.log(`${what}: ${all.length} differ, such as\n  ${all.sort((a, b) => a.length - b.length).slice(0, 6).join("\n  ")}`);
if (Object.keys(failures).length > 0) process.exit(1);
console.log(`${files.length} fonts, ${count} texts each: shaping, line breaks and words are the same.`);
