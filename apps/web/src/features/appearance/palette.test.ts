import { afterEach, describe, expect, test } from "bun:test";

import {
  DEFAULT_PALETTE,
  isPalette,
  PALETTE_KEY,
  PALETTES,
  restorePalette,
} from "./palette";

const css = await Bun.file(
  new URL("../../app/globals.css", import.meta.url),
).text();

describe("palettes", () => {
  test("every scheme has its colours in the stylesheet", () => {
    for (const palette of PALETTES) {
      expect(css).toContain(`[data-palette="${palette}"]`);
    }
  });

  test("only known names count", () => {
    expect(isPalette(DEFAULT_PALETTE)).toBe(true);
    expect(isPalette("neon")).toBe(false);
    expect(isPalette(null)).toBe(false);
  });
});

describe("restoring the scheme before the first paint", () => {
  const names = ["localStorage", "document"] as const;
  const originals = names.map((name) =>
    Object.getOwnPropertyDescriptor(globalThis, name),
  );
  // A leftover `document: undefined` makes other modules think they run in a browser.
  afterEach(() => {
    names.forEach((name, i) => {
      const original = originals[i];
      if (original) {
        Object.defineProperty(globalThis, name, original);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    });
  });

  const restore = (getItem: (key: string) => string | null) => {
    const dataset: { palette?: string } = {};
    Object.assign(globalThis, {
      localStorage: { getItem },
      document: { documentElement: { dataset } },
    });
    restorePalette(PALETTE_KEY, PALETTES);
    return dataset.palette;
  };

  test("applies the saved scheme and ignores anything else", () => {
    expect(restore((key) => (key === PALETTE_KEY ? "rose" : null))).toBe(
      "rose",
    );
    expect(restore(() => "neon")).toBeUndefined();
    expect(restore(() => null)).toBeUndefined();
  });

  test("survives a blocked storage", () => {
    expect(
      restore(() => {
        throw new Error("blocked");
      }),
    ).toBeUndefined();
  });
});
