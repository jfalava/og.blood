# og.blood

Draws share cards (OpenGraph images) in WebAssembly, fast enough for a Cloudflare Worker to make them on request. Written in [Blood](https://github.com/anomalyco/blood).

It draws one card so far: that of [`@jfalava/ui-og`](https://github.com/jfalava/ui), 1200 by 630 pixels, as a JPEG file. The npm package is [`@jfalava/og`](wasm/README.md).

```js
import { createShareCards } from "@jfalava/og";

const draw = createShareCards({ url: "https://jfa.dev/docs", name: "JFA.dev" });

export default {
  fetch: () => new Response(draw({ path: "/souls/traits/", title: "Traits", section: "Souls" }), { headers: { "content-type": "image/jpeg" } }),
};
```

## How it is fast

There is never a full picture in memory. The paper is stored as finished JPEG blocks, which get copied unless text touches them. The panel's grain is stored as JPEG coefficients, so a block of it only needs the color of the mesh behind it. Only blocks with text or the wave get pixels at all.

## Where things are

- `og/` reads fonts, lays out text as Satori does, blurs the mesh and writes the JPEG file.
- `card/` has the card itself.
- `wasm/` has the module's exports and its loaders.
- `bake/` makes the stored art from ui-og, and the Unicode tables.
- `check/` compares the results with HarfBuzz, Satori and ui-og.
- `bench/` times cards in workerd, next to Takumi and ui-og.

## Building

This needs Blood 0.0.24, `wasm-ld` and Node.js 22 or later.

```sh
npm install
npm run art    # half a minute, and only needed once
npm run build
npm run check
npm run bench
npm run pack   # the npm package, in out/
```

To release, raise the version in `wasm/package.json` and push a tag such as `v0.1.0`. CI then makes a GitHub release and publishes to npm.

The mesh is smoother than in ui-og, whose blur rounds to 8 bits at every step and so shows bands. Everything else is meant to look the same.
