import { describe, expect, test } from "bun:test";

import { parsePart, type SongPart } from "@chordtune/chord-sheet";

import { partNotes, type PartNotesOptions } from "./part-notes";

const GUITAR = [40, 45, 50, 55, 59, 64];

/** Two seconds to a bar. */
const clock = { secAtBar: (bar: number) => bar * 2 };

function play(
  source: string,
  part: Partial<SongPart> = {},
  options?: PartNotesOptions,
) {
  const full = {
    instrument: "guitar" as const,
    strings: GUITAR,
    capo: 0,
    source,
    ...part,
  };
  return partNotes(full, parsePart(full).block, clock, options);
}

const times = (notes: { time: number; end: number; midi: number }[]) =>
  notes.map(({ time, end, midi }) => [time, end, midi]);

describe("notes of a part", () => {
  test("are placed by bar, with capo", () => {
    expect(times(play("0.6.4 3.6.4 r.2 | 2.5.2 r.2", { capo: 2 }))).toEqual([
      [0, 0.5, 42],
      [0.5, 1, 45],
      [2, 3, 49],
    ]);
  });

  test("a bar that is too short or too long does not move the next ones", () => {
    expect(times(play("0.6.4 | 0.6.1 0.6.4 | 1.6.1"))).toEqual([
      [0, 0.5, 40],
      [2, 4, 40],
      [4, 6, 41],
    ]);
  });

  test("a tie goes on, over the bar line too", () => {
    expect(times(play("r.2 5.1.2 | -.1.2 r.2"))).toEqual([[1, 3, 69]]);
  });

  test("repeats are played out", () => {
    expect(times(play("\\ro 0.6.1 \\rc 2 | 1.6.1"))).toEqual([
      [0, 2, 40],
      [2, 4, 40],
      [4, 6, 41],
    ]);
  });

  test("pitches and drums need no strings", () => {
    expect(
      times(play("c4.2 (e4 g4).2", { instrument: "piano", strings: [] })),
    ).toEqual([
      [0, 1, 60],
      [1, 2, 64],
      [1, 2, 67],
    ]);
    expect(
      play("bd.4 sn.4 hh.4 oh.4", { instrument: "drums", strings: [] }).map(
        ({ midi }) => midi,
      ),
    ).toEqual([36, 38, 42, 46]);
  });

  test("strings ring until a rest, a new hit or a bar has passed", () => {
    const notes = play("0.6.8 2.4.8 0.6.8 r.8 2.4.2", {}, { ring: true });
    expect(times(notes)).toEqual([
      [0, 0.5, 40],
      [0.25, 0.75, 52],
      [0.5, 0.75, 40],
      [1, 3, 52],
    ]);
  });

  test("palm mutes stay short when others ring", () => {
    const [note] = play("0.6.4{pm} r.2{d}", {}, { ring: true });
    expect(note).toMatchObject({ muted: true, end: 0.5 });
  });

  test("a slide glides into the next note, which is not picked", () => {
    const [from, to] = play("5.3.4{sl} 7.3.4 r.2");
    expect(from.bend?.at(-1)).toEqual({ time: 0.5, semitones: 2 });
    expect(to.legato).toBe(true);
  });

  test("beats lean on the meter", () => {
    const gains = play(":8 0.6 0.6 0.6 0.6 0.6 0.6 0.6 0.6").map(
      ({ gain }) => gain,
    );
    expect(gains[0]).toBeGreaterThan(gains[1]);
    expect(gains[2]).toBeGreaterThan(gains[3]);
  });
});
