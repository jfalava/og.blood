// The second card of the checks in Takumi. `art.png` is ui-og's finished art, so that Takumi has to draw as little as og.blood.
import init, { Renderer } from "@takumi-rs/wasm";
import wasm from "@takumi-rs/wasm/takumi_wasm_bg.wasm";
import regular from "../out/bench-regular.bin";
import semibold from "../out/bench-semibold.bin";
import art from "../out/bench-art.bin";

const box = (style, children) => ({ type: "container", style, children });
const text = (value, style) => ({ type: "text", text: value, style });
const card = box({ width: 1200, height: 630, display: "flex", position: "relative", fontFamily: "IBM Plex Sans" }, [
  { type: "image", src: "art", width: 1200, height: 630, style: { position: "absolute", left: 0, top: 0 } },
  box({ position: "absolute", left: 72, top: 64, bottom: 60, width: 620, display: "flex", flexDirection: "column", gap: 28 }, [
    text("JFA.DEV/DOCS / CLI", { fontSize: 20, letterSpacing: "0.04em", lineHeight: 1.2, color: "#894019" }),
    box({ display: "flex", flexGrow: 1, alignItems: "center" }, [text("MANGADEX‑TO‑ANILIST", { fontSize: 48, fontWeight: 600, letterSpacing: "-0.05em", lineHeight: 0.95, color: "#382132" })]),
    text("Sync your MangaDex follows to AniList from the command line, with a dry run first and a report of what changed at the end.", { fontSize: 28, lineHeight: 1.35, color: "#894019", lineClamp: 2 }),
  ]),
  box({ position: "absolute", left: 808, bottom: 56, display: "flex", fontSize: 30, letterSpacing: "-0.02em" }, [
    text("JFA.dev", { fontWeight: 600, color: "#f7d695" }),
    text("by JFA", { color: "#f7d695", opacity: 0.8, marginLeft: 8 }),
  ]),
]);

let renderer;
export default {
  async fetch(request) {
    if (!renderer) {
      await init({ module_or_path: wasm });
      renderer = new Renderer();
      await renderer.registerFont({ name: "IBM Plex Sans", data: new Uint8Array(regular), weight: 400, style: "normal" });
      await renderer.registerFont({ name: "IBM Plex Sans", data: new Uint8Array(semibold), weight: 600, style: "normal" });
    }
    let file;
    for (let i = 0; i < Number(new URL(request.url).searchParams.get("n")); i++) {
      file = await renderer.render(card, { width: 1200, height: 630, images: [{ src: "art", data: new Uint8Array(art) }], format: "jpeg", quality: 90 });
    }
    return new Response(file, { headers: { "content-type": "image/jpeg" } });
  },
};
