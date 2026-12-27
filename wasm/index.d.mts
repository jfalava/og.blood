import type { Card } from "./draw.mjs";

export type { Card };

/**
 * Loads a theme that `bake` made. Returns a function that draws a card as a JPEG file of 1200 by 630 pixels. In a Worker, call it outside of
 * requests: what runs while a Worker starts doesn't count towards the CPU time of a request.
 */
export declare const loadTheme: (theme: BufferSource) => (card: Card) => Uint8Array<ArrayBuffer>;
