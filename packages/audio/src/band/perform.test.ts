import { describe, expect, test } from "bun:test";

import { perform } from "./perform";
import type { BandNote } from "./types";

const note = (time: number, more: Partial<BandNote> = {}): BandNote => ({
  time,
  end: time + 0.125,
  midi: 64,
  string: 1,
  gain: 1,
  muted: false,
  ...more,
});
const run = Array.from({ length: 64 }, (_, i) => note(i * 0.125));
const chord = [40, 47, 52, 56, 59, 64].map((midi, i) =>
  note(1, { midi, string: 6 - i, end: 2 }),
);
const spreadOf = (notes: readonly BandNote[]) =>
  Math.max(...notes.map(({ time }) => time)) -
  Math.min(...notes.map(({ time }) => time));

describe("perform", () => {
  test("a fast run breathes: late by a little, never early, no two hits alike", () => {
    const played = perform(run, "guitar");
    const late = played.map(({ time }, i) => time - run[i].time);
    expect(Math.min(...late)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...late)).toBeLessThan(0.014);
    expect(new Set(late.map((x) => x.toFixed(4))).size).toBeGreaterThan(20);
    expect(
      new Set(played.map(({ gain }) => gain.toFixed(3))).size,
    ).toBeGreaterThan(20);
  });

  test("the pick goes down and up in turn, and up is softer", () => {
    const played = perform(run, "electric");
    const mean = (odd: number) =>
      played
        .filter((_, i) => i % 2 === odd)
        .reduce((sum, { gain }) => sum + gain / 32, 0);
    expect(mean(1)).toBeLessThan(mean(0) - 0.08);
  });

  test("the same pitch is never the same take twice in a row", () => {
    const takes = perform(run, "guitar").map(({ take }) => take! % 4);
    expect(takes.every((take, i) => take !== takes[i - 1])).toBe(true);
  });

  test("a chord written as one moment is crossed from the bass up", () => {
    const played = perform([...chord, note(2)], "guitar").slice(0, 6);
    expect(played.map(({ string }) => string)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(spreadOf(played)).toBeGreaterThan(0.02);
    expect(spreadOf(played)).toBeLessThan(0.05);
  });

  test("a string sounds until it is hit again and not over the new note", () => {
    const played = perform(run, "guitar");
    for (const [i, { end }] of played.slice(0, -1).entries()) {
      expect(end).toBeCloseTo(played[i + 1].time, 6);
    }
  });

  test("a note rings on for a moment when the next is on another string", () => {
    const [first, second] = perform(
      [note(0), note(0.125, { string: 2, midi: 59 })],
      "electric",
    );
    expect(first.end).toBeGreaterThan(second.time);
    expect(first.end).toBeLessThan(second.time + 0.06);
  });

  test("a strum that is already spread keeps its shape", () => {
    const strum = chord.map((one, i) => ({ ...one, time: 1 + i * 0.007 }));
    expect(spreadOf(perform(strum, "guitar"))).toBeCloseTo(0.035, 6);
  });

  test("the same every time, and only for strings", () => {
    expect(perform(run, "guitar")).toEqual(perform(run, "guitar"));
    expect(perform(run, "piano")).toEqual(run);
  });
});
