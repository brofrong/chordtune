import { describe, expect, test } from "bun:test";

import {
  parsePart,
  RHYTHM_PRESETS,
  rhythmFromPreset,
} from "@chordtune/chord-sheet";

import { chordSpans, hardChanges, movesOf } from "./changes";
import { DEMO_SONG } from "./demo-song";
import { chordTouches, fingerAt } from "./fingers";
import { labSong } from "./lab-song";
import { lapsOf } from "./laps";

const fingers = (shape: (number | null)[]) =>
  Object.fromEntries(
    chordTouches(shape).map(({ finger, string, until, fret }) => [
      finger,
      string === until ? `${fret}.${string}` : `${fret}.${string}-${until}`,
    ]),
  );
const X = null;

describe("chordTouches", () => {
  test("holds open chords the way they are taught", () => {
    expect(fingers([X, 0, 2, 2, 1, 0])).toEqual({
      1: "1.2",
      2: "2.4",
      3: "2.3",
    });
    expect(fingers([X, 3, 2, 0, 1, 0])).toEqual({
      1: "1.2",
      2: "2.4",
      3: "3.5",
    });
    expect(fingers([3, 2, 0, 0, 0, 3])).toEqual({
      1: "2.5",
      2: "3.6",
      3: "3.1",
    });
    expect(fingers([X, X, 0, 2, 3, 2])).toEqual({
      1: "2.3",
      2: "2.1",
      3: "3.2",
    });
    expect(fingers([0, 2, 2, 0, 0, 0])).toEqual({ 2: "2.5", 3: "2.4" });
  });
  test("lays the index finger down for a barre", () => {
    expect(fingers([1, 3, 3, 2, 1, 1])).toEqual({
      1: "1.6-1",
      2: "2.3",
      3: "3.5",
      4: "3.4",
    });
    expect(fingers([X, X, 3, 2, 1, 1])).toEqual({
      1: "1.2-1",
      2: "2.3",
      3: "3.4",
    });
    expect(fingers([X, 2, 4, 4, 3, 2])).toEqual({
      1: "2.5-1",
      2: "3.2",
      3: "4.4",
      4: "4.3",
    });
  });
});

describe("a part", () => {
  const song = labSong(DEMO_SONG, true);
  test("gives way to the chords when it is only a fill", () => {
    expect(song.part?.instrument).toBe("guitar");
    const parts = DEMO_SONG.parts.map((part) =>
      part.instrument === "guitar"
        ? { ...part, source: part.source.split("\n").slice(0, 4).join("\n") }
        : part,
    );
    expect(labSong({ ...DEMO_SONG, parts }, true).part).toBeNull();
  });
  test("the demo song is read without a slip", () => {
    expect(song.bars).toBe(32);
    for (const { beats, part } of song.voices) {
      expect([part.id, parsePart(part).diagnostics]).toEqual([part.id, []]);
      const last = beats.at(-1);
      expect([part.id, (last?.start ?? 0) + (last?.length ?? 0)]).toEqual([
        part.id,
        32,
      ]);
    }
  });
  test("a broken chord is held as the chord", () => {
    const am = song.notes.filter(({ start }) => start >= 4 && start < 5);
    expect(am.map(({ fret, finger }) => [fret, finger])).toEqual([
      [0, null],
      [2, 2],
      [2, 3],
      [1, 1],
      [0, null],
      [1, 1],
      [2, 3],
      [2, 2],
    ]);
  });
  test("a riff up the neck goes one finger a fret", () => {
    const riff = song.notes.filter(({ start }) => start >= 2 && start < 3);
    expect(riff.map(({ finger }) => finger)).toEqual([1, 3, 1, 4, 4, 1, 4, 1]);
  });
  test("every pressed note has a finger, and no finger is in two places", () => {
    expect(
      song.notes.filter(
        ({ fret, finger }) => fret !== 0 && fret !== "x" && !finger,
      ),
    ).toEqual([]);
    for (const contacts of Object.values(song.hand)) {
      contacts.forEach((contact, i) => {
        expect(contact.start).toBeGreaterThanOrEqual(
          (contacts[i - 1]?.end ?? 0) - 1e-6,
        );
      });
    }
  });
});

test("a finger is on the new fret when the note comes", () => {
  const { hand } = labSong(DEMO_SONG, false);
  // Am → F at bar 1: the third finger goes from the G string to the A string.
  const before = fingerAt(hand[3], 0.5, 0.25);
  const on = fingerAt(hand[3], 1, 0.25);
  expect(before).toMatchObject({ string: 3, fret: 2, down: 1, to: null });
  expect(fingerAt(hand[3], 0.9, 0.25)?.to).not.toBeNull();
  expect(on).toMatchObject({ string: 5, fret: 3, down: 1 });
});

describe("changes", () => {
  test("knows what stays and what moves", () => {
    const moves = movesOf([X, 0, 2, 2, 1, 0], [X, 3, 2, 0, 1, 0]);
    expect(moves.map(({ finger, kind }) => [finger, kind])).toEqual([
      [1, "stay"],
      [2, "stay"],
      [3, "move"],
    ]);
  });
  test("puts the way into F first", () => {
    const { chords, shapeOf } = labSong(DEMO_SONG, false);
    const [hardest] = hardChanges(chords, shapeOf);
    expect(hardest?.to).toBe("F");
  });
});

test("a verse folds into the round it repeats", () => {
  const { laps } = labSong(DEMO_SONG, false);
  expect(
    laps.map(({ length, rounds, chords }) => [
      length,
      rounds,
      chords.map((c) => c.chord).join(" "),
    ]),
  ).toEqual([
    [4, 1, "Am F C G"],
    [4, 2, "Am F C G"],
    [8, 1, "F G C Am F G C G"],
    [4, 1, "Am F C G"],
    [8, 1, "F G C Am F G C G"],
  ]);
  expect(lapsOf(chordSpans([]), [])).toEqual([]);
});

test("words are sung on the notes of the voice", () => {
  const { words } = labSong(DEMO_SONG, false);
  expect(
    words
      .slice(0, 3)
      .map(({ text, start, chord }) => [text, start, chord?.name]),
  ).toEqual([
    ["Тихо", 4, "Am"],
    ["над", 4.25, undefined],
    ["рекой,", 4.375, undefined],
  ]);
  expect(words.every(({ start, end }) => end > start)).toBe(true);
});

test("a picked chord comes note by note", () => {
  const pick = RHYTHM_PRESETS.find(({ kind }) => kind === "pick");
  const song = labSong(
    {
      ...DEMO_SONG,
      content: "| ${Am} | ${C} |",
      rhythms: pick ? [rhythmFromPreset(pick, "A")] : [],
      parts: [],
    },
    false,
  );
  expect(new Set(song.notes.map(({ start }) => start)).size).toBeGreaterThan(8);
  expect(song.notes.every(({ start, end }) => end - start <= 0.5)).toBe(true);
});
