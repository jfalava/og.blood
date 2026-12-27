// node.mjs, for cards with pictures.
import { readFileSync } from "node:fs";
import { load } from "./draw.mjs";
import { reader } from "./picture.mjs";

const [module, pictures] = ["og", "picture"].map((name) => new WebAssembly.Module(readFileSync(new URL(`./${name}.wasm`, import.meta.url))));

export const loadTemplate = (template) => load(module, template, reader(pictures));
