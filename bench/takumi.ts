// The first card of the checks in Takumi, on finished art.
import init, { Renderer } from "@takumi-rs/wasm";
import type { Node } from "@takumi-rs/wasm";
import wasm from "../out/bench-takumi.wasm";
import text400 from "../out/bench-text.bin";
import bold from "../out/bench-bold.bin";
import serif from "../out/bench-serif.bin";
import art from "../out/bench-art.bin";

type Style = Record<string, string | number>;

const box = (style: Style, children: Node[]): Node => ({ type: "container", style, children });
const text = (value: string, style: Style): Node => ({ type: "text", text: value, style });
const card = box({ width: 1200, height: 630, display: "flex", position: "relative" }, [
  {
    type: "image",
    src: "art",
    width: 1200,
    height: 630,
    style: { position: "absolute", left: 0, top: 0 },
  },
  box(
    {
      position: "absolute",
      left: 72,
      top: 60,
      bottom: 94,
      width: 600,
      display: "flex",
      flexDirection: "column",
    },
    [
      text("Field notes", {
        fontFamily: "bold",
        fontSize: 20,
        letterSpacing: "0.08em",
        lineHeight: 1.3,
        color: "#c2412d",
      }),
      box({ display: "flex", flexGrow: 1, alignItems: "center", marginTop: 20, marginBottom: 24 }, [
        text("What the tide left behind", {
          fontFamily: "serif",
          fontSize: 104,
          letterSpacing: "-0.02em",
          lineHeight: 1.05,
          color: "#12262b",
        }),
      ]),
      text(
        "Three winters on a beach that moves a little further inland every year, and the people who count it.",
        { fontFamily: "text", fontSize: 26, lineHeight: 1.4, color: "#3d5357", lineClamp: 2 },
      ),
    ],
  ),
  box({ position: "absolute", left: 840, bottom: 60, display: "flex", fontSize: 28, gap: 10 }, [
    text("Ana Ruiz", { fontFamily: "bold", color: "#ffffff" }),
    text("Editor", { fontFamily: "text", color: "#ffffff", opacity: 0.75 }),
  ]),
]);

let renderer: Renderer | undefined;
export default {
  async fetch(request: Request) {
    if (!renderer) {
      await init({ module_or_path: wasm });
      renderer = new Renderer();
      for (const [name, data] of Object.entries({ text: text400, bold, serif })) {
        await renderer.registerFont({
          name,
          data: new Uint8Array(data),
          weight: 400,
          style: "normal",
        });
      }
    }
    let file: Uint8Array<ArrayBuffer> | undefined;
    for (let i = 0; i < Number(new URL(request.url).searchParams.get("n")); i++) {
      file = await renderer.render(card, {
        width: 1200,
        height: 630,
        images: [{ src: "art", data: new Uint8Array(art) }],
        format: "jpeg",
        quality: 90,
      });
    }
    return new Response(file, { headers: { "content-type": "image/jpeg" } });
  },
};
