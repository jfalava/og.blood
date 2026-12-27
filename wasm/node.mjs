// For Node.js and Bun, such as in build scripts.
import { readFileSync } from "node:fs";
import { load } from "./draw.mjs";

const module = new WebAssembly.Module(readFileSync(new URL("./og.wasm", import.meta.url)));

export const loadTheme = (theme) => load(module, theme);
