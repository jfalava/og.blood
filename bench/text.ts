// Compares output bytes and warm timings of two builds of the card module: ordinary cards of all six
// check templates, and dense coincident text layers (identical H, alternating H/O, and distinct paths).
//   node bench/text.ts [--baseline <og.wasm>] [--candidate <og.wasm>] [--rounds <n>] [--cards <n>]
// The baseline should be built from origin/main with the corrected renderer. Timing is reported, never
// asserted: there is no CI timing threshold.
// oxlint-disable no-console -- the results go to whoever runs this
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { fonts, templates } from "../check/templates.ts";
import type { Card } from "../check/templates.ts";
import { bake } from "../wasm/bake.mts";
import { load, nth } from "../wasm/draw.mts";
import { reader } from "../wasm/picture.mts";
import type { DrawPictures } from "../wasm/picture.mts";

const root = fileURLToPath(new URL("..", import.meta.url));

interface Options {
  baseline: string;
  candidate: string;
  rounds: number;
  cards: number | undefined;
}

const usage = [
  "Usage: node bench/text.ts [--baseline <og.wasm>] [--candidate <og.wasm>] [--rounds <n>] [--cards <n>]",
  "  --baseline   baseline og.wasm, built from origin/main (default: wasm/og.wasm)",
  "  --candidate  candidate og.wasm to compare (default: wasm/og.wasm)",
  "  --rounds     timed rounds per build (default: 7)",
  "  --cards      ordinary cards per template (default: all)",
].join("\n");

const positive = (name: string, value: string) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`${name} needs a positive whole number`);
  }
  return n;
};

const parseOptions = (): Options => {
  const options: Options = {
    baseline: join(root, "wasm/og.wasm"),
    candidate: join(root, "wasm/og.wasm"),
    rounds: 7,
    cards: undefined,
  };
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--help" || arg === "-h") {
      console.log(usage);
      process.exit(0);
    }
    if (arg !== "--baseline" && arg !== "--candidate" && arg !== "--rounds" && arg !== "--cards") {
      throw new Error(`unknown option ${String(arg)}\n${usage}`);
    }
    const value = args[++i];
    if (value === undefined) {
      throw new Error(`${arg} needs a value\n${usage}`);
    }
    if (arg === "--baseline") {
      options.baseline = value;
    } else if (arg === "--candidate") {
      options.candidate = value;
    } else if (arg === "--rounds") {
      options.rounds = positive(arg, value);
    } else {
      options.cards = positive(arg, value);
    }
  }
  return options;
};

const median = (times: number[]) =>
  nth(
    times.toSorted((a, b) => a - b),
    times.length >> 1,
  );

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const readOrBake = (path: string, make: () => Uint8Array<ArrayBuffer>) => {
  if (existsSync(path)) {
    return new Uint8Array(readFileSync(path));
  }
  console.log(`baking ${path}`);
  const file = make();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, file);
  return file;
};

interface Workload {
  readonly name: string;
  readonly drawKey: string;
  readonly template: Uint8Array<ArrayBuffer>;
  readonly pictures: boolean;
  readonly cards: readonly { readonly card: Card; readonly seed: string }[];
}

// The same fixture as the overlapping-text checks in check/pixels.ts, at the size where the shared
// edges span the card: 128 px bold H and O over white, each text a half-opacity black layer.
const overlapHalf = {
  font: "bold",
  size: 128,
  left: 0,
  top: 0,
  color: "#000000",
  opacity: 0.5,
  spacing: -0.75,
};
// 100 distinct glyphs that Open Sans Bold has outlines for, all letter- or digit-sized so they overlap.
const distinctGlyphs = Array.from(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿ",
).slice(0, 100);
if (distinctGlyphs.length !== 100) {
  throw new Error("bench/text.ts needs 100 distinct glyphs");
}

let overlapTemplateFile: Uint8Array<ArrayBuffer> | undefined;
const overlapTemplate = () => {
  if (overlapTemplateFile) {
    return overlapTemplateFile;
  }
  const texts: Record<string, typeof overlapHalf> = {};
  for (let i = 0; i < 100; i++) {
    texts[`layer${i}`] = overlapHalf;
  }
  overlapTemplateFile = readOrBake(join(root, "out", "bench-text-v1-layers.bin"), () =>
    bake({
      width: 160,
      height: 192,
      art: new Uint8Array(160 * 192 * 4).fill(255),
      fonts: { bold: fonts.bold },
      texts,
    }),
  );
  return overlapTemplateFile;
};

const ordinaryWorkloads = (options: Options): Workload[] =>
  templates.map(({ name, template, cards }) => ({
    name: `ordinary/${name}`,
    drawKey: `ordinary/${name}`,
    template: readOrBake(join(root, "out", `${name}.bin`), () => bake(template)),
    pictures: template.pictures !== undefined,
    cards: cards.slice(0, options.cards ?? cards.length).map((card, i) => ({
      card,
      seed: `example.com/${name}/${i}`,
    })),
  }));

const overlapWorkloads = (): Workload[] => {
  const counts = [2, 10, 100];
  const template = overlapTemplate();
  const modes: { name: string; text: (i: number) => string }[] = [
    { name: "identical-H", text: () => "H" },
    { name: "alternating-HO", text: (i) => (i % 2 === 0 ? "H" : "O") },
    { name: "distinct-paths", text: (i) => nth(distinctGlyphs, i) },
  ];
  return modes.flatMap(({ name, text }) =>
    counts.map((count) => ({
      name: `overlap/${name}/${count}`,
      drawKey: "overlap/layers",
      template,
      pictures: false,
      cards: [
        {
          card: Object.fromEntries(Array.from({ length: count }, (_, i) => [`layer${i}`, text(i)])),
          seed: "example.com/overlap",
        },
      ],
    })),
  );
};

const firstDifference = (a: Uint8Array, b: Uint8Array) => {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    if (a[i] !== b[i]) {
      return i;
    }
  }
  return length;
};

interface Outputs {
  readonly baseBytes: number;
  readonly candBytes: number;
  readonly baseHash: string;
  readonly candHash: string;
  readonly mismatches: number;
  readonly firstMismatch: string | undefined;
}

const compareOutputs = (
  workload: Workload,
  baseDraw: DrawPictures,
  candDraw: DrawPictures,
): Outputs => {
  const baseHash = createHash("sha256");
  const candHash = createHash("sha256");
  let baseBytes = 0;
  let candBytes = 0;
  let mismatches = 0;
  let firstMismatch: string | undefined;
  for (const [i, { card, seed }] of workload.cards.entries()) {
    const base = baseDraw(card, seed);
    const cand = candDraw(card, seed);
    baseBytes += base.length;
    candBytes += cand.length;
    baseHash.update(base);
    candHash.update(cand);
    if (Buffer.compare(base, cand) !== 0) {
      mismatches++;
      if (firstMismatch === undefined) {
        const at = firstDifference(base, cand);
        firstMismatch = `card ${i}, byte ${at} (${base.length} vs ${cand.length} bytes)`;
      }
    }
  }
  return {
    baseBytes,
    candBytes,
    baseHash: baseHash.digest("hex"),
    candHash: candHash.digest("hex"),
    mismatches,
    firstMismatch,
  };
};

const warmup = (
  workload: Workload,
  baseDraw: DrawPictures,
  candDraw: DrawPictures,
  passes: number,
) => {
  for (let pass = 0; pass < passes; pass++) {
    for (const { card, seed } of workload.cards) {
      baseDraw(card, seed);
      candDraw(card, seed);
    }
  }
};

const timePass = (draw: DrawPictures, cards: Workload["cards"], repeats: number) => {
  const start = performance.now();
  for (let i = 0; i < repeats; i++) {
    for (const { card, seed } of cards) {
      draw(card, seed);
    }
  }
  return (performance.now() - start) / (cards.length * repeats);
};

interface Result extends Outputs {
  readonly name: string;
  readonly cards: number;
  readonly baseMs: number;
  readonly candMs: number;
}

const runWorkload = (
  workload: Workload,
  baseDraw: DrawPictures,
  candDraw: DrawPictures,
  rounds: number,
): Result => {
  const outputs = compareOutputs(workload, baseDraw, candDraw);
  // The comparison pass has already drawn every card once.
  warmup(workload, baseDraw, candDraw, workload.cards.length === 1 ? 2 : 1);
  // One-card overlap draws can be under a millisecond. Repeat them enough for each timed sample
  // to cover about 20 ms, using the same repeat count for both builds.
  const repeats =
    workload.cards.length === 1
      ? Math.max(
          1,
          Math.ceil(
            20 /
              Math.max(
                0.01,
                Math.min(
                  timePass(baseDraw, workload.cards, 1),
                  timePass(candDraw, workload.cards, 1),
                ),
              ),
          ),
        )
      : 1;
  const baseTimes: number[] = [];
  const candTimes: number[] = [];
  for (let round = 0; round < rounds; round++) {
    const order =
      round % 2 === 0
        ? [
            { base: true, draw: baseDraw },
            { base: false, draw: candDraw },
          ]
        : [
            { base: false, draw: candDraw },
            { base: true, draw: baseDraw },
          ];
    for (const { base, draw } of order) {
      const ms = timePass(draw, workload.cards, repeats);
      if (base) {
        baseTimes.push(ms);
      } else {
        candTimes.push(ms);
      }
    }
  }
  return {
    name: workload.name,
    cards: workload.cards.length,
    ...outputs,
    baseMs: median(baseTimes),
    candMs: median(candTimes),
  };
};

const options = parseOptions();
const baselineBytes = readFileSync(options.baseline);
const candidateBytes = readFileSync(options.candidate);
console.log(`baseline  ${options.baseline} sha256 ${digest(baselineBytes)}`);
console.log(`candidate ${options.candidate} sha256 ${digest(candidateBytes)}`);
console.log(
  `rounds ${options.rounds}, ordinary cards per template ${options.cards ?? "all"}, timing only (no threshold)`,
);

const baselineModule = new WebAssembly.Module(baselineBytes);
const candidateModule = new WebAssembly.Module(candidateBytes);
const pictureModule = new WebAssembly.Module(readFileSync(join(root, "wasm", "picture.wasm")));

const drawsFor = (module: WebAssembly.Module) => {
  const draws = new Map<string, DrawPictures>();
  return (workload: Workload) => {
    let draw = draws.get(workload.drawKey);
    if (!draw) {
      draw = load(module, workload.template, workload.pictures ? reader(pictureModule) : undefined);
      draws.set(workload.drawKey, draw);
    }
    return draw;
  };
};

const baseDrawFor = drawsFor(baselineModule);
const candDrawFor = drawsFor(candidateModule);
const workloads = [...ordinaryWorkloads(options), ...overlapWorkloads()];
const results = workloads.map((workload) =>
  runWorkload(workload, baseDrawFor(workload), candDrawFor(workload), options.rounds),
);

for (const result of results) {
  const ratio = result.candMs / result.baseMs;
  const delta = (ratio - 1) * 100;
  const cards = `${result.cards} card${result.cards === 1 ? "" : "s"}`;
  const state = result.mismatches === 0 ? "identical" : `${result.mismatches} mismatched card(s)`;
  console.log(
    `${result.name.padEnd(30)} ${state.padEnd(22)} ${result.baseBytes} bytes, sha256 ${result.baseHash}`,
  );
  console.log(
    `  baseline ${result.baseMs.toFixed(2)} ms, candidate ${result.candMs.toFixed(2)} ms, candidate/baseline ${ratio.toFixed(2)}x (${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%) for ${cards}`,
  );
  if (result.mismatches > 0) {
    console.log(
      `  candidate ${result.candBytes} bytes, sha256 ${result.candHash}; first difference: ${result.firstMismatch ?? "unknown"}`,
    );
  }
}

const mismatched = results.filter((result) => result.mismatches > 0);
console.log(
  `\noutputs: ${results.length - mismatched.length}/${results.length} workloads byte-identical; timing has no threshold.`,
);
if (mismatched.length > 0) {
  process.exit(1);
}
