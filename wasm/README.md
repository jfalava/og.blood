# @jfalava/og

Draws share cards (OpenGraph images) in WebAssembly: 1200 by 630 pixels, as JPEG files. A card takes about 5 ms of CPU on Cloudflare Workers. It also runs on Node.js and Bun, without native addons.

There is one kind of card: a paper with a place, a title and a description, next to a panel with a blurred mesh, a name and a byline. The package has no fonts, colors or art of its own. Those come from a theme, which is a file made ahead of time.

```js
import { loadTheme } from "@jfalava/og";
import theme from "./theme.bin";

const draw = loadTheme(theme);

export default {
  fetch: () =>
    new Response(
      draw({
        seed: "example.com/souls/traits/",
        place: "example.com / Souls",
        title: "Traits and persona changes",
        description: "What a soul holds.",
        name: "Example",
        byline: "by us",
      }),
      { headers: { "content-type": "image/jpeg" } },
    ),
};
```

In Node.js and Bun, pass what `readFileSync` returns. Everything but the seed may be an empty text. The seed picks the mesh.

## Making a theme

`bake` runs in Node.js or Bun and takes a few seconds. Give it two TrueType fonts, the art as pixels, and the colors, sizes and places of everything else. Its types describe each part.

```js
import { bake } from "@jfalava/og/bake";
import { writeFileSync } from "node:fs";

writeFileSync("theme.bin", bake({ regular, semibold, art, mesh, paper, panel, place, title, description, name, byline }));
```

The art is the card without its texts, drawn twice: with black and with white where the mesh is. The panel starts at 760 px. Its first 8 px can have an edge in any color, and only gray can lie over the mesh after that.

A theme only works with the version of this package that made it. The fonts are copied into it, so their licenses apply to it too.

[`@jfalava/ui-og`](https://github.com/jfalava/ui/tree/main/og) is a package with a theme, for the cards of jfa.dev.

The same card and theme always give the same bytes, so cards can be cached for as long as you like. Drawing takes longer for very long texts, so limit their length if strangers can choose them.

NOTICE has the licenses of the parts that others wrote.
