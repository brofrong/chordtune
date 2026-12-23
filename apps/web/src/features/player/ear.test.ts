/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { FollowEvent } from "@chordtune/audio";
import { parse, PART_DEFAULTS, songTuning } from "@chordtune/chord-sheet";

import { listenTo, outlinesChords } from "./ear";

const chords: FollowEvent[] = [
  { id: 0, beat: 0, beats: 4, chord: "Am" },
  { id: 1, beat: 4, beats: 4, chord: "G" },
];
const line = (...bars: number[][]): FollowEvent[] =>
  bars.flatMap((pitches, bar) =>
    pitches.map((pitch, index) => ({
      id: bar * 10 + index,
      beat: bar * 4 + index * 0.5,
      beats: 0.5,
      pitches: [pitch],
    })),
  );

describe("outlinesChords", () => {
  test("a picked chord with a passing note is still the chord", () => {
    expect(
      outlinesChords(line([45, 52, 57, 60, 59], [43, 50, 55, 59]), chords, 0),
    ).toBe(true);
  });

  test("a strum too, moved by the capo", () => {
    const strum = [
      { id: 0, beat: 0, beats: 4, pitches: [47, 54, 59, 62] },
      { id: 1, beat: 4, beats: 4, pitches: [45, 49, 52, 57] },
    ];
    expect(outlinesChords(strum, chords, 2)).toBe(true);
    expect(outlinesChords(strum, chords, 0)).toBe(false);
  });

  test("a bass of roots and a solo go their own way", () => {
    expect(outlinesChords(line([33, 33, 33], [31, 31]), chords, 0)).toBe(false);
    expect(
      outlinesChords(line([69, 71, 72, 74], [74, 76, 77, 72]), chords, 0),
    ).toBe(false);
    expect(outlinesChords([], chords, 0)).toBe(false);
  });
});

describe("listenTo", () => {
  test("the strings of a part already have the song's tuning in them", () => {
    const ear = listenTo(
      {
        doc: parse("[Am]La").doc,
        rhythms: [],
        parts: [],
        bpm: 90,
        sound: { capo: null, tuning: songTuning("d-standard"), voicings: {} },
      },
      {
        ...PART_DEFAULTS.guitar,
        id: "guitar-1",
        instrument: "guitar",
        strings: [38, 43, 48, 53, 57, 62],
        capo: 0,
        volume: 1,
        pan: 0,
        preset: null,
        source: "0.6.1",
      },
    );
    expect(ear.mode).toBe("notes");
    expect(ear.events[0]?.pitches).toEqual([38]);
  });
});
