// The outlines of a card's texts as og.blood places them, from the module in out/check.wasm.
import { readFileSync } from "node:fs";

const { exports: wasm } = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL("../out/check.wasm", import.meta.url))), {});
wasm.__wasm_call_ctors?.();
const put = (bytes) => {
  const at = wasm.blood_alloc(Math.max(bytes.byteLength, 1), 16) >>> 0;
  new Uint8Array(wasm.memory.buffer).set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), at);
  return at;
};
const room = 1 << 20;
const out = wasm.blood_alloc(room * 4, 16) >>> 0;

/** A function for the template in out/`name`.bin. By the name of each text, and of each picture, which has none: a list of `[0, x, y]` for a move, `[1, x, y]` for a line and `[2, cx, cy, x, y]` for a curve. */
export const outliner = (name) => {
  const file = readFileSync(new URL(`../out/${name}.bin`, import.meta.url));
  const items = JSON.parse(file.toString("utf8", file.readUInt32LE(32), file.readUInt32LE(32) + file.readUInt32LE(36)));
  const template = put(file);
  return (card) => {
    const parts = ["", ...items.map(({ name }) => card[name] ?? "")].map((field) => (typeof field === "string" ? new TextEncoder().encode(field) : field));
    let end = 0;
    const ends = new Uint32Array(parts.map((text) => (end += text.length)));
    const n = wasm.check_layout(template, file.length, put(Buffer.concat(parts)), end, put(ends), ends.length, out, room);
    const values = new Float32Array(wasm.memory.buffer, out, n);
    const found = [];
    for (let at = 0; at < n; at += values[at] + 1) found.push(segments(values.slice(at + 1, at + 1 + values[at])));
    return Object.fromEntries(items.map(({ name }, i) => [name, found[i]]));
  };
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
