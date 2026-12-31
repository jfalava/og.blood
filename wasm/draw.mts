// Of only types, this ends up in the published draw.d.mts as it is here, where the file is picture.mjs.
import type { DrawPictures, Reader, Size } from "./picture.mjs";

/** What every module of og.blood exports. */
export interface Module extends WebAssembly.Exports {
  readonly memory: WebAssembly.Memory;
  readonly __wasm_call_ctors: () => void;
  readonly blood_alloc: (size: number, align: number) => number;
  readonly blood_free: (at: number, size: number) => void;
}

interface Cards extends Module {
  readonly og_open: (file: number, size: number) => bigint;
  readonly og_font: (template: bigint, which: number, file: number, size: number) => number;
  readonly og_draw: (
    template: bigint,
    text: number,
    size: number,
    ends: number,
    count: number,
    out: number,
    room: number,
  ) => number;
}

/** What `loadTemplate` has to know about a text or picture of a template. */
export interface Item {
  readonly name: string;
  readonly picture?: Size;
}

/** What `bake` writes into a template for `loadTemplate`: its texts and pictures, and the names of the fonts that cards bring. */
export interface Contents {
  readonly items: Item[];
  readonly fonts: string[];
}

/** Enough for most cards. One that takes more is drawn again with more room. */
const ROOM = 512 * 1024;

/** What a list has at a place that always has something. */
export const nth = <T,>(list: ArrayLike<T>, place: number): T => {
  const found = list[place];
  if (found === undefined) {
    throw new Error(`og: nothing at ${place} of ${list.length}`);
  }
  return found;
};

/** The exports of a new instance. Which ones there are is up to the caller, who knows the module. */
export const instantiate = <Exports extends Module>(module: WebAssembly.Module): Exports => {
  // SAFETY: WebAssembly has no types to check these against. Every module here comes from this repository, with the exports its caller names.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as above
  const wasm = new WebAssembly.Instance(module, {}).exports as Exports;
  wasm.__wasm_call_ctors();
  return wasm;
};

export const bytesOf = (source: BufferSource): Uint8Array =>
  ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source);

/** The names of a template's texts, pictures and fonts from cards, in the order the module takes them, and the size of each picture. */
export const contentsOf = (file: Uint8Array): Contents => {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const start = view.getUint32(32, true);
  const json = new TextDecoder().decode(file.subarray(start, start + view.getUint32(36, true)));
  // SAFETY: `bake` wrote this, and og_open only takes files of the version that `bake` writes.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as above
  return JSON.parse(json) as Contents;
};

/** An instance with a template loaded. Returns what draws a card from its seed and fields, and what sets a font that cards bring. */
const start = (module: WebAssembly.Module, file: Uint8Array) => {
  const wasm = instantiate<Cards>(module);
  const alloc = (size: number) => {
    const at = wasm.blood_alloc(Math.max(size, 1), 16) >>> 0;
    if (at === 0) {
      throw new Error("og: out of memory");
    }
    return at;
  };
  const free = (at: number, size: number) => wasm.blood_free(at, Math.max(size, 1));
  const place = alloc(file.length);
  new Uint8Array(wasm.memory.buffer).set(file, place);
  const handle = wasm.og_open(place, file.length);
  if (!handle) {
    throw new Error("og: this isn't a template of this version, or one of its fonts can't be read");
  }
  free(place, file.length);
  let room = ROOM;
  let out = alloc(room);
  const encoder = new TextEncoder();
  const draw = (fields: (string | Uint8Array)[]) => {
    const parts = fields.map((field) =>
      typeof field === "string" ? encoder.encode(field) : field,
    );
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
  // The one that each font was last set to, as setting a large one takes longer than a card.
  const current: (BufferSource | undefined)[] = [];
  const setFont = (which: number, name: string, font: BufferSource | undefined) => {
    if (current[which] === font) {
      return;
    }
    const bytes = bytesOf(font ?? new Uint8Array());
    // Only an omitted font may use og_font's zero-length removal signal.
    if (font !== undefined && bytes.length === 0) {
      throw new Error(`og: the font ${name} isn't a TrueType font that can be read`);
    }
    const at = alloc(bytes.length);
    new Uint8Array(wasm.memory.buffer).set(bytes, at);
    const known = wasm.og_font(handle, which, at, bytes.length);
    free(at, bytes.length);
    if (!known) {
      throw new Error(`og: the font ${name} isn't a TrueType font that can be read`);
    }
    current[which] = font;
  };
  return { draw, setFont };
};

/**
 * Draws a card as a JPEG file, from its texts by their names in the template. A text that is empty or missing isn't drawn. The seed is what
 * the mesh depends on, such as the page's address: the same one always gives the same mesh. `fonts` are those in the template's `cardFonts`.
 */
export type Draw = (
  texts: Record<string, string>,
  seed?: string,
  fonts?: Record<string, BufferSource | undefined>,
) => Uint8Array<ArrayBuffer>;

/**
 * Loads a template and draws one card, as the first ones are slower.
 *
 * @param pictures What reads pictures, if the template can have them.
 */
export const load = (
  module: WebAssembly.Module,
  template: BufferSource,
  pictures?: Reader,
): DrawPictures => {
  const file = bytesOf(template);
  let instance: ReturnType<typeof start> | undefined = start(module, file);
  const { items, fonts: brought } = contentsOf(file);
  if (!pictures && items.some(({ picture }) => picture)) {
    throw new Error(
      "og: this template has pictures, which takes loadTemplate from @jfalava/og/pictures",
    );
  }
  const fieldsOf = (card: Parameters<DrawPictures>[0]) =>
    items.map(({ name, picture }) => {
      const field = card[name] ?? "";
      if (field === "") {
        return field;
      }
      if (picture && pictures) {
        if (typeof field === "string") {
          throw new Error(`og: ${name} has to be the bytes of a picture`);
        }
        return pictures.read(name, bytesOf(field), picture);
      }
      if (typeof field !== "string") {
        throw new Error(`og: ${name} has to be a text`);
      }
      return field;
    });
  const drawCard: DrawPictures = (card, seed = "", fonts = {}) => {
    for (const name in card) {
      if (!items.some((item) => item.name === name)) {
        throw new Error(`og: the template has no text or picture named ${name}`);
      }
    }
    for (const name in fonts) {
      if (!brought.includes(name)) {
        throw new Error(`og: the template has no font from cards named ${name}`);
      }
    }
    let fields: ReturnType<typeof fieldsOf>;
    try {
      fields = fieldsOf(card);
    } finally {
      pictures?.done();
    }
    const { draw, setFont } = instance ?? start(module, file);
    // What traps leaves its instance in an unknown state, so only one that gets to the end is used again.
    instance = undefined;
    brought.forEach((name, i) => setFont(i, name, fonts[name]));
    const drawn = draw([seed, ...fields]);
    instance = { draw, setFont };
    return drawn;
  };
  drawCard(
    Object.fromEntries(
      items
        .filter(({ picture }) => !picture)
        .map(({ name }) => [name, "All of a card's code is ready once it has run."]),
    ),
  );
  return drawCard;
};
