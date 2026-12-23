import { describe, expect, test } from "bun:test";

import {
  parse,
  parseAlphaTex,
  type Rhythm,
  timeline,
} from "@chordtune/chord-sheet";

import { followEvents, tabNotes } from "./events";

const WALTZ: Rhythm = {
  key: "A",
  name: "",
  kind: "strum",
  time: "3/4",
  steps: [{ stroke: "D" }, null, null],
};

function events(source: string, rhythms: Rhythm[] = []) {
  return followEvents(timeline(parse(source).doc, rhythms), rhythms);
}

describe("followEvents", () => {
  test("places chords in beats with their section and line", () => {
    expect(events("|${Am}a|${F}b ${C}c|\n|${G}d|")).toEqual([
      { id: 0, chord: "Am", beat: 0, beats: 4, section: 0, line: 0 },
      { id: 1, chord: "F", beat: 4, beats: 2, section: 0, line: 0 },
      { id: 2, chord: "C", beat: 6, beats: 2, section: 0, line: 0 },
      { id: 3, chord: "G", beat: 8, beats: 4, section: 0, line: 1 },
    ]);
  });

  test("a bar is as long as its rhythm says", () => {
    const result = events("|${Am}a|${F}b|", [WALTZ]);
    expect(result.map(({ beat }) => beat)).toEqual([0, 3]);
  });
});

describe("tabNotes", () => {
  const block = (source: string) => parseAlphaTex(source.split("\n")).block;

  test("pitches count the strings and the capo, rests lengthen the note before", () => {
    const { events: notes, beats } = tabNotes(
      block(":8 0.6 r.8 (0.5 2.4).4 x.6.8 -.4.8"),
      { capo: 2 },
    );
    expect(notes).toEqual([
      { beat: 0, beats: 1, pitches: [42] },
      { beat: 1, beats: 2, pitches: [47, 54] },
    ]);
    expect(beats).toBe(3);
  });
});
