// Draws `n` cards of a template in one request: always the first one, or with `all` every card of the checks in turn.
import article from "../out/article.bin";
import event from "../out/event.bin";
import gallery from "../out/gallery.bin";
import profile from "../out/profile.bin";
import quote from "../out/quote.bin";
import story from "../out/story.bin";
import json from "../out/bench-cards.bin";
import { nth } from "../wasm/draw.mts";
import { loadTemplate } from "../wasm/worker.mts";
import { loadTemplate as loadWithPictures } from "../wasm/worker-pictures.mts";

type Written = Record<string, string | { data: number[] }>;

// SAFETY: bench/run.ts has just written this, with pictures as Node.js writes a Buffer.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as above
const written = JSON.parse(new TextDecoder().decode(json)) as Written[][];
const files = (card: Written) =>
  Object.fromEntries(
    Object.entries(card).map(([name, field]) => [
      name,
      typeof field === "string" ? field : Uint8Array.from(field.data),
    ]),
  );
const texts = (card: Written) =>
  Object.fromEntries(
    Object.entries(card).map(([name, field]) => [name, typeof field === "string" ? field : ""]),
  );
const drawer =
  <Card>(draw: (card: Card, seed: string) => Uint8Array<ArrayBuffer>, cards: Card[]) =>
  (i: number) => {
    const place = i % cards.length;
    return draw(nth(cards, place), `example.com/${place}`);
  };
const draws = [
  ...[story, quote, event].map((template, i) =>
    drawer(loadTemplate(template), nth(written, i).map(texts)),
  ),
  drawer(loadWithPictures(profile), nth(written, 3).map(files)),
  drawer(loadTemplate(article), nth(written, 4).map(texts)),
  drawer(loadWithPictures(gallery), nth(written, 5).map(files)),
];

export default {
  fetch(request: Request) {
    const { searchParams } = new URL(request.url);
    const draw = nth(draws, Number(searchParams.get("template")));
    const every = searchParams.has("all");
    let file: Uint8Array<ArrayBuffer> | undefined;
    for (let i = 0; i < Number(searchParams.get("n")); i++) {
      file = draw(every ? i : 0);
    }
    return new Response(file, { headers: { "content-type": "image/jpeg" } });
  },
};
