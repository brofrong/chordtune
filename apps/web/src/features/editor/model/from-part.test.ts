import { describe, expect, test } from "bun:test";

import { parse, serialize } from "@chordtune/chord-sheet";

import { editBars, headsOf } from "./from-part";
import { songMap } from "./song-map";
import type { Song } from "./structure";

const song = (content: string): Song => ({
  doc: parse(content).doc,
  parts: [],
  recording: null,
});
const text = (of: Song | undefined) => of && serialize(of.doc);

describe("editBars", () => {
  const four = song("[A]\n|${Am}one |${C}two |\n|${G}three |${D}four |");

  test("goes on from the new bar", () => {
    const after = editBars(four, "insert", 1, 1);
    expect(after?.bar).toBe(2);
    expect(songMap(after?.song.doc ?? four.doc).count).toBe(5);
    expect(editBars(four, "insertBefore", 1, 1)?.bar).toBe(1);
    expect(editBars(four, "duplicate", 0, 1)?.bar).toBe(2);
  });

  test("stays inside of the song when its end is deleted", () => {
    const done = editBars(four, "delete", 2, 3);
    expect(done?.bar).toBe(1);
    expect(text(done?.song)).not.toContain("three");
  });

  test("cuts a bar at its second chord", () => {
    const one = song("|${Am}one two ${C}three|");
    const done = editBars(one, "split", 0, 0);
    expect(
      done &&
        headsOf(done.song.doc).map(({ chords }) =>
          chords.map(({ chord }) => chord),
        ),
    ).toEqual([["Am"], ["C"]]);
  });

  test("cuts a bar with one chord at a word", () => {
    const done = editBars(song("|${Am}one two three|"), "split", 0, 0);
    expect(songMap(done?.song.doc ?? four.doc).count).toBe(2);
  });

  test("says when there is no such bar", () => {
    expect(editBars(four, "delete", 9, 9)).toBeNull();
  });
});

test("a section is named above its first bar only", () => {
  const { doc } = song("[A]\n|${Am}one |${C}two |\n\n[B]\n|${G}three |");
  expect(headsOf(doc).map(({ label }) => label)).toEqual(["A", null, "B"]);
});
