/** What can be wrong with a file, by what picture/picture.blood returns. */
const FLAWS = [, "isn't a PNG, JPEG, WebP, GIF, BMP, QOI or PPM file that can be read", "is damaged", "has too many pixels: more than 25 million in a JPEG file, or 9 million in another"];

/** WebAssembly never gives memory back, so an instance that a large picture left with more than this isn't used again. */
const KEEP = 16 * 1024 * 1024;

/**
 * Like `Draw`, with the files of the pictures too, by their names in the template. One that is empty or missing isn't drawn.
 *
 * @typedef {(card: Record<string, string | BufferSource | undefined>, seed?: string) => Uint8Array<ArrayBuffer>} DrawPictures
 */

/** @typedef {(name: string, file: Uint8Array, size: { width: number, height: number, whole: number }) => Uint8Array} Read */

const start = (module) => {
  const { exports: wasm } = new WebAssembly.Instance(module, {});
  wasm.__wasm_call_ctors?.();
  return wasm;
};

/**
 * What turns the file of a picture into RGBA pixels of the size that a card has for it.
 *
 * @param {WebAssembly.Module} module
 * @returns {Read}
 */
export const reader = (module) => {
  let instance;
  return (name, file, { width, height, whole }) => {
    if (file.length === 0) return file;
    const wasm = instance ?? start(module);
    // As in draw.mjs, not used again after a trap.
    instance = undefined;
    const alloc = (size) => {
      const at = wasm.blood_alloc(size, 16) >>> 0;
      if (at === 0) throw new Error("og: out of memory");
      return at;
    };
    const size = width * height * 4;
    const [from, out] = [alloc(file.length), alloc(size)];
    new Uint8Array(wasm.memory.buffer).set(file, from);
    const flaw = wasm.og_read(from, file.length, width, height, whole, out, size);
    const pixels = new Uint8Array(wasm.memory.buffer, out, size).slice();
    wasm.blood_free(out, size);
    wasm.blood_free(from, file.length);
    if (wasm.memory.buffer.byteLength <= KEEP) instance = wasm;
    if (flaw) throw new Error(`og: ${name} ${FLAWS[flaw]}`);
    return pixels;
  };
};
