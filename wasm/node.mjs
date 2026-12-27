// For Node.js and Bun, such as in build scripts.
import { readFileSync } from "node:fs";
import { load } from "./cards.mjs";

const read = (name) => readFileSync(new URL(name, import.meta.url));

export const createShareCards = load({ module: new WebAssembly.Module(read("./og.wasm")), regular: read("./regular.bin"), semibold: read("./semibold.bin"), art: read("./art.bin") });
