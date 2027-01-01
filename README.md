# og.blood

Draws share cards (OpenGraph images) as JPEG files in WebAssembly, fast enough for a Cloudflare Worker to render them on request. Written in [Blood](https://blood-lang.org) and packaged for JavaScript as [`@jfalava/og`](wasm/README.md).

This is an experiment: Blood is pre-alpha, and so is this.

You describe a card once: its size, art, fonts, and where each text and picture goes. From that, `bake` makes a single template file. A Worker, Node.js, or Bun loads it and draws cards as JPEG files from nothing but their texts and pictures.

```js
import { loadTemplate } from "@jfalava/og";
import template from "./card.bin";

const draw = loadTemplate(template);

export default {
  fetch: () =>
    new Response(draw({ title: "What the tide left behind", author: "Ana Ruiz" }), {
      headers: { "content-type": "image/jpeg" },
    }),
};
```

See [the npm package's README](wasm/README.md) for baking templates, Node.js, Bun, pictures, Japanese and Chinese fonts, and memory limits.

## How it is fast

There is never a full picture in memory. What is the same on every card is stored as finished JPEG blocks, which get copied unless text touches them. Where a blurred mesh shows through the art, a block is stored as JPEG coefficients that only need the color of the mesh behind it. Only blocks with text or a picture, or with an edge over the mesh, get pixels at all.

## Packages

| Package | What it does |
| --- | --- |
| `og/` | Reads fonts, lays out text as Satori does, blurs the mesh, and writes the JPEG file. |
| `card/` | Reads a template and puts a card's texts and circles where it says. |
| `picture/` | Reads picture files. A separate module, four times as large as `og.wasm`, so only cards with pictures need it. |
| `wasm/` | The [`@jfalava/og`](wasm/README.md) npm package: WebAssembly exports, runtime loaders, and `bake.mts`. |
| `bake/` | Generates the Unicode tables. |
| `check/` | Compares shaping with HarfBuzz, layout with Satori, picture decoding with sharp, and pixels with a slow exact reference. |
| `bench/` | Times cards in workerd alongside Takumi and Satori. |

## Build

You need Blood 0.0.30, Clang, `wasm-ld`, Bun 1.5.0, and Node.js 22.18 or later.

```sh
bun install
bun run build
bun run test:cards
bun run build:package
```

## License

[MIT](LICENSE) for this repository's code. Third-party licenses and notices are separate in [NOTICE](NOTICE), including the Unicode Character Database tables under Unicode-3.0.
