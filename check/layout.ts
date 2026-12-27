// Compares where every glyph goes with what Satori draws for the same layout, by the points of all outlines.
//   node check/layout.ts
// oxlint-disable no-console -- the results go to whoever runs this
import satori from "satori";
import { nth } from "../wasm/draw.mts";
import type { Template } from "../wasm/bake.mts";
import { outliner } from "./outlines.ts";
import type { Segment } from "./outlines.ts";
import { templates, textOf } from "./templates.ts";
import type { Element, Style } from "./templates.ts";

const fontsOf = ({ fonts }: Template) =>
  Object.entries(fonts).map(([name, data]) => ({
    name,
    data: Buffer.from(data),
    weight: 400 as const,
    style: "normal" as const,
  }));

/** The first of a text's sizes at which it fits, from sizes that Satori measures. */
const sizeOf = async (template: Template, name: string, words: string) => {
  const text = textOf(template, name);
  const { font, spacing = 0, leading = 0, lines = 0, width = 0, slack = 0 } = text;
  const sizes = [text.size].flat();
  if (!words) {
    return nth(sizes, 0);
  }
  const measure = async (text: string, style: Style, width: number) => {
    let found = { width: 0, height: 0 };
    const node = {
      type: "div",
      props: {
        style: { fontFamily: font, letterSpacing: `${spacing}em`, lineHeight: leading, ...style },
        children: text,
      },
    };
    const all: Element = {
      type: "div",
      props: { style: { display: "flex", width }, children: node },
    };
    await satori(all, {
      width,
      fonts: fontsOf(template),
      embedFont: false,
      onNodeDetected: (box) => {
        if (box.textContent === text && box.height >= found.height) {
          found = box;
        }
      },
    });
    return found;
  };
  let widest = 0;
  for (const word of words.split(" ")) {
    widest = Math.max(
      widest,
      (await measure(word, { fontSize: 100, whiteSpace: "nowrap", flexShrink: 0 }, 9999)).width /
        100,
    );
  }
  for (const s of sizes) {
    if (widest * s > width - slack) {
      continue;
    }
    const { height } = await measure(words, { fontSize: s, display: "block", width }, width);
    if (Math.round(height / (s * leading)) <= lines) {
      return s;
    }
  }
  return nth(sizes, sizes.length - 1);
};

/** The outlines of each text in Satori's SVG, by its color and opacity. */
const read = (svg: string, { texts }: Template) => {
  const names = new Map(
    Object.entries(texts).map(([name, { color, opacity = 1 }]) => [`${color}/${opacity}`, name]),
  );
  const found = new Map(Object.keys(texts).map((name): [string, Segment[]] => [name, []]));
  for (const [, attributes = ""] of svg.matchAll(/<path ([^>]*?)\/?>/gu)) {
    const get = (name: string) => new RegExp(`(?:^| )${name}="([^"]*)"`, "u").exec(attributes)?.[1];
    const look = `${get("fill")}/${get("fill-opacity") ?? get("opacity") ?? 1}`;
    const list = found.get(names.get(look) ?? "");
    if (!list) {
      continue;
    }
    for (const [, kind = "", numbers = ""] of (get("d") ?? "").matchAll(/([MLQZ])([^MLQZ]*)/gu)) {
      if (kind !== "Z") {
        list.push([
          ["M", "L", "Q"].indexOf(kind),
          ...(numbers.match(/-?[\d.]+/gu) ?? []).map(Number),
        ]);
      }
    }
  }
  return found;
};

/** Satori adds lines to where a curve already ended, and leaves out some that its rounding makes this short. */
const tiny = (segments: Segment[], i: number) => {
  const [segment, before] = [segments[i], segments[i - 1]];
  return (
    segment?.[0] === 1 &&
    before !== undefined &&
    Math.hypot(
      nth(segment, 1) - nth(before, before.length - 2),
      nth(segment, 2) - nth(before, before.length - 1),
    ) < 0.16
  );
};

/** How far apart two outlines are at most, in px. */
const apart = (ours: Segment[], theirs: Segment[]) => {
  let [most, i, j] = [0, 0, 0];
  while (i < ours.length || j < theirs.length) {
    const [mine, other] = [ours[i], theirs[j]];
    const far =
      mine && other && mine[0] === other[0]
        ? Math.max(...mine.map((value, k) => Math.abs(value - nth(other, k))))
        : Infinity;
    if (far > 0.0502 && tiny(theirs, j)) {
      j++;
    } else if (far > 0.0502 && tiny(ours, i)) {
      i++;
    } else {
      if (far === Infinity) {
        return far;
      }
      most = Math.max(most, far);
      i++;
      j++;
    }
  }
  return most;
};

let [worst, failed, contours, total] = [0, 0, 0, 0];
for (const { name, template, cards, satori: tree } of templates) {
  const outlines = outliner(name);
  const sized = Object.keys(template.texts).find((text) =>
    Array.isArray(template.texts[text]?.size),
  );
  for (const card of cards) {
    const size =
      sized === undefined
        ? undefined
        : await sizeOf(template, sized, card[sized]?.toString() ?? "");
    const svg = await satori(tree(card, size), {
      width: template.width,
      height: template.height,
      fonts: fontsOf(template),
    });
    const [want, got] = [read(svg, template), outlines(card)];
    const wrong: string[] = [];
    for (const [text, theirs] of want) {
      const ours = got.get(text) ?? [];
      contours += ours.filter(([kind]) => kind === 0).length;
      const off = apart(ours, theirs);
      if (off < Infinity) {
        worst = Math.max(worst, off);
      }
      if (off > 0.0502) {
        wrong.push(
          `${text} is off by ${off.toFixed(3)} px; it starts ${ours[0]?.map((v) => +v.toFixed(2)).join()}, want ${theirs[0]?.join()}`,
        );
      }
    }
    total++;
    if (wrong.length > 0) {
      failed++;
      console.log(`${name} ${JSON.stringify(card)}\n  ${wrong.join("\n  ")}`);
    }
  }
}
console.log(
  `${total - failed} of ${total} cards are the same as Satori's, ${contours} contours. The furthest point is ${worst.toFixed(3)} px off, and Satori rounds to 0.1 px.`,
);
process.exit(failed > 0 ? 1 : 0);
