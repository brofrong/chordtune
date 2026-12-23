import type { Palette } from "@chordtune/api";

/** Colour schemes in the order they are offered; their colours live in `globals.css`. */
export const PALETTES = [
  "plum",
  "dusk",
  "lavender",
  "rose",
  "mint",
] as const satisfies readonly Palette[];

export const DEFAULT_PALETTE: Palette = "plum";
export const PALETTE_KEY = "chordtune.palette";

export function isPalette(value: unknown): value is Palette {
  return PALETTES.some((palette) => palette === value);
}

/** Puts the saved scheme on `<html>`. Stringified below, so it can use nothing but its arguments. */
export function restorePalette(key: string, palettes: readonly string[]) {
  try {
    const saved = localStorage.getItem(key);
    if (saved && palettes.includes(saved)) {
      document.documentElement.dataset.palette = saved;
    }
  } catch {
    // storage can be unavailable in private mode
  }
}

/** Inlined to run before the first paint, so the page never flashes in the default scheme. */
export const PALETTE_SCRIPT = `(${restorePalette.toString()})(${JSON.stringify(PALETTE_KEY)},${JSON.stringify(PALETTES)})`;
