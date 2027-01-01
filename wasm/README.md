# @jfalava/og

Draws share cards (OpenGraph images) as JPEG files in WebAssembly (`og.wasm` is 100 KB after gzip, with no dependencies; the optional `picture.wasm` module is 350 KB after gzip). A card of 1200 by 630 pixels takes about 5 ms. It runs on Cloudflare Workers, Node.js, and Bun, on one thread with no `SharedArrayBuffer` and no native addons. Written in [Blood](https://blood-lang.org), which is pre-alpha, and so is this.

You describe your card once, and `bake` turns that into a template: one file with everything but the texts, and the pictures if every card has its own. The package has no fonts, colors, or layout of its own.

Load the template once and call the returned function for each card. Calls run synchronously. In Cloudflare Workers, call `loadTemplate` at module scope so loading does not count toward request CPU time:

```js
import { loadTemplate } from "@jfalava/og";
import template from "./card.bin";

const draw = loadTemplate(template);

export default {
  fetch: () =>
    new Response(
      draw({ title: "What the tide left behind", author: "Ana Ruiz" }, "/stories/tide"),
      { headers: { "content-type": "image/jpeg" } },
    ),
};
```

In Node.js or Bun, pass what `readFileSync` returns:

```js
import { loadTemplate } from "@jfalava/og";
import { readFileSync } from "node:fs";

const draw = loadTemplate(readFileSync("card.bin"));
const jpeg = draw({ title: "What the tide left behind", author: "Ana Ruiz" }, "/stories/tide");
```

The second argument is the seed that the mesh depends on, such as the page's address. The same texts, seed, and template always give the same bytes, so cards can be cached for as long as you like. Drawing takes longer for very long texts and large pictures, so limit both if strangers can choose them.

A template only works with the version of this package that made it. The fonts are copied into it, so their licenses apply to it too.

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
    title: {
      font: "serif",
      size: [104, 72, 48],
      color: "#12262b",
      lines: 3,
      left: 72,
      top: 60,
      width: 800,
    },
    author: { font: "sans", size: 28, color: "#3d5357", left: 72, top: { next: "title", gap: 24 } },
  },
});
writeFileSync("card.bin", template);
```

The art is the card without its texts, as RGBA pixels from any tool. It can have photos, gradients, logos, and shapes, but it is the same on every card. For pictures that differ from card to card, see [below](#pictures).

Each text has a name of your own, and these settings:

| Setting | What it does |
| --- | --- |
| `font`, `color`, `opacity` | Its look. The font is one of `fonts`. Of a list, each character is in the first one that has it. |
| `size` | In px. Of a list, a text gets the first size at which it fits in its `lines`. |
| `spacing`, `leading` | Letter spacing and line height, in ems. |
| `lines` | After so many lines comes an ellipsis. Without it, the text is one line, however long. |
| `left`, `top`, `bottom` | A place in px from the card's left or top, or `{ next, gap }` to go next to another text or a picture. |
| `width`, `align` | How wide lines get, and whether they go `left`, `center` or `right` in that. |
| `vertical` | Whether a text with a `top` and a `bottom` goes to the `top`, `center` or `bottom` between them. |
| `slack` | With a list of sizes, how much narrower than the width every word has to be. |

A text that is empty on a card takes no room, and neither does the gap to it. Latin, Greek, Cyrillic, [Japanese and Chinese](#japanese-and-chinese) work, with the kerning and ligatures of the font. Emoji are left out. A character that none of a text's fonts has shows as whatever the first one draws for that, which is often an empty box or nothing.

Fonts have to be TrueType. WOFF and WOFF2 files have to be unpacked first, and fonts with PostScript outlines, which most `.otf` files have, need a conversion, such as with [fontTools](https://github.com/fonttools/fonttools).

## Japanese and Chinese

Give a text a list of fonts, such as one for Latin letters and then one for Japanese. Lines end between characters where the usual rules allow it, so none starts with `。` or `」`.

A font with all characters has 8 to 15 MB. You can put it in `fonts` like any other, but it is often better if each card brings a font with only the characters it needs. Name such fonts in `cardFonts`, and pass their files as the third argument:

```js
const template = bake({
  fonts: { serif: readFileSync("Serif-Bold.ttf") },
  cardFonts: ["eastern"],
  texts: {
    title: {
      font: ["serif", "eastern"],
      size: [100, 72, 48],
      color: "#12262b",
      lines: 3,
      left: 72,
      top: 60,
      width: 800,
    },
  },
  // ...
});

const draw = loadTemplate(template);
draw({ title }, "/stories/tide", { eastern: await subset("Noto Serif JP", title) });
```

Google Fonts makes these files. Without the user agent of a browser, it answers with TrueType:

```js
const subset = async (family, text) => {
  const query = new URLSearchParams({
    family: `${family}:wght@500`,
    text: [...new Set(text)].join(""),
  });
  const css = await (await fetch(`https://fonts.googleapis.com/css2?${query}`)).text();
  return (await fetch(css.match(/url\((.+?)\)/)[1])).arrayBuffer();
};
```

Such a file has 5 to 75 kB, and takes less than 1 ms to load. Japanese and Chinese draw some of the same characters differently, so choose the font by the language of the text. A card without a font that the template names is drawn without it.

The first font of a text has to be in `fonts`, as the height of lines and the width of spaces come from it. Set a `leading`, or characters of a taller font can touch those of the line above. Text always goes from left to right, and full-width punctuation keeps its full width everywhere.

## A mesh

A card can also have a `mesh`: circles of random colors and places behind a strong blur, which differ from card to card. It shows wherever the art lets it through. So that `bake` can tell where that is, give it the art twice, with black and with white in place of the mesh:

```js
bake({
  art: { black: draw("#000"), white: draw("#fff") },
  mesh: {
    x: 720,
    y: 0,
    width: 480,
    height: 630,
    background: "#0b2530",
    colors: ["#1f6f78", "#c2412d"],
    circles: 6,
    radius: [120, 200],
    opacity: [0.5, 0.4],
    blur: 48,
  },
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
| `blur` | The standard deviation of a blur in px, as in CSS, of 1 or more. The sides of the picture don't fade. |
| `pixelate` | How many cells high the picture gets, each the average color of what it hides. As many go across as makes them the closest to squares. |

Such a template takes `loadTemplate` from `@jfalava/og/pictures`. A card then gets the bytes of a file under each name:

```js
import { loadTemplate } from "@jfalava/og/pictures";

const draw = loadTemplate(template);
const avatar = await fetch("https://example.com/ana.jpg");
draw({ title: "What the tide left behind", author: "Ana Ruiz", avatar: await avatar.arrayBuffer() });
```

Pictures go over the art and under all texts, and each over those before it in `pictures`. A picture that is empty or missing on a card takes no room, and `draw` throws an error that says what is wrong with one that it can't read.

Instead of a file, pass a `Decoration` from `@jfalava/og/pictures` to draw directly in a picture's place. For example, with three places named `strip`, `box` and `markers`:

```js
draw({
  strip: {
    kind: "bands",
    colors: ["#166534", "#2563eb"],
    dots: { period: 22, radius: 3, opacity: 0.28 },
  },
  box: {
    kind: "rect",
    width: 450,
    height: 130,
    radius: 14,
    color: "#ffffff",
    shadow: { y: 10, blur: 15, opacity: 0.18 },
  },
  markers: { kind: "discs", discs: [{ x: 5.5, y: 5.5, radius: 5.5, color: "#2563eb" }] },
});
```

Coordinates are in px from the place's top left. A rectangle is centered unless you set `left` or `top`. Its optional `opacity` defaults to 1. Leave room for the soft black shadow of its bounding box: the place clips everything it draws. Bands divide the width equally. Omit `dots` for solid colors, or give a positive whole-pixel period for white dots that restart in each band. Where discs overlap, the one covering more of the pixel wins, with ties going to the first. Use six-digit hex colors and opacities from 0 to 1. Places with `blur` or `pixelate` require files.

A card can't turn `blur` or `pixelate` off, so bake one template for cards that show a picture and another for those that hide it. Cells leave the outlines of what they hide: a face of 21 rows is still a face. A strong blur hides more.

What goes over the pictures but under the texts, such as a shadow, a logo or an edge with a shape, is the `overlay` of the template. It is the same on every card, so cards don't pass it, and it takes hardly any time:

```js
bake({
  // RGBA pixels of the whole card, clear where the card should show.
  overlay: await sharp("overlay.png").ensureAlpha().raw().toBuffer(),
  // ...
});
```

It reads PNG, JPEG, WebP, GIF, BMP, QOI and PPM, and turns photos upright. Of an animation, it shows the first image. It can't read AVIF, HEIC or SVG. Color profiles are ignored, so photos in Display P3 look a bit duller, and colors in CMYK are only close.

**Resize photos first.** Reading a picture can take longer than the rest of the card, so use files that are about as large as their place, or up to twice that for small ones. This is what a picture adds to a card in workerd, in ms:

| Place and file | JPEG | WebP | PNG |
| --- | --- | --- | --- |
| Avatar of 80 by 80, from 160 by 160 | 1 | 1 | 1 |
| Avatar of 80 by 80, from 400 by 400 | 3 | 6 | 6 |
| Photo of 480 by 630, from the same size | 16 | 22 | |
| Photo of 480 by 630, from 960 by 1260 | 29 | 48 | 41 |
| Photo of 480 by 630, from 4032 by 3024 | 165 | | |

A `blur` adds about 10 ms to a photo of 640 by 630 that comes in that size, and next to nothing to a larger JPEG file. `pixelate` adds 2 ms or so, and makes larger JPEG files faster to read, as it needs less of them.

Files can only have so many pixels, as Cloudflare only promises a Worker 128 MB for everything:

| File | Most pixels |
| --- | --- |
| JPEG, shown at a quarter of its size or smaller | 67 million |
| JPEG, shown larger than that | 25 million |
| Progressive JPEG, at any size | 25 million in 4:2:0, 16 million in 4:4:4, 12 million in CMYK |
| All others | 9 million |

A JPEG file of 6144 by 8192 with 3.4 MB takes 10 to 30 MB while it is read, as only the smaller picture is ever made. Progressive ones have to be kept whole, which takes up to 100 MB. A PNG file of 9 million pixels takes around 100 MB too, and one with 16 bits per channel up to 150 MB, so keep those smaller. This includes a copy of the file, and the one that you pass comes on top.

Several pictures on a card take as much memory as the largest of them. Each template takes about 4 to 7 MB of its own once it has drawn a card, and more with whole Japanese or Chinese fonts.

What reads pictures is 350 KB after gzip. Without this import, it isn't part of your Worker.

`LICENSE` is MIT for this package's own code; `NOTICE` carries third-party licenses and notices, including the Unicode Character Database tables under Unicode-3.0.

The [repository](https://github.com/jfalava/og.blood) has the source, tests, and build steps.
