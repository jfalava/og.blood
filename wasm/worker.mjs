// For Cloudflare Workers, where Wrangler turns this import into a compiled module.
import module from "./og.wasm";
import { load } from "./draw.mjs";

export const loadTemplate = (template) => load(module, template);
