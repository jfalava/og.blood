// Bakes the templates of the checks into out/.
//   node check/bake.ts
import { throws } from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { bake } from "../wasm/bake.mts";
import { nth } from "../wasm/draw.mts";
import { templates } from "./templates.ts";

const { fonts, mesh } = nth(templates, 0).template;
if (!mesh) {
  throw new Error("Expected a mesh for the opacity checks");
}
const small = {
  width: 8,
  height: 8,
  art: { black: new Uint8Array(256), white: new Uint8Array(256).fill(255) },
  fonts,
};
const opacityCard = (opacity: number, range: [number, number]) =>
  bake({
    ...small,
    mesh: { ...mesh, x: 0, y: 0, opacity: range },
    texts: {
      title: { font: nth(Object.keys(fonts), 0), size: 8, top: 0, color: "#000000", opacity },
    },
  });
for (const value of [-0.25, 1.25, Number.NaN]) {
  throws(() => opacityCard(value, [0, 1]), /title needs an opacity/u);
  throws(() => opacityCard(1, [value, 1 - value]), /mesh needs an opacity/u);
  throws(() => opacityCard(1, [0.5, value - 0.5]), /mesh needs an opacity/u);
}
opacityCard(0, [0, 1]);
opacityCard(1, [1, -1]);

mkdirSync(new URL("../out/", import.meta.url), { recursive: true });
for (const { name, template } of templates) {
  writeFileSync(new URL(`../out/${name}.bin`, import.meta.url), bake(template));
}
