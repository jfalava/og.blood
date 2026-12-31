import { instantiate } from "./draw.mts";
import type { Module } from "./draw.mts";

interface Pictures extends Module {
  readonly og_read: (
    file: number,
    length: number,
    width: number,
    height: number,
    whole: number,
    blur: number,
    rows: number,
    out: number,
    size: number,
  ) => number;
}

/** What can be wrong with a file, by what picture/picture.blood returns less 1. */
const FLAWS = [
  "isn't a PNG, JPEG, WebP, GIF, BMP, QOI or PPM file that can be read",
  "is damaged",
  "has too many pixels: a JPEG file can have up to 67 million, or fewer if it is progressive or shown large, and other files 9 million",
];

/** WebAssembly never gives memory back, so an instance that a card with a large picture left with more than this isn't used again. */
const KEEP = 16 * 1024 * 1024;

/** Drawn in picture-local pixels. Colors are #rrggbb and opacities are from 0 to 1. */
export type Decoration =
  | {
      readonly kind: "rect";
      /** Centered unless left or top is given. */
      readonly width: number;
      readonly height: number;
      readonly left?: number;
      readonly top?: number;
      readonly radius?: number;
      readonly color: string;
      readonly opacity?: number;
      /** Soft black shadow of the bounding box. */
      readonly shadow?: {
        readonly x?: number;
        readonly y?: number;
        readonly blur: number;
        readonly opacity: number;
      };
    }
  | {
      readonly kind: "bands";
      readonly colors: readonly string[];
      readonly dots?: {
        readonly period: number;
        readonly radius: number;
        readonly opacity: number;
      };
    }
  | {
      readonly kind: "discs";
      /** Greatest coverage wins, with the earlier disc winning a tie. */
      readonly discs: readonly {
        readonly x: number;
        readonly y: number;
        readonly radius: number;
        readonly color: string;
      }[];
    };

/** Like `Draw`, with picture files or drawings too, by their names in the template. */
export type DrawPictures = (
  card: Record<string, string | BufferSource | Decoration | undefined>,
  seed?: string,
  fonts?: Record<string, BufferSource | undefined>,
) => Uint8Array<ArrayBuffer>;

/**
 * The room for a picture on a card, and how it is shown there. `whole` is 1 for a picture that is shown whole, and 0 for one that fills the
 * room. `blur` is in px, and `rows` how many cells high a pixelated picture is.
 */
export interface Size {
  readonly width: number;
  readonly height: number;
  readonly whole: number;
  readonly blur?: number;
  readonly rows?: number;
}

export type Read = (name: string, file: Uint8Array, size: Size) => Uint8Array;

export interface Reader {
  /** Turns the file of a picture into RGBA pixels of the size that a card has for it. */
  readonly read: Read;
  /** Lets go of what the pictures of a card took, once all are read. */
  readonly done: () => void;
}

/**
 * All templates can share one, as each instance has memory of its own. All pictures of a card go through the same instance too: what isn't
 * used any more is often only collected after the card, so an instance for each large picture would add up.
 */
export const reader = (module: WebAssembly.Module): Reader => {
  let instance: Pictures | undefined;
  const read: Read = (name, file, { width, height, whole, blur = 0, rows = 0 }) => {
    if (file.length === 0) {
      return file;
    }
    const wasm = instance ?? instantiate<Pictures>(module);
    // As in draw.mts, not used again after a trap.
    instance = undefined;
    const alloc = (size: number) => {
      const at = wasm.blood_alloc(size, 16) >>> 0;
      if (at === 0) {
        throw new Error("og: out of memory");
      }
      return at;
    };
    const size = width * height * 4;
    const [from, out] = [alloc(file.length), alloc(size)];
    new Uint8Array(wasm.memory.buffer).set(file, from);
    const flaw = wasm.og_read(from, file.length, width, height, whole, blur, rows, out, size);
    const pixels = new Uint8Array(wasm.memory.buffer, out, size).slice();
    wasm.blood_free(out, size);
    wasm.blood_free(from, file.length);
    instance = wasm;
    if (flaw) {
      throw new Error(`og: ${name} ${FLAWS[flaw - 1]}`);
    }
    return pixels;
  };
  const done = () => {
    if (instance && instance.memory.buffer.byteLength > KEEP) {
      instance = undefined;
    }
  };
  return { read, done };
};
