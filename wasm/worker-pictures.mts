// worker.mts, for cards with pictures.
import module from "./og.wasm";
import pictures from "./picture.wasm";
import { load } from "./draw.mts";
import { reader } from "./picture.mts";
import type { DrawPictures } from "./picture.mts";

export const loadTemplate = (template: BufferSource): DrawPictures =>
  load(module, template, reader(pictures));
