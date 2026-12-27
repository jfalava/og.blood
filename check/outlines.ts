// The outlines of a card's texts as og.blood places them, from the module in out/check.wasm.
import { readFileSync } from "node:fs";
import { contentsOf, instantiate, nth } from "../wasm/draw.mts";
import type { Module } from "../wasm/draw.mts";
import type { Card } from "./templates.ts";

/** A part of an outline: `[0, x, y]` for a move, `[1, x, y]` for a line and `[2, cx, cy, x, y]` for a curve. */
export type Segment = number[];

/** What check/exports.blood has. The handle of a font is 0 for one that can't be read. */
interface Check extends Module {
  readonly check_font: (file: number, size: number) => bigint;
  readonly check_shape: (
    font: bigint,
    text: number,
    size: number,
    spaced: number,
    out: number,
    room: number,
  ) => number;
  readonly check_breaks: (
    text: number,
    size: number,
    words: number,
    out: number,
    room: number,
  ) => number;
  readonly check_outline: (font: bigint, glyph: number, out: number, room: number) => number;
  readonly check_layout: (
    template: number,
    size: number,
    fields: number,
    length: number,
    ends: number,
    count: number,
    out: number,
    room: number,
  ) => number;
}

export const wasm = instantiate<Check>(
  new WebAssembly.Module(readFileSync(new URL("../out/check.wasm", import.meta.url))),
);
/** Copies bytes into the module, where they stay. */
export const put = (bytes: ArrayBufferView) => {
  const at = wasm.blood_alloc(Math.max(bytes.byteLength, 1), 16) >>> 0;
  new Uint8Array(wasm.memory.buffer).set(
    new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    at,
  );
  return at;
};
const room = 1 << 20;
const out = wasm.blood_alloc(room * 4, 16) >>> 0;

const segments = (values: number[]) => {
  const list: Segment[] = [];
  for (let i = 0; i < values.length;) {
    const size = values[i] === 2 ? 5 : 3;
    list.push(values.slice(i, i + size));
    i += size;
  }
  return list;
};

/** The outline of a glyph in units of its font. Down is positive. */
export const glyphOutline = (font: bigint, glyph: number) => {
  const n = wasm.check_outline(font, glyph, out, room);
  return segments([...new Float32Array(wasm.memory.buffer, out, n)]);
};

/** A function for the template in out/`name`.bin. By the name of each text, and of each picture, which has none: its outline. */
export const outliner = (name: string) => {
  const file = readFileSync(new URL(`../out/${name}.bin`, import.meta.url));
  const { items } = contentsOf(file);
  const template = put(file);
  return (card: Card) => {
    const parts = ["", ...items.map(({ name }) => card[name] ?? "")].map((field) =>
      typeof field === "string" ? new TextEncoder().encode(field) : field,
    );
    let end = 0;
    const ends = new Uint32Array(parts.map((text) => (end += text.length)));
    const n = wasm.check_layout(
      template,
      file.length,
      put(Buffer.concat(parts)),
      end,
      put(ends),
      ends.length,
      out,
      room,
    );
    const values = [...new Float32Array(wasm.memory.buffer, out, n)];
    const found: Segment[][] = [];
    for (let at = 0; at < n;) {
      const next = at + 1 + nth(values, at);
      found.push(segments(values.slice(at + 1, next)));
      at = next;
    }
    return new Map(items.map(({ name }, i) => [name, nth(found, i)]));
  };
};
