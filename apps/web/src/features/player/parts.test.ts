import { describe, expect, test } from "bun:test";

import type { SongPart } from "@chordtune/chord-sheet";

import { movedParts, shownPart } from "./parts";

const guitar: SongPart = {
  id: "guitar-1",
  name: "Гитара",
  instrument: "guitar",
  program: 25,
  strings: [40, 45, 50, 55, 59, 64],
  capo: 2,
  volume: 1,
  pan: 0,
  preset: null,
  source: ":4 2.3 2.3 2.3 2.3 |",
};
const bass: SongPart = {
  ...guitar,
  id: "bass",
  instrument: "bass",
  strings: [28, 33, 38, 43],
  capo: 0,
  source: ":4 3.3 3.3 3.3 3.3 |",
};
const drums: SongPart = {
  ...guitar,
  id: "drums",
  instrument: "drums",
  strings: [],
  capo: 0,
  source: ":4 bd sn bd sn |",
};

describe("movedParts", () => {
  test("the author's capo and key leave the parts as they are", () => {
    const parts = [guitar, bass];
    expect(movedParts(parts, { authorCapo: 2, capo: 2, transpose: 0 })).toBe(
      parts,
    );
  });

  test("without the capo a guitar plays higher frets, the bass stays", () => {
    const [moved, low] = movedParts([guitar, bass], {
      authorCapo: 2,
      capo: 0,
      transpose: 0,
    });
    expect(moved).toMatchObject({ capo: 0 });
    expect(moved?.source).toContain("4.3");
    expect(low?.source).toContain("3.3");
  });

  test("a higher key moves everything but the drums", () => {
    const moved = movedParts([bass, drums], {
      authorCapo: 0,
      capo: 0,
      transpose: 2,
    });
    expect(moved[0]?.source).toContain("5.3");
    expect(moved[1]).toBe(drums);
  });
});

describe("the part on the screen", () => {
  test("is the chosen one, or the guitar when there is none", () => {
    expect(shownPart([bass, guitar], "bass")).toBe("bass");
    expect(shownPart([bass, guitar], "chords")).toBe("chords");
    expect(shownPart([bass, guitar], null)).toBe("guitar-1");
    expect(shownPart([], null)).toBe("chords");
  });

  test("is the guitar when the chosen one was deleted", () => {
    expect(shownPart([bass, guitar], "guitar-7")).toBe("guitar-1");
    expect(shownPart([], "guitar-7")).toBe("chords");
  });
});
