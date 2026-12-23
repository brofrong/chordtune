import type { Clip } from "./edit";

/** Bars and beats are copied between parts, so the clip belongs to the page. */
let clip: Clip | null = null;

export const copiedNotes = () => clip;

export function keepNotes(next: Clip) {
  clip = next;
}
