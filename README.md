# og.blood

Draws share cards (OpenGraph images) in WebAssembly, fast enough for a Cloudflare Worker to make them on request. Written in [Blood](https://github.com/anomalyco/blood).

You describe a card once: its size, its art, its fonts, and where each text and picture goes. From that, `bake` makes a template, a single file. A Worker loads it and draws cards as JPEG files from nothing but their texts and pictures. The npm package is [`@jfalava/og`](wasm/README.md), which has the whole description.

```js
import { loadTemplate } from "@jfalava/og";
import template from "./card.bin";

const draw = loadTemplate(template);

export default {
  fetch: () => new Response(draw({ title: "What the tide left behind", author: "Ana Ruiz" }), { headers: { "content-type": "image/jpeg" } }),
};
```

## How it is fast

There is never a full picture in memory. What is the same on every card is stored as finished JPEG blocks, which get copied unless text touches them. Where a blurred mesh shows through the art, a block is stored as JPEG coefficients that only need the color of the mesh behind it. Only blocks with text or a picture, or with an edge over the mesh, get pixels at all.

## Where things are

- `og/` reads fonts, lays out text as Satori does, blurs the mesh and writes the JPEG file.
- `card/` reads a template, and puts a card's texts and circles where it says.
- `picture/` reads the files of pictures. It is a module of its own, four times as large as the one that draws cards, so that only cards with pictures need it.
- `wasm/` is the npm package: the exports of the module that draws, the loaders and `bake.mjs`, which makes a template.
- `bake/` makes the Unicode tables.
- `check/` has templates to try things with. It compares shaping with HarfBuzz, layout with Satori, the reading of pictures with sharp, and pixels with a slow and exact reference.
- `bench/` times cards in workerd, next to Takumi and Satori.

## Building

This needs Blood 0.0.24, `wasm-ld` and Node.js 22 or later.

```sh
npm install
npm run build
npm run check
npm run bench
npm run pack   # the npm package, in out/
```

To release, raise the version in `wasm/package.json` and push a tag such as `v0.1.0`. CI then makes a GitHub release and publishes to npm.
