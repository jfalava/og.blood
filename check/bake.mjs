// Bakes the templates of the checks into out/.
//   node check/bake.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { bake } from "../wasm/bake.mjs";
import { templates } from "./templates.mjs";

mkdirSync(new URL("../out/", import.meta.url), { recursive: true });
for (const { name, template } of templates) writeFileSync(new URL(`../out/${name}.bin`, import.meta.url), bake(template));
