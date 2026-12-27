// node.mts, for cards with pictures.
import { readFileSync } from "node:fs";
import { load } from "./draw.mts";
import { reader } from "./picture.mts";
import type { DrawPictures } from "./picture.mts";

const compiled = (name: string) =>
  new WebAssembly.Module(readFileSync(new URL(`./${name}.wasm`, import.meta.url)));
const [module, pictures] = [compiled("og"), compiled("picture")];

export const loadTemplate = (template: BufferSource): DrawPictures =>
  load(module, template, reader(pictures));
