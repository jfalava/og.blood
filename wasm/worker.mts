// For Cloudflare Workers, where Wrangler turns this import into a compiled module.
import module from "./og.wasm";
import { load } from "./draw.mts";
import type { Draw } from "./draw.mts";

export const loadTemplate = (template: BufferSource): Draw => load(module, template);
