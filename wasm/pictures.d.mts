import type { DrawPictures } from "./picture.mjs";

export type { DrawPictures };

/** Like `loadTemplate` of `@jfalava/og`, for templates with pictures too. */
export declare const loadTemplate: (template: BufferSource) => DrawPictures;
