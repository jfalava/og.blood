import type { load } from "./cards.mjs";

export type { ShareCard, ShareCardSite } from "./cards.mjs";

/** Returns a function that draws a page's card as a JPEG file of 1200 by 630 pixels. */
export declare const createShareCards: ReturnType<typeof load>;
