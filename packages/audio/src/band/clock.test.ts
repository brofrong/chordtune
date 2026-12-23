import { describe, expect, test } from "bun:test";

import { parse, timeline } from "@chordtune/chord-sheet";

import { barAtSec, clicks, secAtBar, songTime } from "./clock";

const strum = (key: string, time: "4/4" | "3/4" | "6/8") => ({
  key,
  name: "",
  kind: "strum" as const,
  time,
  steps: [{ stroke: "D" as const }],
});

function timeOf(
  text: string,
  options: Parameters<typeof songTime>[2],
  rhythms = [strum("A", "4/4")],
) {
  return songTime(timeline(parse(text).doc, rhythms), rhythms, options);
}

describe("bars of a recording", () => {
  const starts = [2, 4, 6.5, 8.5];

  test("go to seconds and back", () => {
    expect(secAtBar(starts, 0)).toBe(2);
    expect(secAtBar(starts, 1.5)).toBe(5.25);
    expect(barAtSec(starts, 5.25)).toBe(1.5);
    for (const bar of [0, 0.3, 1, 1.99, 2.5, 3]) {
      expect(barAtSec(starts, secAtBar(starts, bar))).toBeCloseTo(bar, 9);
    }
  });

  test("go on outside of the marked part", () => {
    expect(barAtSec(starts, 0)).toBe(-1);
    expect(secAtBar(starts, 4)).toBe(10.5);
    expect(barAtSec(starts, 10.5)).toBe(4);
  });

  test("an empty recording is at the start", () => {
    expect(barAtSec([], 3)).toBe(0);
    expect(secAtBar([], 3)).toBe(0);
  });
});

describe("the song's own time", () => {
  test("follows the tempo", () => {
    const { clock } = timeOf("${Am}${C}${G}${D}", { bpm: 120 });
    expect(clock.durationBars).toBe(4);
    expect(clock.durationSec).toBe(8);
    expect(clock.secAtBar(2.5)).toBe(5);
    expect(clock.barAtSec(5)).toBe(2.5);
  });

  test("goes on for parts longer than the text", () => {
    const { clock } = timeOf("${Am}${C}", { bpm: 120, partBars: 5 });
    expect(clock.durationBars).toBe(5);
    expect(clock.durationSec).toBe(10);
  });

  test("takes the meter from the parts when no rhythm is written", () => {
    const { clock, meters } = songTime([], [], {
      bpm: 60,
      partBars: 4,
      partTime: [3, 4],
    });
    expect(clock.durationSec).toBe(12);
    expect(meters).toEqual([{ bar: 0, time: [3, 4] }]);
  });

  test("gives an odd bar its own length", () => {
    const { clock, meters } = timeOf("${Am}${C}${G}${D}", {
      bpm: 120,
      odd: new Map([[1, [2, 4]]]),
    });
    expect([0, 1, 2, 3, 4].map(clock.secAtBar)).toEqual([0, 2, 3, 5, 7]);
    expect(clock.barAtSec(2.5)).toBe(1.5);
    expect(clicks({ meters }, clock, 1, 3).map(({ time }) => time)).toEqual([
      2, 2.5, 3, 3.5, 4, 4.5,
    ]);
  });
});

describe("metronome", () => {
  test("ticks every beat with an accent on the first", () => {
    const song = timeOf("${Am}${C}", { bpm: 60 });
    expect(clicks(song, song.clock, 0, 2)).toEqual(
      Array.from({ length: 8 }, (_, i) => ({ time: i, accent: i % 4 === 0 })),
    );
    expect(clicks(song, song.clock, 0.3, 0.8).map(({ time }) => time)).toEqual([
      2, 3,
    ]);
  });

  test("ticks eighths in 6/8, in two halves", () => {
    const song = timeOf("${Am}", { bpm: 60 }, [strum("A", "6/8")]);
    const beats = clicks(song, song.clock, 0, 1);
    expect(beats.map(({ time }) => time)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
    expect(beats.map(({ accent }) => accent)).toEqual([
      true,
      false,
      false,
      true,
      false,
      false,
    ]);
  });
});
