import type { Draw } from "./draw.mjs";

export type { Draw };

/**
 * Loads a template that `bake` made. Returns a function that draws a card as a JPEG file. In a Worker, call it outside of requests: what runs
 * while a Worker starts doesn't count towards the CPU time of a request.
 */
export declare const loadTemplate: (template: BufferSource) => Draw;
