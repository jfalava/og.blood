// Times a card in og.blood and Takumi inside workerd, which is what Cloudflare Workers run on, and in ui-og under Node.
//   node bench/run.mjs
// Clocks stand still inside a Worker, so this times requests from outside: what 41 cards take more than 1, divided by 40.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cards } from "../check/cards.mjs";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "out");
mkdirSync(out, { recursive: true });
const median = (times) => times.toSorted((a, b) => a - b)[times.length >> 1];

const resvg = require("@resvg/resvg-js");
const { Resvg } = resvg;
let source;
resvg.Resvg = class extends Resvg {
  constructor(svg, options) {
    super(svg, options);
    source = svg;
  }
};
const { createShareCards } = await import(require.resolve("@jfalava/ui-og"));
const [site, card] = cards[1];
const theirs = await createShareCards(site);
const today = await theirs(card);
const art = Buffer.from(/data:image\/svg\+xml;base64,([^"]+)"/u.exec(source)[1], "base64").toString();
writeFileSync(join(out, "bench-art.bin"), new Resvg(art, { font: { loadSystemFonts: false } }).render().asPng());
for (const name of ["Regular", "SemiBold"]) copyFileSync(require.resolve(`@jfalava/ui-brand/ttf/IBMPlexSans-${name}.ttf`), join(out, `bench-${name.toLowerCase()}.bin`));

const wrangler = join(dirname(require.resolve("wrangler/package.json")), "bin/wrangler.js");
const inWorkerd = async (name, port, queries) => {
  const config = join(root, `bench/${name}.json`);
  writeFileSync(config, JSON.stringify({ name, main: `${name}.mjs`, compatibility_date: "2026-12-01"}));
  const server = spawn(process.execPath, [wrangler, "dev", "-c", config, "--port", String(port), "--log-level", "error"], { stdio: ["ignore", "inherit", "inherit"] });
  const draw = async (n, query) => {
    const start = performance.now();
    const response = await fetch(`http://localhost:${port}/?n=${n}${query}`);
    const file = new Uint8Array(await response.arrayBuffer());
    if (response.status !== 200 || file[0] !== 0xff || file[1] !== 0xd8) throw new Error(`${name}: no JPEG file, status ${response.status}`);
    return [performance.now() - start, file.length];
  };
  try {
    for (let i = 0; ; i++) {
      try {
        await fetch(`http://localhost:${port}/?n=1`, { signal: AbortSignal.timeout(10_000) });
        break;
      } catch (error) {
        if (i === 50 || error.name === "TimeoutError") throw error;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
    for (const [label, query] of queries) {
      await draw(200, query);
      const [one, many] = [[], []];
      for (let i = 0; i < 11; i++) {
        one.push((await draw(1, query))[0]);
        many.push((await draw(41, query))[0]);
      }
      console.log(`${label}: ${((median(many) - median(one)) / 40).toFixed(2)} ms per card, ${(await draw(1, query))[1]} bytes`);
    }
  } finally {
    server.kill();
    await once(server, "exit");
  }
};
await inWorkerd("og", 8801, [["og.blood", ""], ["og.blood, all kinds of cards", "&all"]]);
await inWorkerd("takumi", 8802, [["Takumi, with finished art", ""]]);

const times = [];
for (let i = 0; i < 15; i++) {
  const start = performance.now();
  await theirs(card);
  times.push(performance.now() - start);
}
console.log(`ui-og in Node: ${median(times).toFixed(0)} ms per card, ${today.length} bytes`);
