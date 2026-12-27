// The cards every check uses: `[site, card]`, as `createShareCards` and the function it returns take them.
const docs = { url: "https://jfa.dev/docs", name: "JFA.dev" };
const clanka = { url: "https://clanka.jfa.dev", name: "CLANKA" };

export const cards = [
  [docs, { path: "/", title: "Documentation", description: "Everything about the tools and libraries, in one place." }],
  [docs, { path: "/souls/traits/", title: "mangadex-to-anilist", section: "CLI", description: "Sync your MangaDex follows to AniList from the command line, with a dry run first and a report of what changed at the end." }],
  [docs, { path: "/a", title: "How the WebAssembly renderer avoids Tokyo AV kerning pitfalls", section: "Guides", description: "Type, Layout & Waves" }],
  [docs, { path: "/b", title: "Configuración rápida: ¿qué cambió? Ångström", section: "Notas", description: "Office affine flow fjord — “quotes”, 1/2 and naïve façade…" }],
  [docs, { path: "/c", title: "A very long title that should shrink down until it fits three lines or get cut with an ellipsis at the smallest size we allow for the heading of cards", description: "x ".repeat(120) }],
  [docs, { path: "/d", title: "Rune" }],
  [{ ...docs, home: "JFA.dev" }, { path: "/docs/", title: "Ignored" }],
  [{ ...clanka, byline: false }, { path: "/", title: "Clanka", description: "One line." }],
  [clanka, { path: "/souls/", title: "Souls", section: "Souls and traits", description: "Accents apart: café, Ångström, ṩ." }],
  [clanka, { path: "/e", title: "🚀 Ship it 👩‍💻 now ❤️", description: "Emoji 🎉 go away, but © ™ ↔ stay 👍🏽." }],
  [clanka, { path: "/f", title: "Donaudampfschifffahrtsgesellschaftskapitän", description: "https://jfa.dev/docs/a/very/long/address/without/any/spaces/that/has/to/break/somewhere/near/a/slash" }],
  [clanka, { path: "/g", title: "Straße, ﬁnish, ŉ", section: "A section whose name is far too long to fit beside the host on a single line", description: "Tab\tand\nline break kept  together, « quoted » and 3.14 (or so)." }],
  [clanka, { path: "/h", title: "Привет, мир", section: "Ελλάδα", description: "Съешь же ещё этих мягких французских булок, да выпей чаю. Ξεσκεπάζω την ψυχοφθόρα βδελυγμία." }],
  [clanka, { path: "/i", title: "C++ / Rust & Go", description: "Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa end" }],
  [clanka, { path: "/j", title: "", description: " " }],
  [clanka, { path: "/k", title: "Type scale &  rhythm", description: "Soft­hyphen and zero​width, x = “y z”, 50 % of 1 000 km. Then more words that make this text run over into its third line and end early." }],
  [clanka, { path: "/l", title: "中文 title", description: "Characters the font lacks: 日本語 and ₿ → ∴." }],
];

// Titles and descriptions of every length, for all sizes and the places where a line or an ellipsis only just fits.
const words = "It was a bright cold day in April, and the clocks were striking thirteen. AV To We Type-safe fi/fl don't (stop) — ever: 1,234.5 %".split(" ");
let state = 7;
const random = (n) => {
  state = (Math.imul(state, 1103515245) + 12345) >>> 0;
  return Math.floor((state / 2 ** 32) * n);
};
const sentence = (n) => Array.from({ length: n }, () => words[random(words.length)]).join(" ");
for (let i = 0; i < 120; i++) cards.push([i % 2 ? docs : clanka, { path: `/${i}`, title: sentence(1 + (i % 24)), section: i % 3 ? sentence(1 + (i % 11)) : undefined, description: i % 5 ? sentence(1 + random(40)) : undefined }]);

/** What `draw` takes for a card, as @jfalava/ui-og works it out. */
export const texts = (site, { path, title, section, description = "" }) => {
  const { host, pathname } = new URL(site.url);
  const root = pathname.replace(/\/+$/u, "");
  const home = path.replace(/\/+$/u, "") === root ? site.home : undefined;
  return {
    seed: `${host}${path}`,
    place: [`${host}${root}`, section].filter(Boolean).join(" / "),
    title: home === undefined ? title : site.name,
    description,
    name: home ?? site.name,
    byline: home !== undefined || site.byline === false ? "" : (site.byline ?? "by JFA"),
  };
};
