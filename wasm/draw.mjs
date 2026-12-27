/**
 * What a card says. Everything but the seed may be empty.
 *
 * @typedef {object} Card
 * @property {string} seed What the mesh depends on, such as the page's address. The same one always gives the same mesh.
 * @property {string} place Where the page is, above the title.
 * @property {string} title
 * @property {string} description
 * @property {string} name In the panel.
 * @property {string} byline After the name.
 */

/** Enough for any card seen so far. A longer one is drawn again with more room. */
const ROOM = 512 * 1024;

const bytesOf = (source) => (ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source));

/** An instance with a theme loaded. Returns what draws a card from its texts. */
const start = (module, theme) => {
  const { exports: wasm } = new WebAssembly.Instance(module, {});
  wasm.__wasm_call_ctors?.();
  const alloc = (size) => {
    const at = wasm.blood_alloc(Math.max(size, 1), 16) >>> 0;
    if (at === 0) throw new Error("og: out of memory");
    return at;
  };
  const free = (at, size) => wasm.blood_free(at, Math.max(size, 1));
  const put = (bytes) => {
    const at = alloc(bytes.length);
    new Uint8Array(wasm.memory.buffer).set(bytes, at);
    return at;
  };
  const file = bytesOf(theme);
  const place = put(file);
  const handle = wasm.og_open(place, file.length);
  if (!handle) throw new Error("og: this isn't a theme of this version, or one of its fonts can't be read");
  free(place, file.length);
  let room = ROOM;
  let out = alloc(room);
  const ends = alloc(24);
  const encoder = new TextEncoder();
  return (fields) => {
    const parts = fields.map((field) => encoder.encode(field));
    const size = parts.reduce((sum, { length }) => sum + length, 0);
    const text = alloc(size);
    const lengths = new Uint32Array(wasm.memory.buffer, ends, parts.length);
    const memory = new Uint8Array(wasm.memory.buffer);
    parts.reduce((at, part, i) => {
      memory.set(part, text + at);
      return (lengths[i] = at + part.length);
    }, 0);
    let length = wasm.og_draw(handle, text, size, ends, parts.length, out, room) >>> 0;
    if (length > room) {
      free(out, room);
      room = length;
      out = alloc(room);
      length = wasm.og_draw(handle, text, size, ends, parts.length, out, room) >>> 0;
    }
    free(text, size);
    return new Uint8Array(wasm.memory.buffer, out, length).slice();
  };
};

/**
 * Loads a theme and draws one card, as the first ones are slower. Returns a function that draws a card as a JPEG file of 1200 by 630 pixels.
 *
 * @param {WebAssembly.Module} module
 * @param {BufferSource} theme
 * @returns {(card: Card) => Uint8Array<ArrayBuffer>}
 */
export const load = (module, theme) => {
  let instance;
  const drawCard = ({ seed, place, title, description, name, byline }) => {
    const draw = instance ?? start(module, theme);
    // What traps leaves its instance in an unknown state, so only one that gets to the end is used again.
    instance = undefined;
    const file = draw([seed, place, title, description, name, byline]);
    instance = draw;
    return file;
  };
  drawCard({ seed: "", place: "Share cards", title: "The first card", description: "Has every kind of text, so that all code is ready.", name: "og", byline: "by" });
  return drawCard;
};
