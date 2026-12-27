/**
 * @typedef {object} ShareCardSite
 * @property {string | URL} url The site's address, such as `https://clanka.jfa.dev` or `https://jfa.dev/docs`.
 * @property {string} name The site's name in the art panel, such as `CLANKA`.
 * @property {string | false | undefined} [byline] Set after the name, lighter. `false` leaves the name alone. Default `"by JFA"`.
 * @property {string | undefined} [home] For a site that is one part of a larger one: the card at its root path is titled with `name`, and its
 *   panel shows `home` alone, such as `JFA.dev`. Without it, the root's card is drawn like any page's.
 */

/**
 * @typedef {object} ShareCard
 * @property {string} path The page's path on the site, such as `/souls/traits/`. It seeds the art.
 * @property {string} title
 * @property {string | undefined} [section] The page's parent section, printed after the host.
 * @property {string | undefined} [description]
 */

/** The module and the files it needs. @typedef {{ module: WebAssembly.Module, regular: BufferSource, semibold: BufferSource, art: BufferSource }} Files */

/** Enough for any card seen so far. A longer one is drawn again with more room. */
const ROOM = 512 * 1024;

const bytesOf = (source) => (ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source));

/** An instance with the fonts and the art loaded. Returns what draws a card from its texts. */
const start = ({ module, regular, semibold, art }) => {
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
  const files = [regular, semibold, art].map(bytesOf);
  const places = files.map(put);
  const handle = wasm.og_open(...files.flatMap((file, i) => [places[i], file.length]));
  if (!handle) throw new Error("og: a font or the art can't be read");
  files.forEach((file, i) => free(places[i], file.length));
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
 * Loads the module and draws one card, as the first ones are slower. Returns `createShareCards`.
 *
 * @param {Files} files
 */
export const load = (files) => {
  let instance;
  const drawFields = (fields) => {
    const draw = instance ?? start(files);
    // What traps leaves its instance in an unknown state, so only one that gets to the end is used again.
    instance = undefined;
    const file = draw(fields);
    instance = draw;
    return file;
  };
  drawFields(["", "Share cards", "The first card", "Has every kind of text, so that all code is ready.", "og", "by"]);

  /**
   * Returns a function that draws a page's card as a JPEG file of 1200 by 630 pixels.
   *
   * @param {ShareCardSite} site
   * @returns {(card: ShareCard) => Uint8Array<ArrayBuffer>}
   */
  return (site) => {
    const { host, pathname } = new URL(site.url);
    // A site mounted under a path, such as https://jfa.dev/docs, keeps it in the crumb.
    const root = pathname.replace(/\/+$/u, "");
    return ({ path, title, section, description = "" }) => {
      // The site's own card, under `home`: the root, such as /docs/ for https://jfa.dev/docs.
      const home = path.replace(/\/+$/u, "") === root ? site.home : undefined;
      return drawFields([
        `${host}${path}`,
        [`${host}${root}`, section].filter(Boolean).join(" / "),
        home === undefined ? title : site.name,
        description,
        home ?? site.name,
        home !== undefined || site.byline === false ? "" : (site.byline ?? "by JFA"),
      ]);
    };
  };
};
