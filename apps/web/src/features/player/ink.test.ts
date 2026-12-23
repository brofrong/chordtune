import { describe, expect, test } from "bun:test";

import { parsePart, type SongPart } from "@chordtune/chord-sheet";

import { barInk, partScore } from "./ink";

const part = (patch: Partial<SongPart>): SongPart => ({
  id: "guitar-1",
  name: "Гитара",
  instrument: "guitar",
  program: 25,
  strings: [40, 45, 50, 55, 59, 64],
  capo: 0,
  volume: 1,
  pan: 0,
  preset: null,
  source: "",
  ...patch,
});

describe("barInk", () => {
  test("numbers stand where they sound, with the way to the next one", () => {
    const { block } = parsePart(part({ source: ":4 5.3{h} 7.3 r 5.3{sl} |" }));
    const ink = barInk(block.bars[0]!, "frets");
    expect(ink.frets.map(({ at, fret }) => [at, fret])).toEqual([
      [0, 5],
      [0.25, 7],
      [0.75, 5],
    ]);
    expect(ink.frets[0]?.to).toEqual({ sign: "h", at: 0.25 });
    // Nothing to slide to in this bar.
    expect(ink.frets[2]?.to).toBeNull();
  });

  test("the shortest note sets how narrow a bar can be", () => {
    const { block } = parsePart(
      part({ source: ":16 5.3 5.3 5.3 5.3 5.3.2{d} |" }),
    );
    expect(barInk(block.bars[0]!, "frets").columns).toBe(16);
  });
});

describe("partScore", () => {
  test("drums go to their lanes", () => {
    const score = partScore(
      part({
        instrument: "drums",
        strings: [],
        source: ":4 (bd hh) sn oh t1 |",
      }),
    );
    expect(score.kind).toBe("drums");
    expect(score.bar(0)?.drums.map(({ lane, sign }) => lane + sign)).toEqual([
      "kick●",
      "cymbal×",
      "snare●",
      "cymbalo",
      "tom●",
    ]);
    expect(score.bar(1)).toBeNull();
  });

  test("a part without strings knows its range", () => {
    const score = partScore(
      part({ instrument: "vocals", strings: [], source: ":2 c4 g4 | a3.1 |" }),
    );
    expect(score.range).toEqual([57, 67]);
  });
});
