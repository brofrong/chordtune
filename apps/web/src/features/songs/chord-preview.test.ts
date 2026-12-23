import { expect, test } from "bun:test";

import { chordPreview } from "./chord-preview";

test("shows what fits and counts the rest", () => {
  expect(chordPreview(["G", "B", "C", "Cm"])).toEqual({
    shown: ["G", "B", "C", "Cm"],
    more: 0,
  });
  expect(chordPreview(["F#m", "G#", "C#m", "Bm", "A", "D"])).toEqual({
    shown: ["F#m", "G#", "C#m", "Bm"],
    more: 2,
  });
  expect(chordPreview(["F#m7b5/C#add11", "Am"])).toEqual({
    shown: ["F#m7b5/C#add11"],
    more: 1,
  });
  expect(chordPreview([])).toEqual({ shown: [], more: 0 });
});
