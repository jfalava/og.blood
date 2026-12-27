// Times a card in og.blood and Takumi inside workerd, which is what Cloudflare Workers run on, and in Satori with resvg and sharp under Node.
//   node bench/run.ts
// Clocks stand still inside a Worker, so this times requests from outside: what 41 cards take more than 1, divided by 40.
// oxlint-disable no-console -- the results go to whoever runs this
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import sharp from "sharp";
import { fonts, templates } from "../check/templates.ts";
import type { Element } from "../check/templates.ts";
import { nth } from "../wasm/draw.mts";
import { loadTemplate } from "../wasm/node.mts";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "out");
const median = (times: number[]) =>
  nth(
    times.toSorted((a, b) => a - b),
    times.length >> 1,
  );

// The others get the art with a finished mesh, so that they have to draw as little as og.blood.
const { template, cards, satori: tree } = nth(templates, 0);
const background = await sharp(
  loadTemplate(readFileSync(join(out, "story.bin")))({}, "example.com/story"),
)
  .png()
  .toBuffer();
writeFileSync(join(out, "bench-art.bin"), background);
writeFileSync(
  join(out, "bench-cards.bin"),
  JSON.stringify(
    templates.map(({ template, cards }) => (template.pictures ? cards.slice(0, 1) : cards)),
  ),
);
for (const [name, bytes] of Object.entries(fonts)) {
  writeFileSync(join(out, `bench-${name}.bin`), bytes);
}
copyFileSync(
  require.resolve("@takumi-rs/wasm/takumi_wasm_bg.wasm"),
  join(out, "bench-takumi.wasm"),
);

const wrangler = join(dirname(require.resolve("wrangler/package.json")), "bin/wrangler.js");
const inWorkerd = async (name: string, port: number, queries: [label: string, query: string][]) => {
  const config = join(root, `bench/${name}.json`);
  writeFileSync(
    config,
    JSON.stringify({ name, main: `${name}.ts`, compatibility_date: "2026-12-01" }),
  );
  const server = spawn(
    process.execPath,
    [wrangler, "dev", "-c", config, "--port", String(port), "--log-level", "error"],
    { stdio: ["ignore", "inherit", "inherit"] },
  );
  const draw = async (n: number, query: string): Promise<[time: number, size: number]> => {
    const start = performance.now();
    const response = await fetch(`http://localhost:${port}/?n=${n}${query}`);
    const file = new Uint8Array(await response.arrayBuffer());
    if (response.status !== 200 || file[0] !== 0xff || file[1] !== 0xd8) {
      throw new Error(`${name}: no JPEG file, status ${response.status}`);
    }
    return [performance.now() - start, file.length];
  };
  try {
    for (let i = 0; ; i++) {
      try {
        await fetch(`http://localhost:${port}/?n=1`, { signal: AbortSignal.timeout(10_000) });
        break;
      } catch (error) {
        if (i === 50 || (error instanceof Error && error.name === "TimeoutError")) {
          throw error;
        }
        await setTimeout(200);
      }
    }
    for (const [label, query] of queries) {
      await draw(200, query);
      const one: number[] = [];
      const many: number[] = [];
      for (let i = 0; i < 11; i++) {
        one.push((await draw(1, query))[0]);
        many.push((await draw(41, query))[0]);
      }
      console.log(
        `${label}: ${((median(many) - median(one)) / 40).toFixed(2)} ms per card, ${(await draw(1, query))[1]} bytes`,
      );
    }
  } finally {
    server.kill();
    await once(server, "exit");
  }
};
await inWorkerd(
  "og",
  8801,
  templates.flatMap(({ name, template }, i): [string, string][] => [
    [`og.blood, one card of ${name}`, `&template=${i}`],
    ...(template.pictures
      ? []
      : [[`og.blood, all cards of ${name}`, `&template=${i}&all`] satisfies [string, string]]),
  ]),
);
await inWorkerd("takumi", 8802, [["Takumi, with finished art", ""]]);

const art: Element = {
  type: "img",
  props: {
    src: `data:image/png;base64,${background.toString("base64")}`,
    width: 1200,
    height: 630,
    style: { position: "absolute", left: 0, top: 0 },
  },
};
const { type, props } = tree(nth(cards, 0), 104);
const node: Element = {
  type,
  props: {
    ...props,
    children: [art, ...[props.children].flat().filter((child) => typeof child === "object")],
  },
};
const list = Object.entries(template.fonts).map(([name, data]) => ({
  name,
  data: Buffer.from(data),
  weight: 400 as const,
  style: "normal" as const,
}));
const times: number[] = [];
for (let i = 0; i < 15; i++) {
  const start = performance.now();
  const image = new Resvg(await satori(node, { width: 1200, height: 630, fonts: list }), {
    font: { loadSystemFonts: false },
  }).render();
  await sharp(image.pixels, { raw: { width: 1200, height: 630, channels: 4 } })
    .jpeg({ quality: 90, chromaSubsampling: "4:4:4" })
    .toBuffer();
  times.push(performance.now() - start);
}
console.log(
  `Satori, resvg and sharp in Node, with finished art: ${median(times).toFixed(0)} ms per card`,
);
