// For Node.js and Bun, such as in build scripts.
import { readFileSync } from "node:fs";
import { load } from "./draw.mts";
import type { Draw } from "./draw.mts";

const module = new WebAssembly.Module(readFileSync(new URL("./og.wasm", import.meta.url)));

export const loadTemplate = (template: BufferSource): Draw => load(module, template);
