// Draws `n` cards of a template in one request: always the first one, or with `all` every card of the checks in turn.
import event from "../out/event.bin";
import profile from "../out/profile.bin";
import quote from "../out/quote.bin";
import story from "../out/story.bin";
import json from "../out/cards.json";
import { loadTemplate } from "../wasm/worker.mjs";
import { loadTemplate as loadWithPictures } from "../wasm/worker-pictures.mjs";

const draws = [...[story, quote, event].map((template) => loadTemplate(template)), loadWithPictures(profile)];
// Pictures are in JSON as Node.js writes a Buffer.
const cards = json.map((cards) => cards.map((card) => Object.fromEntries(Object.entries(card).map(([name, field]) => [name, field.data ? Uint8Array.from(field.data) : field]))));

export default {
  fetch(request) {
    const { searchParams } = new URL(request.url);
    const at = Number(searchParams.get("template"));
    const every = searchParams.has("all");
    let file;
    for (let i = 0; i < Number(searchParams.get("n")); i++) {
      const place = every ? i % cards[at].length : 0;
      file = draws[at](cards[at][place], `example.com/${place}`);
    }
    return new Response(file, { headers: { "content-type": "image/jpeg" } });
  },
};
