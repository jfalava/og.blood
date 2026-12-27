// The templates that every check uses, with their cards. Between them they have each kind of block, side and alignment, sizes that are and
// aren't whole blocks, a mesh in one part, everywhere and nowhere. `satori` is the same layout for Satori, written by hand.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Resvg } = require("@resvg/resvg-js");
const font = (name) => readFileSync(require.resolve(`@expo-google-fonts/${name}.ttf`));
export const fonts = {
  text: font("open-sans/400Regular/OpenSans_400Regular"),
  bold: font("open-sans/700Bold/OpenSans_700Bold"),
  serif: font("playfair-display/700Bold/PlayfairDisplay_700Bold"),
};

const svg = (width, height, content) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${content}</svg>`;
const pixels = (source) => new Uint8Array(new Resvg(source, { font: { loadSystemFonts: false } }).render().pixels);
/** Art from a function that takes the color to put where the mesh is. */
const art = (width, height, content) => ({ black: pixels(svg(width, height, content("#000"))), white: pixels(svg(width, height, content("#fff"))) });
const grain = (width, height, opacity) =>
  `<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2"/><feColorMatrix type="saturate" values="0"/></filter><rect width="${width}" height="${height}" filter="url(#grain)" opacity="${opacity}"/>`;

const box = (style, children) => ({ type: "div", props: { style: { display: "flex", ...style }, children } });
/** A text for Satori with the look that the template has for it. */
const text = ({ texts }, card, name, size = texts[name].size) => {
  const { font, spacing = 0, leading, color, opacity = 1, lines, width, align = "left" } = texts[name];
  const style = { fontFamily: font, fontSize: size, letterSpacing: `${spacing}em`, color, opacity, ...(leading && { lineHeight: leading }) };
  if (!card[name]) return undefined;
  return lines ? { type: "div", props: { style: { ...style, display: "block", width, textAlign: align, lineClamp: lines }, children: card[name] } } : box({ ...style, whiteSpace: "nowrap", flexShrink: 0 }, card[name]);
};

const story = {
  width: 1200,
  height: 630,
  art: art(1200, 630, (mesh) => `<rect width="1200" height="630" fill="${mesh}"/>${grain(1200, 630, 0.12)}<path d="M0 0H790L730 630H0Z" fill="#f4f7f5"/><rect x="72" y="560" width="96" height="6" fill="#c2412d"/>`),
  mesh: { x: 720, y: 0, width: 480, height: 630, background: "#0b2530", colors: ["#1f6f78", "#c2412d", "#0b2530", "#d9a441"], circles: 6, radius: [120, 200], opacity: [0.5, 0.4], blur: 48 },
  fonts,
  texts: {
    // The title comes after both texts it is next to, whatever the order here.
    title: { font: "serif", size: [104, 88, 72, 60, 48, 40], spacing: -0.02, leading: 1.05, color: "#12262b", lines: 3, slack: 24, left: 72, top: { next: "kicker", gap: 20 }, bottom: { next: "summary", gap: 24 }, width: 600, vertical: "center" },
    kicker: { font: "bold", size: 20, spacing: 0.08, leading: 1.3, color: "#c2412d", lines: 1, left: 72, top: 60, width: 600 },
    summary: { font: "text", size: 26, leading: 1.4, color: "#3d5357", lines: 2, left: 72, bottom: 536, width: 600 },
    author: { font: "bold", size: 28, color: "#ffffff", left: 840, bottom: 570 },
    role: { font: "text", size: 28, color: "#ffffff", opacity: 0.75, left: { next: "author", gap: 10 }, bottom: 570 },
  },
};
const quote = {
  width: 900,
  height: 500,
  art: art(900, 500, (mesh) => `<rect width="900" height="500" fill="${mesh}"/><rect width="900" height="500" fill="#000" opacity="0.25"/><rect x="20.5" y="20.5" width="859" height="459" fill="none" stroke="#ffe9c7" opacity="0.6"/>`),
  mesh: { x: 0, y: 0, width: 900, height: 500, background: "#2a1743", colors: ["#7b2d8b", "#e0567a", "#2a1743", "#3556b8"], circles: 9, radius: [80, 160], opacity: [0.4, 0.5], blur: 40 },
  fonts,
  texts: {
    words: { font: "serif", size: 44, leading: 1.25, color: "#ffffff", lines: 4, left: 90, top: 90, width: 720, align: "center" },
    source: { font: "text", size: 22, spacing: 0.02, color: "#ffe9c7", lines: 1, left: 90, top: { next: "words", gap: 26 }, width: 720, align: "center" },
  },
};
const event = {
  width: 1601,
  height: 839,
  art: pixels(svg(1601, 839, `<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#0a1a3f"/><stop offset="1" stop-color="#f0734a"/></linearGradient><rect width="1601" height="839" fill="url(#sky)"/><circle cx="1200" cy="640" r="180" fill="#ffd98a"/><path d="M0 700 400 560 800 720 1200 610 1601 740V839H0Z" fill="#101526"/>`)),
  fonts,
  texts: {
    date: { font: "bold", size: 40, spacing: 0.03, color: "#ffd98a", lines: 1, left: 900, top: 70, width: 621, align: "right" },
    title: { font: "bold", size: [120, 96, 72], leading: 1.1, color: "#ffffff", lines: 2, left: 80, bottom: 520, width: 1441 },
    place: { font: "text", size: 34, color: "#d7def5", lines: 1, left: 80, bottom: { next: "title", gap: 18 }, width: 1441 },
    notes: { font: "text", size: 30, leading: 1.5, color: "#ffffff", opacity: 0.9, lines: 5, left: 80, top: { next: "title", gap: 30 }, width: 900 },
  },
};

const words = "It was a bright cold day in April, and the clocks were striking thirteen. AV To We Type-safe fi/fl don't (stop) — ever: 1,234.5 % Ångström".split(" ");
let state = 7;
const random = (n) => {
  state = (Math.imul(state, 1103515245) + 12345) >>> 0;
  return Math.floor((state / 2 ** 32) * n);
};
const sentence = (n) => Array.from({ length: n }, () => words[random(words.length)]).join(" ");
const many = (count, first, card) => [...first, ...Array.from({ length: count }, (_, i) => card(i))];

/**
 * Each with a name, the template, its cards and what Satori draws for a card. Where a text has many sizes, `size` is the one it gets.
 * Centered and right-aligned texts here are never cut: Satori then aligns the line as if it weren't, which leaves the ellipsis off its place.
 */
export const templates = [
  {
    name: "story",
    template: story,
    cards: many(
      60,
      [
        { kicker: "Field notes", title: "What the tide left behind", summary: "Three winters on a beach that moves a little further inland every year, and the people who count it.", author: "Ana Ruiz", role: "Editor" },
        { kicker: "НОВОСТИ", title: "Привет, мир", summary: "Съешь же ещё этих мягких французских булок, да выпей чаю. Ξεσκεπάζω την ψυχοφθόρα βδελυγμία.", author: "Ελένη" },
        { kicker: "A kicker that is far too long to fit on the one line that it has to be on, so it is cut", title: "Donaudampfschifffahrtsgesellschaftskapitän", summary: "https://example.com/a/very/long/address/without/any/spaces/that/has/to/break/somewhere/near/a/slash", role: "Alone" },
        { kicker: "Only this" },
      ],
      (i) => ({ kicker: sentence(1 + (i % 9)), title: sentence(1 + (i % 22)), summary: i % 5 ? sentence(1 + random(34)) : "", author: sentence(1), role: i % 3 ? sentence(1) : "" }),
    ),
    satori: (card, size) =>
      box({ width: 1200, height: 630, position: "relative" }, [
        box({ position: "absolute", left: 72, top: 60, bottom: 630 - 536, width: 600, flexDirection: "column" }, [
          text(story, card, "kicker"),
          box({ flexGrow: 1, alignItems: "center", marginTop: card.kicker ? 20 : 0, marginBottom: card.summary ? 24 : 0 }, [text(story, card, "title", size)]),
          text(story, card, "summary"),
        ]),
        box({ position: "absolute", left: 840, bottom: 60, gap: 10 }, [text(story, card, "author"), text(story, card, "role")]),
      ]),
  },
  {
    name: "quote",
    template: quote,
    cards: many(30, [{ words: "“We shape our tools, and thereafter our tools shape us.”", source: "John Culkin" }], (i) => ({ words: sentence(1 + (i % 16)), source: sentence(1 + (i % 7)) })),
    satori: (card) =>
      box({ width: 900, height: 500, position: "relative" }, [box({ position: "absolute", left: 90, top: 90, width: 720, flexDirection: "column", gap: 26 }, [text(quote, card, "words"), text(quote, card, "source")])]),
  },
  {
    name: "event",
    template: event,
    cards: many(
      30,
      [{ date: "12 March, 19:00", title: "An evening of short films", place: "Harbour Hall, Room 2", notes: "Doors open at six. Bring a cushion, as the benches are as old as the building. There is soup." }],
      (i) => ({ date: sentence(1 + (i % 4)), title: sentence(1 + (i % 16)), place: i % 4 ? sentence(1 + (i % 10)) : "", notes: i % 6 ? sentence(1 + i * 2) : "" }),
    ),
    satori: (card, size) =>
      box({ width: 1601, height: 839, position: "relative" }, [
        box({ position: "absolute", left: 900, top: 70 }, [text(event, card, "date")]),
        box({ position: "absolute", left: 80, bottom: 839 - 520, flexDirection: "column", gap: 18 }, [text(event, card, "place"), text(event, card, "title", size)]),
        box({ position: "absolute", left: 80, top: 520 + 30 }, [text(event, card, "notes")]),
      ]),
  },
];
