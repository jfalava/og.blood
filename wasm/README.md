# @jfalava/og

Draws share cards (OpenGraph images) in WebAssembly, as JPEG files. A card of 1200 by 630 pixels takes about 5 ms. It runs on Cloudflare Workers, Node.js and Bun, without native addons.

You describe your card once, and `bake` turns that into a template: one file with everything but the texts. The package has no fonts, colors or layout of its own.

## Making a template

`bake` runs in Node.js or Bun, when you build your site, and takes a few seconds.

```js
import { bake } from "@jfalava/og/bake";
import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync } from "node:fs";

const art = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <rect width="1200" height="630" fill="#f4f7f5"/>
  <rect x="72" y="560" width="96" height="6" fill="#c2412d"/>
</svg>`).render().pixels;

const template = bake({
  width: 1200,
  height: 630,
  art,
  fonts: { serif: readFileSync("Serif-Bold.ttf"), sans: readFileSync("Sans-Regular.ttf") },
  texts: {
    title: { font: "serif", size: [104, 72, 48], color: "#12262b", lines: 3, left: 72, top: 60, width: 800 },
    author: { font: "sans", size: 28, color: "#3d5357", left: 72, top: { next: "title", gap: 24 } },
  },
});
writeFileSync("card.bin", template);
```

The art is the card without its texts, as RGBA pixels from any tool. It can have photos, gradients, logos and shapes, but it is the same on every card. Pictures that differ from card to card aren't possible yet.

Each text has a name of your own, and these settings:

| Setting | What it does |
| --- | --- |
| `font`, `color`, `opacity` | Its look. The font is one of `fonts`, which have to be TrueType. |
| `size` | In px. Of a list, a text gets the first size at which it fits in its `lines`. |
| `spacing`, `leading` | Letter spacing and line height, in ems. |
| `lines` | After so many lines comes an ellipsis. Without it, the text is one line, however long. |
| `left`, `top`, `bottom` | A place in px from the card's left or top, or `{ next, gap }` to go next to another text. |
| `width`, `align` | How wide lines get, and whether they go `left`, `center` or `right` in that. |
| `vertical` | Whether a text with a `top` and a `bottom` goes to the `top`, `center` or `bottom` between them. |
| `slack` | With a list of sizes, how much narrower than the width every word has to be. |

A text that is empty on a card takes no room, and neither does the gap to it. Latin, Greek and Cyrillic work, with the kerning and ligatures of the font. Emoji are left out.

## A mesh

A card can also have a `mesh`: circles of random colors and places behind a strong blur, which differ from card to card. It shows wherever the art lets it through. So that `bake` can tell where that is, give it the art twice, with black and with white in place of the mesh:

```js
bake({
  art: { black: draw("#000"), white: draw("#fff") },
  mesh: { x: 720, y: 0, width: 480, height: 630, background: "#0b2530", colors: ["#1f6f78", "#c2412d"], circles: 6, radius: [120, 200], opacity: [0.5, 0.4], blur: 48 },
  // ...
});
```

## Drawing cards

```js
import { loadTemplate } from "@jfalava/og";
import template from "./card.bin";

const draw = loadTemplate(template);

export default {
  fetch: () => new Response(draw({ title: "What the tide left behind", author: "Ana Ruiz" }, "/stories/tide"), { headers: { "content-type": "image/jpeg" } }),
};
```

In Node.js and Bun, pass what `readFileSync` returns. The second argument is the seed that the mesh depends on, such as the page's address.

The same texts, seed and template always give the same bytes, so cards can be cached for as long as you like. Drawing takes longer for very long texts, so limit their length if strangers can choose them.

A template only works with the version of this package that made it. The fonts are copied into it, so their licenses apply to it too. NOTICE has the licenses of the parts of this package that others wrote.
