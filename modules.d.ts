// Types of what comes without them.

// What Wrangler makes of files that aren't code. They are only there once `bun run build` has run, which checking types doesn't wait for.
declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}
declare module "*.bin" {
  const bytes: ArrayBuffer;
  export default bytes;
}

// The parts that the checks use.
declare module "linebreak" {
  export default class LineBreaker {
    constructor(text: string);
    nextBreak(): { position: number } | null;
  }
}
declare module "unicode-trie" {
  export default class UnicodeTrie {
    constructor(data: Uint8Array);
    get(code: number): number;
  }
}
declare module "harfbuzzjs" {
  interface Blob {
    readonly ptr: number;
  }
  interface Face {
    readonly upem: number;
    collectUnicodes(): Uint32Array;
  }
  interface Font {
    setScale(x: number, y: number): void;
    glyphToPath(glyph: number): string;
  }
  interface Glyph {
    readonly g: number;
    readonly cl: number;
    readonly ax: number;
    readonly dx: number;
    readonly dy: number;
  }
  interface TextBuffer {
    addText(text: string): void;
    guessSegmentProperties(): void;
    json(font: Font): Glyph[];
    destroy(): void;
  }
  const harfbuzz: Promise<{
    createBlob(bytes: Uint8Array): Blob;
    createFace(blob: Blob, index: number): Face;
    createFont(face: Face): Font;
    createBuffer(): TextBuffer;
    shape(font: Font, buffer: TextBuffer, features?: string): void;
  }>;
  export default harfbuzz;
}
