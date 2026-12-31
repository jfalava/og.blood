// The templates that every check uses, with their cards. Between them they have each kind of block, side and alignment, sizes that are and
// aren't whole blocks, a mesh in one part, everywhere and nowhere, pictures, and an overlay. `satori` is the same layout for Satori, written by hand.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";
import type { Template } from "../wasm/bake.mts";
import { nth } from "../wasm/draw.mts";

/** The texts of a card, and the files of its pictures. */
export type Card = Record<string, string | Uint8Array<ArrayBuffer>>;

export type Style = Record<string, string | number | undefined>;

/** An element for Satori, as React has them. */
export interface Element {
  readonly type: string;
  readonly props: {
    readonly style?: Style;
    readonly src?: string;
    readonly width?: number;
    readonly height?: number;
    readonly children?: string | Element | (Element | undefined)[];
  };
}

export interface Case {
  readonly name: string;
  readonly template: Template;
  readonly cards: Card[];
  readonly satori: (card: Card, size?: number) => Element;
}

const require = createRequire(import.meta.url);
const font = (name: string) => readFileSync(require.resolve(`@expo-google-fonts/${name}.ttf`));
export const fonts = {
  text: font("open-sans/400Regular/OpenSans_400Regular"),
  bold: font("open-sans/700Bold/OpenSans_700Bold"),
  serif: font("playfair-display/700Bold/PlayfairDisplay_700Bold"),
};
/** One draws ideographs as in Japanese, and the other as in Chinese. */
const eastern = {
  ja: font("dotgothic16/400Regular/DotGothic16_400Regular"),
  zh: font("zcool-xiaowei/400Regular/ZCOOLXiaoWei_400Regular"),
};

const svg = (width: number, height: number, content: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${content}</svg>`;
const pixels = (source: string) =>
  new Uint8Array(new Resvg(source, { font: { loadSystemFonts: false } }).render().pixels);
/** Art from a function that takes the color to put where the mesh is. */
const art = (width: number, height: number, content: (mesh: string) => string) => ({
  black: pixels(svg(width, height, content("#000"))),
  white: pixels(svg(width, height, content("#fff"))),
});
const grain = (width: number, height: number, opacity: number) =>
  `<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2"/><feColorMatrix type="saturate" values="0"/></filter><rect width="${width}" height="${height}" filter="url(#grain)" opacity="${opacity}"/>`;

const box = (style: Style, children: string | (Element | undefined)[]): Element => ({
  type: "div",
  props: { style: { display: "flex", ...style }, children },
});
/** What check/layout.ts calls a font for Satori where it comes after another one. */
export const after = (name: string, first: string) => `${name} after ${first}`;
export const familyOf = (font: string | string[]) => {
  const [first = "", ...others] = [font].flat();
  return [first, ...others.map((name) => after(name, first))].join();
};
export const textOf = ({ texts }: Template, name: string) => {
  const text = texts[name];
  if (!text) {
    throw new Error(`no text named ${name}`);
  }
  return text;
};
/** A text for Satori with the look that the template has for it. */
const text = (template: Template, card: Card, name: string, sized?: number) => {
  const words = card[name];
  if (!words || typeof words !== "string") {
    return undefined;
  }
  const {
    font,
    size,
    spacing = 0,
    leading,
    color,
    opacity = 1,
    lines,
    width,
    align = "left",
  } = textOf(template, name);
  const style = {
    fontFamily: familyOf(font),
    fontSize: sized ?? nth([size].flat(), 0),
    letterSpacing: `${spacing}em`,
    color,
    opacity,
    ...(leading && { lineHeight: leading }),
  };
  return lines
    ? {
        type: "div",
        props: {
          style: { ...style, display: "block", width, textAlign: align, lineClamp: lines },
          children: words,
        },
      }
    : box({ ...style, whiteSpace: "nowrap", flexShrink: 0 }, words);
};

const story: Template = {
  width: 1200,
  height: 630,
  art: art(
    1200,
    630,
    (mesh) =>
      `<rect width="1200" height="630" fill="${mesh}"/>${grain(1200, 630, 0.12)}<path d="M0 0H790L730 630H0Z" fill="#f4f7f5"/><rect x="72" y="560" width="96" height="6" fill="#c2412d"/>`,
  ),
  mesh: {
    x: 720,
    y: 0,
    width: 480,
    height: 630,
    background: "#0b2530",
    colors: ["#1f6f78", "#c2412d", "#0b2530", "#d9a441"],
    circles: 6,
    radius: [120, 200],
    opacity: [0.5, 0.4],
    blur: 48,
  },
  fonts,
  texts: {
    // The title comes after both texts it is next to, whatever the order here.
    title: {
      font: "serif",
      size: [104, 88, 72, 60, 48, 40],
      spacing: -0.02,
      leading: 1.05,
      color: "#12262b",
      lines: 3,
      slack: 24,
      left: 72,
      top: { next: "kicker", gap: 20 },
      bottom: { next: "summary", gap: 24 },
      width: 600,
      vertical: "center",
    },
    kicker: {
      font: "bold",
      size: 20,
      spacing: 0.08,
      leading: 1.3,
      color: "#c2412d",
      lines: 1,
      left: 72,
      top: 60,
      width: 600,
    },
    summary: {
      font: "text",
      size: 26,
      leading: 1.4,
      color: "#3d5357",
      lines: 2,
      left: 72,
      bottom: 536,
      width: 600,
    },
    author: { font: "bold", size: 28, color: "#ffffff", left: 840, bottom: 570 },
    role: {
      font: "text",
      size: 28,
      color: "#ffffff",
      opacity: 0.75,
      left: { next: "author", gap: 10 },
      bottom: 570,
    },
  },
};
const quote: Template = {
  width: 900,
  height: 500,
  art: art(
    900,
    500,
    (mesh) =>
      `<rect width="900" height="500" fill="${mesh}"/><rect width="900" height="500" fill="#000" opacity="0.25"/><rect x="20.5" y="20.5" width="859" height="459" fill="none" stroke="#ffe9c7" opacity="0.6"/>`,
  ),
  mesh: {
    x: 0,
    y: 0,
    width: 900,
    height: 500,
    background: "#2a1743",
    colors: ["#7b2d8b", "#e0567a", "#2a1743", "#3556b8"],
    circles: 9,
    radius: [80, 160],
    opacity: [0.4, 0.5],
    blur: 40,
  },
  fonts,
  texts: {
    words: {
      font: "serif",
      size: 44,
      leading: 1.25,
      color: "#ffffff",
      lines: 4,
      left: 90,
      top: 90,
      width: 720,
      align: "center",
    },
    source: {
      font: "text",
      size: 22,
      spacing: 0.02,
      color: "#ffe9c7",
      lines: 1,
      left: 90,
      top: { next: "words", gap: 26 },
      width: 720,
      align: "center",
    },
  },
};
const event: Template = {
  width: 1601,
  height: 839,
  art: pixels(
    svg(
      1601,
      839,
      `<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#0a1a3f"/><stop offset="1" stop-color="#f0734a"/></linearGradient><rect width="1601" height="839" fill="url(#sky)"/><circle cx="1200" cy="640" r="180" fill="#ffd98a"/><path d="M0 700 400 560 800 720 1200 610 1601 740V839H0Z" fill="#101526"/>`,
    ),
  ),
  fonts,
  texts: {
    date: {
      font: "bold",
      size: 40,
      spacing: 0.03,
      color: "#ffd98a",
      lines: 1,
      left: 900,
      top: 70,
      width: 621,
      align: "right",
    },
    title: {
      font: "bold",
      size: [120, 96, 72],
      leading: 1.1,
      color: "#ffffff",
      lines: 2,
      left: 80,
      bottom: 520,
      width: 1441,
    },
    place: {
      font: "text",
      size: 34,
      color: "#d7def5",
      lines: 1,
      left: 80,
      bottom: { next: "title", gap: 18 },
      width: 1441,
    },
    notes: {
      font: "text",
      size: 30,
      leading: 1.5,
      color: "#ffffff",
      opacity: 0.9,
      lines: 5,
      left: 80,
      top: { next: "title", gap: 30 },
      width: 900,
    },
  },
};
const profile: Template = {
  width: 1000,
  height: 540,
  art: art(
    1000,
    540,
    (mesh) =>
      `<rect width="1000" height="540" fill="#fbf7ee"/><rect y="150" width="640" height="240" fill="${mesh}"/>`,
  ),
  mesh: {
    x: 0,
    y: 150,
    width: 640,
    height: 240,
    background: "#1d3b53",
    colors: ["#2f7f8f", "#e3a857", "#1d3b53"],
    circles: 7,
    radius: [60, 90],
    opacity: [0.5, 0.4],
    blur: 32,
  },
  fonts,
  texts: {
    name: { font: "bold", size: 36, color: "#ffffff", left: { next: "avatar", gap: 24 }, top: 200 },
    role: {
      font: "text",
      size: 24,
      color: "#dbe7ee",
      left: { next: "avatar", gap: 24 },
      top: { next: "name", gap: 6 },
    },
    about: {
      font: "text",
      size: 22,
      leading: 1.4,
      color: "#33404a",
      lines: 3,
      left: 60,
      top: 410,
      width: 540,
    },
    credit: { font: "text", size: 16, color: "#fffffe", left: 660, bottom: 525 },
  },
  // One goes over the right side of the card, one is round and over both that and a mesh, and one keeps its shape.
  pictures: {
    photo: { left: 640, top: 0, width: 380, height: 540 },
    avatar: { left: 570, top: 180, width: 140, height: 140, radius: 70 },
    logo: { left: 60, bottom: 110, width: 150, height: 60, fit: "contain" },
  },
};
const article: Template = {
  width: 1200,
  height: 630,
  art: pixels(
    svg(
      1200,
      630,
      `<rect width="1200" height="630" fill="#f3efe6"/><rect x="900" width="300" height="630" fill="#20303c"/>`,
    ),
  ),
  fonts: { ...fonts, ...eastern },
  texts: {
    title: {
      font: ["serif", "ja"],
      size: [100, 84, 68, 52, 40],
      leading: 1.2,
      color: "#1b1924",
      lines: 3,
      left: 64,
      top: 60,
      width: 760,
    },
    chinese: {
      font: ["serif", "zh"],
      size: 44,
      leading: 1.3,
      color: "#20303c",
      lines: 2,
      left: 64,
      top: { next: "title", gap: 20 },
      width: 760,
    },
    summary: {
      font: ["text", "ja", "zh"],
      size: 26,
      spacing: 0.02,
      leading: 1.5,
      color: "#51606b",
      lines: 3,
      left: 64,
      top: { next: "chinese", gap: 20 },
      width: 760,
    },
    address: { font: ["bold", "ja"], size: 20, color: "#8a8f94", left: 64, bottom: 600 },
  },
};
/** RGBA pixels whose colors aren't multiplied by their opacity, which is how Resvg has them. */
const straight = (source: string) =>
  sharp(new Resvg(source, { font: { loadSystemFonts: false } }).render().asPng())
    .ensureAlpha()
    .raw()
    .toBuffer();
// The overlay gives a photo a wavy side and a shade, and reaches over the mesh, still art, and pictures that aren't there on every card.
const gallery: Template = {
  width: 1200,
  height: 630,
  art: art(
    1200,
    630,
    (mesh) =>
      `<rect width="1200" height="630" fill="#fdfcf9"/><rect x="690" width="510" height="630" fill="#1c1c1c"/><rect x="40" y="470" width="600" height="120" fill="${mesh}"/>`,
  ),
  mesh: {
    x: 40,
    y: 470,
    width: 600,
    height: 120,
    background: "#234a3f",
    colors: ["#d98e5f", "#4f8f7b"],
    circles: 6,
    radius: [50, 60],
    opacity: [0.5, 0.4],
    blur: 24,
  },
  overlay: await straight(
    svg(
      1200,
      630,
      `<linearGradient id="shade" x2="0" y2="1"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.62"/></linearGradient><rect x="690" width="510" height="630" fill="url(#shade)"/><path d="M680 0H704${"q-22 15 0 30t0 30".repeat(11)}H680Z" fill="#fdfcf9"/><circle cx="1130" cy="70" r="34" fill="#2040ff" opacity="0.8"/><rect x="33" y="443" width="190" height="99" fill="#c2412d" opacity="0.5"/>`,
    ),
  ),
  fonts,
  texts: {
    title: { font: "serif", size: 64, color: "#171717", lines: 2, left: 64, top: 60, width: 580 },
    date: { font: "bold", size: 22, color: "#ffffff", left: 770, bottom: 590 },
  },
  pictures: {
    // Past the right side. At this size sharp doesn't have to round where it cuts.
    photo: { left: 690, top: 0, width: 532, height: 630 },
    hidden: { left: 64, top: 250, width: 270, height: 180, blur: 24 },
    cells: { left: 350, top: 250, width: 290, height: 180, pixelate: 11 },
  },
};
const drawing = (width: number, height: number, content: string) =>
  sharp(new Resvg(svg(width, height, content)).render().asPng());
const [scene, face, sign] = [
  drawing(
    760,
    1080,
    `<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#7fb4d8"/><stop offset="1" stop-color="#f6dcb4"/></linearGradient><rect width="760" height="1080" fill="url(#sky)"/><path d="M0 700 260 420 470 660 610 520 760 690V1080H0Z" fill="#41606b"/><path d="M0 860C200 780 420 960 760 820V1080H0Z" fill="#23383d"/>${grain(760, 1080, 0.15)}`,
  ),
  drawing(
    420,
    280,
    `<rect width="420" height="280" fill="#d9c3a5"/><circle cx="210" cy="120" r="62" fill="#7a4a32"/><path d="M90 280C100 190 320 190 330 280Z" fill="#a23b2e"/><circle cx="188" cy="112" r="7" fill="#fff"/><circle cx="232" cy="112" r="7" fill="#fff"/>`,
  ),
  drawing(
    200,
    200,
    `<circle cx="100" cy="100" r="96" fill="#c2412d" opacity="0.85"/><path d="M60 140 100 50 140 140Z" fill="#fff"/>`,
  ),
];
const pictures: Card[] = [
  {
    photo: await scene.clone().jpeg({ quality: 92 }).toBuffer(),
    avatar: await face.clone().png().toBuffer(),
    logo: await sign.clone().png().toBuffer(),
  },
  {
    photo: await scene.clone().webp({ quality: 92 }).toBuffer(),
    avatar: await face.clone().jpeg({ quality: 92 }).toBuffer(),
    logo: await sign.clone().webp({ lossless: true }).toBuffer(),
  },
  { avatar: await face.clone().webp({ quality: 92 }).toBuffer() },
  { photo: await scene.clone().png().toBuffer(), logo: await sign.clone().gif().toBuffer() },
  {},
];

const words =
  "It was a bright cold day in April, and the clocks were striking thirteen. AV To We Type-safe fi/fl don't (stop) — ever: 1,234.5 % Ångström".split(
    " ",
  );
let state = 7;
const random = (n: number) => {
  state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
  return Math.floor((state / 2 ** 32) * n);
};
const sentence = (n: number) =>
  Array.from({ length: n }, () => nth(words, random(words.length))).join(" ");
/** Phrases that lines can break within, for others with spaces between some of them. Each font has all characters of its own. */
const japanese =
  "潮が残して いったもの、 「海辺の 三つの冬」。 ゲーム キャラクター、 ちょっと 待って！？ （第3回） ＡＢＣ１２３ Type-safe AV fi/fl Ångström 2026年".split(
    " ",
  );
const chinese =
  "设定 资料集： 《画廊》 角色， 然后走了。 潮水留下的东西 “三个冬天”、 （第3卷） Type-safe AV fi/fl 2026年 你好！".split(
    " ",
  );
const mixed = (n: number, phrases: string[]) =>
  Array.from({ length: n }, () => nth(phrases, random(phrases.length)) + (random(5) ? "" : " "))
    .join("")
    .trim();
const many = (count: number, first: Card[], card: (i: number) => Card) => [
  ...first,
  ...Array.from({ length: count }, (_, i) => card(i)),
];

/**
 * Each with a name, the template, its cards and what Satori draws for a card, with empty boxes for pictures. Where a text has many sizes, `size` is the one it gets.
 * Centered and right-aligned texts here are never cut: Satori then aligns the line as if it weren't, which leaves the ellipsis off its place.
 */
export const templates: Case[] = [
  {
    name: "story",
    template: story,
    cards: many(
      60,
      [
        {
          kicker: "Field notes",
          title: "What the tide left behind",
          summary:
            "Three winters on a beach that moves a little further inland every year, and the people who count it.",
          author: "Ana Ruiz",
          role: "Editor",
        },
        {
          kicker: "НОВОСТИ",
          title: "Привет, мир",
          summary:
            "Съешь же ещё этих мягких французских булок, да выпей чаю. Ξεσκεπάζω την ψυχοφθόρα βδελυγμία.",
          author: "Ελένη",
        },
        {
          kicker:
            "A kicker that is far too long to fit on the one line that it has to be on, so it is cut",
          title: "Donaudampfschifffahrtsgesellschaftskapitän",
          summary:
            "https://example.com/a/very/long/address/without/any/spaces/that/has/to/break/somewhere/near/a/slash",
          role: "Alone",
        },
        { kicker: "Only this" },
      ],
      (i) => ({
        kicker: sentence(1 + (i % 9)),
        title: sentence(1 + (i % 22)),
        summary: i % 5 ? sentence(1 + random(34)) : "",
        author: sentence(1),
        role: i % 3 ? sentence(1) : "",
      }),
    ),
    satori: (card, size) =>
      box({ width: 1200, height: 630, position: "relative" }, [
        box(
          {
            position: "absolute",
            left: 72,
            top: 60,
            bottom: 630 - 536,
            width: 600,
            flexDirection: "column",
          },
          [
            text(story, card, "kicker"),
            box(
              {
                flexGrow: 1,
                alignItems: "center",
                marginTop: card.kicker ? 20 : 0,
                marginBottom: card.summary ? 24 : 0,
              },
              [text(story, card, "title", size)],
            ),
            text(story, card, "summary"),
          ],
        ),
        box({ position: "absolute", left: 840, bottom: 60, gap: 10 }, [
          text(story, card, "author"),
          text(story, card, "role"),
        ]),
      ]),
  },
  {
    name: "quote",
    template: quote,
    cards: many(
      30,
      [
        {
          words: "“We shape our tools, and thereafter our tools shape us.”",
          source: "John Culkin",
        },
      ],
      (i) => ({ words: sentence(1 + (i % 16)), source: sentence(1 + (i % 7)) }),
    ),
    satori: (card) =>
      box({ width: 900, height: 500, position: "relative" }, [
        box(
          { position: "absolute", left: 90, top: 90, width: 720, flexDirection: "column", gap: 26 },
          [text(quote, card, "words"), text(quote, card, "source")],
        ),
      ]),
  },
  {
    name: "event",
    template: event,
    cards: many(
      30,
      [
        {
          date: "12 March, 19:00",
          title: "An evening of short films",
          place: "Harbour Hall, Room 2",
          notes:
            "Doors open at six. Bring a cushion, as the benches are as old as the building. There is soup.",
        },
      ],
      (i) => ({
        date: sentence(1 + (i % 4)),
        title: sentence(1 + (i % 16)),
        place: i % 4 ? sentence(1 + (i % 10)) : "",
        notes: i % 6 ? sentence(1 + i * 2) : "",
      }),
    ),
    satori: (card, size) =>
      box({ width: 1601, height: 839, position: "relative" }, [
        box({ position: "absolute", left: 900, top: 70 }, [text(event, card, "date")]),
        box(
          { position: "absolute", left: 80, bottom: 839 - 520, flexDirection: "column", gap: 18 },
          [text(event, card, "place"), text(event, card, "title", size)],
        ),
        box({ position: "absolute", left: 80, top: 520 + 30 }, [text(event, card, "notes")]),
      ]),
  },
  {
    name: "profile",
    template: profile,
    cards: many(
      20,
      [
        {
          ...pictures[0],
          name: "Ana Ruiz",
          role: "Editor",
          about:
            "Three winters on a beach that moves a little further inland every year, and the people who count it.",
          credit: "Photo: Leo Brandt",
        },
      ],
      (i) => ({
        ...pictures[(i + 1) % pictures.length],
        name: sentence(1 + (i % 3)),
        role: i % 4 ? sentence(1 + (i % 4)) : "",
        about: sentence(1 + i * 2),
        credit: i % 3 ? sentence(2) : "",
      }),
    ),
    satori: (card) =>
      box({ width: 1000, height: 540, position: "relative" }, [
        box({ position: "absolute", left: 570, top: 200 }, [
          card["avatar"] ? box({ width: 140, marginRight: 24, flexShrink: 0 }, "") : undefined,
          box({ flexDirection: "column", gap: 6 }, [
            text(profile, card, "name"),
            text(profile, card, "role"),
          ]),
        ]),
        box({ position: "absolute", left: 60, top: 410 }, [text(profile, card, "about")]),
        box({ position: "absolute", left: 660, bottom: 15 }, [text(profile, card, "credit")]),
      ]),
  },
  {
    name: "article",
    template: article,
    cards: many(
      40,
      [
        {
          title: "潮が残していったもの",
          chinese: "潮水留下的东西：海边的三个冬天",
          summary:
            "毎年少しずつ内陸へ動いていく浜辺で過ごした三つの冬と、それを数える人たち。Three winters on a beach.",
          address: "example.com/浜辺",
        },
        {
          title: "Satuyaの「リファレンス」ガイド",
          chinese: "角色设定资料集，第3卷！",
          summary: "ゲームのキャラクター設定資料集。",
        },
      ],
      (i) => ({
        title: mixed(1 + (i % 14), japanese),
        chinese: i % 4 ? mixed(1 + (i % 11), chinese) : "",
        summary: i % 5 ? mixed(1 + random(24), [...japanese, ...chinese]) : "",
        address: `example.com/${mixed(1, japanese)}`,
      }),
    ),
    satori: (card, size) =>
      box({ width: 1200, height: 630, position: "relative" }, [
        // Both gaps touch the Chinese text, so neither applies when it is absent.
        box(
          {
            position: "absolute",
            left: 64,
            top: 60,
            flexDirection: "column",
            gap: card.chinese ? 20 : 0,
          },
          [
            text(article, card, "title", size),
            text(article, card, "chinese"),
            text(article, card, "summary"),
          ],
        ),
        box({ position: "absolute", left: 64, bottom: 30 }, [text(article, card, "address")]),
      ]),
  },
  {
    name: "gallery",
    template: gallery,
    cards: many(6, [], (i) => ({
      ...(i % 3 < 2 && { photo: nth(pictures, i % 2)["photo"] ?? "" }),
      ...(i % 2 === 0 && { hidden: nth(pictures, i % 3)["avatar"] ?? "" }),
      ...(i % 4 < 3 && { cells: nth(pictures, 1 - (i % 2))["photo"] ?? "" }),
      title: sentence(1 + i * 2),
      date: i % 3 ? "Dec 27, 2026" : "",
    })),
    satori: (card) =>
      box({ width: 1200, height: 630, position: "relative" }, [
        box({ position: "absolute", left: 64, top: 60 }, [text(gallery, card, "title")]),
        box({ position: "absolute", left: 770, bottom: 40 }, [text(gallery, card, "date")]),
      ]),
  },
];
