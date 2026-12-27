/** Enough for most cards. One that takes more is drawn again with more room. */
const ROOM = 512 * 1024;

export const bytesOf = (source) => (ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source));

/** The names of a template's texts and pictures, in the order the module takes them, and the size of each picture. */
const itemsOf = (file) => {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const start = view.getUint32(32, true);
  return JSON.parse(new TextDecoder().decode(file.subarray(start, start + view.getUint32(36, true))));
};

/** An instance with a template loaded. Returns what draws a card from its seed and fields. */
const start = (module, file) => {
  const { exports: wasm } = new WebAssembly.Instance(module, {});
  wasm.__wasm_call_ctors?.();
  const alloc = (size) => {
    const at = wasm.blood_alloc(Math.max(size, 1), 16) >>> 0;
    if (at === 0) throw new Error("og: out of memory");
    return at;
  };
  const free = (at, size) => wasm.blood_free(at, Math.max(size, 1));
  const place = alloc(file.length);
  new Uint8Array(wasm.memory.buffer).set(file, place);
  const handle = wasm.og_open(place, file.length);
  if (!handle) throw new Error("og: this isn't a template of this version, or one of its fonts can't be read");
  free(place, file.length);
  let room = ROOM;
  let out = alloc(room);
  const encoder = new TextEncoder();
  return (fields) => {
    const parts = fields.map((field) => (typeof field === "string" ? encoder.encode(field) : field));
    const size = parts.reduce((sum, { length }) => sum + length, 0);
    const text = alloc(size);
    const ends = alloc(parts.length * 4);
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
    free(ends, parts.length * 4);
    free(text, size);
    return new Uint8Array(wasm.memory.buffer, out, length).slice();
  };
};

/**
 * Draws a card as a JPEG file, from its texts by their names in the template. A text that is empty or missing isn't drawn. The seed is what
 * the mesh depends on, such as the page's address: the same one always gives the same mesh.
 *
 * @typedef {(texts: Record<string, string>, seed?: string) => Uint8Array<ArrayBuffer>} Draw
 */

/**
 * Loads a template and draws one card, as the first ones are slower.
 *
 * @param {WebAssembly.Module} module
 * @param {BufferSource} template
 * @param {import("./picture.mjs").Read} [read] What reads pictures, if the template can have them.
 * @returns {import("./picture.mjs").DrawPictures}
 */
export const load = (module, template, read) => {
  const file = bytesOf(template);
  let instance = start(module, file);
  const items = itemsOf(file);
  if (!read && items.some(({ picture }) => picture)) throw new Error("og: this template has pictures, which takes loadTemplate from @jfalava/og/pictures");
  const drawCard = (card, seed = "") => {
    for (const name in card) if (!items.some((item) => item.name === name)) throw new Error(`og: the template has no text or picture named ${name}`);
    const fields = items.map(({ name, picture }) => {
      const field = card[name] ?? "";
      if (field === "") return field;
      if ((typeof field === "string") === Boolean(picture)) throw new Error(`og: ${name} has to be ${picture ? "the bytes of a picture" : "a text"}`);
      return picture ? read(name, bytesOf(field), picture) : field;
    });
    const draw = instance ?? start(module, file);
    // What traps leaves its instance in an unknown state, so only one that gets to the end is used again.
    instance = undefined;
    const drawn = draw([seed, ...fields]);
    instance = draw;
    return drawn;
  };
  drawCard(Object.fromEntries(items.filter(({ picture }) => !picture).map(({ name }) => [name, "All of a card's code is ready once it has run."])));
  return drawCard;
};
