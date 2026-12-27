// Draws `n` cards in one request: always the same one, or with `all` every card of the checks in turn.
import theme from "../out/theme.bin";
import { cards, texts } from "../check/cards.mjs";
import { loadTheme } from "../wasm/worker.mjs";

const draw = loadTheme(theme);
const all = cards.map(([site, card]) => texts(site, card));

export default {
  fetch(request) {
    const { searchParams } = new URL(request.url);
    const every = searchParams.has("all");
    let file;
    for (let i = 0; i < Number(searchParams.get("n")); i++) {
      file = draw(all[every ? i % all.length : 1]);
    }
    return new Response(file, { headers: { "content-type": "image/jpeg" } });
  },
};
