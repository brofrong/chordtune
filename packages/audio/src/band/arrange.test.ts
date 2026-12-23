import { describe, expect, test } from "bun:test";

import { parse, type SongPart, songTuning } from "@chordtune/chord-sheet";

import { arrange } from "./arrange";
import { rigOf } from "./sounds";
import type { BandSong } from "./types";

const part = (more: Partial<SongPart>): SongPart => ({
  id: "guitar-1",
  name: "Guitar",
  instrument: "guitar",
  program: 25,
  strings: [40, 45, 50, 55, 59, 64],
  capo: 0,
  volume: 0.8,
  pan: 0,
  preset: null,
  source: "0.6.1 | 0.6.1",
  ...more,
});

const song = (text: string, parts: SongPart[] = []): BandSong => ({
  doc: parse(text).doc,
  rhythms: [],
  parts,
  bpm: 120,
  sound: { capo: 0, tuning: songTuning("standard"), voicings: {} },
});

describe("arrange", () => {
  test("strums the text when there is no guitar", () => {
    const { tracks } = arrange(song("${Am}${C}"));
    expect(tracks.map(({ id, muted }) => [id, muted])).toEqual([
      ["chords", false],
    ]);
    expect(tracks[0].notes.map(({ time }) => Math.floor(time * 2) / 2)).toEqual(
      expect.arrayContaining([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]),
    );
  });

  test("leaves the strumming to a written guitar", () => {
    const { tracks } = arrange(song("${Am}${C}", [part({})]));
    expect(tracks.map(({ id, muted }) => [id, muted])).toEqual([
      ["chords", true],
      ["guitar-1", false],
    ]);
  });

  test("a chord stops the strings it does not share with the last one", () => {
    const { tracks } = arrange(song("${Am}${C}"));
    const open = tracks[0].notes.filter(
      ({ string, time }) => string === 5 && time < 2,
    );
    expect(open.at(-1)?.end).toBeCloseTo(2, 1);
  });

  test("overdriven parts get an amp, others keep their own choice", () => {
    const presets = [
      part({ program: 29 }),
      part({ program: 30, preset: "metal" }),
      part({ program: 27 }),
    ].map((one) => arrange(song("${Am}", [one])).tracks[1].preset);
    expect(presets).toEqual(["crunch", "metal", null]);
  });

  test("bar N of a part sounds with bar N of the song through tempo changes", () => {
    const text = "[Verse] 60bpm\n${Am}\n[Chorus] 120bpm\n${C}";
    const { time, tracks } = arrange({
      ...song(text, [part({ source: "0.6.1 | 0.6.1 | 0.6.1" })]),
      bpm: 60,
    });
    expect(time.clock.durationBars).toBe(3);
    expect(tracks[1].notes.map((note) => note.time)).toEqual([0, 4, 6]);
  });

  test("a 5-minute song of ten parts is arranged quickly", () => {
    const bars = Array.from(
      { length: 150 },
      () => ":16 " + "0.6 2.5 ".repeat(8),
    );
    const parts = Array.from({ length: 10 }, (_, i) =>
      part({ id: `g-${i}`, source: bars.join(" | ") }),
    );
    const started = performance.now();
    const { tracks } = arrange(song("${Am}".repeat(150), parts));
    expect(tracks.at(-1)?.notes).toHaveLength(2400);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  test("a song for two is about as loud as a band", () => {
    const level = (count: number) =>
      arrange(
        song(
          "",
          Array.from({ length: count }, (_, i) => part({ id: `g${i}` })),
        ),
      ).tracks.at(-1)?.level ?? 0;
    expect(level(6) / level(12)).toBeGreaterThan(1.2);
    expect(level(2) / level(6)).toBeCloseTo(1.6);
    expect(level(1)).toBe(level(2));
  });

  test("finds the player's own tone before a built-in one", () => {
    const own = { ...rigOf({}, "metal")! };
    expect(rigOf({ rigs: { mine: own } }, "mine")).toBe(own);
    expect(rigOf({ rigs: {} }, "crunch")).not.toBeNull();
    expect(rigOf({}, "deleted")).toBeNull();
    expect(rigOf({}, null)).toBeNull();
  });

  test("moves guitars and keys aside when everything is in the middle", () => {
    const parts = [
      part({ id: "a" }),
      part({ id: "b" }),
      part({ id: "keys", instrument: "piano", program: 0, source: "c4" }),
      part({ id: "bass", instrument: "bass", strings: [28, 33, 38, 43] }),
    ];
    const pans = (list: SongPart[]) =>
      arrange(song("", list)).tracks.map(({ pan }) => pan);
    expect(pans(parts)).toEqual([-0.45, 0.45, 0.3, 0]);
    expect(pans([...parts, part({ id: "c", pan: 0.1 })])).toEqual([
      0, 0, 0, 0, 0.1,
    ]);
  });
});
