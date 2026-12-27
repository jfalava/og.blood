// For Cloudflare Workers, where Wrangler turns these imports into a compiled module and ArrayBuffers. All of this runs while the
// Worker starts, which doesn't count towards the CPU time of a request.
import art from "./art.bin";
import module from "./og.wasm";
import regular from "./regular.bin";
import semibold from "./semibold.bin";
import { load } from "./cards.mjs";

export const createShareCards = load({ module, regular, semibold, art });
