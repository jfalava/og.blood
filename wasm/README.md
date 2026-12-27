# @jfalava/og

jfalava's share cards (OpenGraph images), drawn in WebAssembly: 1200 by 630 pixels, as JPEG files. A card takes about 5 ms of CPU on Cloudflare Workers. It also runs on Node.js and Bun, without native addons.

```js
import { createShareCards } from "@jfalava/og";

const draw = createShareCards({ url: "https://clanka.jfa.dev", name: "CLANKA" });

export default {
  fetch: () =>
    new Response(draw({ path: "/souls/traits/", title: "Traits and persona changes", section: "Souls", description: "What a soul.md holds." }), {
      headers: { "content-type": "image/jpeg" },
    }),
};
```

`byline` sets the text after the site's name, which is "by JFA" by default, and `byline: false` leaves it out. A site that is part of a larger one sets `home`, such as `"JFA.dev"`: the card at its root path is then titled with `name`, and its panel shows `home` alone.

The same input always gives the same bytes, so cards can be cached for as long as you like. Drawing takes longer for very long texts, so limit their length if strangers can choose them.

The module, its art and the fonts add 3.8 MB to a Worker, or 1.7 MB compressed.

IBM Plex Sans is under the SIL Open Font License, in OFL.txt. NOTICE has the licenses of the other parts.
