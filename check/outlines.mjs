// The outlines of a card's texts as og.blood places them, from the module in out/check.wasm.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fields } from "./cards.mjs";

const require = createRequire(import.meta.url);
const { exports: wasm } = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL("../out/check.wasm", import.meta.url))), {});
wasm.__wasm_call_ctors?.();
const put = (bytes) => {
  const at = wasm.blood_alloc(Math.max(bytes.byteLength, 1), 16) >>> 0;
  new Uint8Array(wasm.memory.buffer).set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), at);
  return at;
};
const fonts = ["Regular", "SemiBold"].map((name) => readFileSync(require.resolve(`@jfalava/ui-brand/ttf/IBMPlexSans-${name}.ttf`)));
const [regular, semibold] = fonts.map(put);
const room = 1 << 20;
const out = wasm.blood_alloc(room * 4, 16) >>> 0;

/** For place, title, description, name and byline: a list of `[0, x, y]` for a move, `[1, x, y]` for a line and `[2, cx, cy, x, y]` for a curve. */
export const outlines = (site, card) => {
  const texts = fields(site, card).map((text) => new TextEncoder().encode(text));
  let end = 0;
  const ends = new Uint32Array(texts.map((text) => (end += text.length)));
  const bytes = put(Buffer.concat(texts));
  const n = wasm.check_layout(regular, fonts[0].length, semibold, fonts[1].length, bytes, end, put(ends), ends.length, out, room);
  const values = new Float32Array(wasm.memory.buffer, out, n);
  const found = [];
  for (let at = 0; at < n; at += values[at] + 1) found.push(segments(values.slice(at + 1, at + 1 + values[at])));
  return found;
};
const segments = (values) => {
  const list = [];
  for (let i = 0; i < values.length; ) {
    const size = values[i] === 2 ? 5 : 3;
    list.push([...values.slice(i, i + size)]);
    i += size;
  }
  return list;
};
