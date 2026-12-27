// Draws `n` cards in one request: always the same one, or with `all` every card of the checks in turn.
import { createShareCards } from "../wasm/worker.mjs";
import { cards } from "../check/cards.mjs";

const draws = cards.map(([site, card]) => [createShareCards(site), card]);

export default {
  fetch(request) {
    const { searchParams } = new URL(request.url);
    const all = searchParams.has("all");
    let file;
    for (let i = 0; i < Number(searchParams.get("n")); i++) {
      const [draw, card] = draws[all ? i % draws.length : 1];
      file = draw(card);
    }
    return new Response(file, { headers: { "content-type": "image/jpeg" } });
  },
};
