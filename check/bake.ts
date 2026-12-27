// Bakes the templates of the checks into out/.
//   node check/bake.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { bake } from "../wasm/bake.mts";
import { templates } from "./templates.ts";

mkdirSync(new URL("../out/", import.meta.url), { recursive: true });
for (const { name, template } of templates) {
  writeFileSync(new URL(`../out/${name}.bin`, import.meta.url), bake(template));
}
