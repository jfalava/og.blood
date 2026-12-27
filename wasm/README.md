# @jfalava/og

Draws share cards (OpenGraph images) in WebAssembly, as JPEG files. A card of 1200 by 630 pixels takes about 5 ms. It runs on Cloudflare Workers, Node.js and Bun, without native addons.

You describe your card once, and `bake` turns that into a template: one file with everything but the texts, and the pictures if every card has its own. The package has no fonts, colors or layout of its own.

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

The art is the card without its texts, as RGBA pixels from any tool. It can have photos, gradients, logos and shapes, but it is the same on every card. For pictures that differ from card to card, see [below](#pictures).

Each text has a name of your own, and these settings:

| Setting | What it does |
| --- | --- |
| `font`, `color`, `opacity` | Its look. The font is one of `fonts`, which have to be TrueType. |
| `size` | In px. Of a list, a text gets the first size at which it fits in its `lines`. |
| `spacing`, `leading` | Letter spacing and line height, in ems. |
| `lines` | After so many lines comes an ellipsis. Without it, the text is one line, however long. |
| `left`, `top`, `bottom` | A place in px from the card's left or top, or `{ next, gap }` to go next to another text or a picture. |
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

## Pictures

Cards can have pictures of their own, such as a photo or the author's avatar. The template says where each goes:

```js
bake({
  texts: {
    author: { font: "sans", size: 28, color: "#3d5357", left: { next: "avatar", gap: 20 }, top: 520 },
  },
  pictures: {
    photo: { left: 720, top: 0, width: 480, height: 630 },
    avatar: { left: 72, top: 500, width: 80, height: 80, radius: 40 },
  },
  // ...
});
```

| Setting | What it does |
| --- | --- |
| `width`, `height` | The size of its place, in whole px. |
| `left`, and `top` or `bottom` | As for texts. |
| `radius` | Of its corners, in px. Half of the width makes a circle of a square. |
| `fit` | `cover`, the default, fills the place and cuts off what is too much. `contain` shows all of the picture, in the middle of the place. |

Such a template takes `loadTemplate` from `@jfalava/og/pictures`. A card then gets the bytes of a file under each name:

```js
import { loadTemplate } from "@jfalava/og/pictures";

const draw = loadTemplate(template);
const avatar = await fetch("https://example.com/ana.jpg");
draw({ title: "What the tide left behind", author: "Ana Ruiz", avatar: await avatar.arrayBuffer() });
```

Pictures go under all texts, and each over those before it in `pictures`. A picture that is empty or missing on a card takes no room, and `draw` throws an error that says what is wrong with one that it can't read.

It reads PNG, JPEG, WebP, GIF, BMP, QOI and PPM, and turns photos upright. Of an animation, it shows the first image. It can't read AVIF, HEIC or SVG. Color profiles are ignored, so photos in Display P3 look a bit duller, and colors in CMYK are only close.

**Resize photos first.** Reading a picture can take longer than the rest of the card, so use files that are about as large as their place, or up to twice that for small ones. This is what a picture adds to a card in workerd, in ms:

| Place and file | JPEG | WebP | PNG |
| --- | --- | --- | --- |
| Avatar of 80 by 80, from 160 by 160 | 1 | 1 | 1 |
| Avatar of 80 by 80, from 400 by 400 | 3 | 6 | 6 |
| Photo of 480 by 630, from the same size | 16 | 22 | |
| Photo of 480 by 630, from 960 by 1260 | 29 | 48 | 41 |
| Photo of 480 by 630, from 4032 by 3024 | 165 | | |

JPEG files can have up to 25 million pixels, and others 9 million. Files at these limits worked in tests on Cloudflare, but they leave little room: a PNG file of 9 million pixels takes around 100 MB while it is read, and one with 16 bits per channel or a progressive JPEG file of 25 million up to 150 MB. Cloudflare only promises a Worker 128 MB for everything.

What reads pictures is about 350 kB after compression. Without this import, it isn't part of your Worker.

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

The same texts, seed and template always give the same bytes, so cards can be cached for as long as you like. Drawing takes longer for very long texts and large pictures, so limit both if strangers can choose them.

A template only works with the version of this package that made it. The fonts are copied into it, so their licenses apply to it too. NOTICE has the licenses of the parts of this package that others wrote.
