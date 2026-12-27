// worker.mjs, for cards with pictures.
import module from "./og.wasm";
import pictures from "./picture.wasm";
import { load } from "./draw.mjs";
import { reader } from "./picture.mjs";

export const loadTemplate = (template) => load(module, template, reader(pictures));
