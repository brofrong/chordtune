import { describe, expect, test } from "bun:test";

import {
  GUITAR_TUNINGS,
  parseAlphaTex,
  refretBlock,
} from "@chordtune/chord-sheet";

import { scheduleTab } from "./tab-schedule";

const block = (source: string) => parseAlphaTex(source.split("\n")).block;

describe("scheduleTab", () => {
  test("pitch from the string, fret and capo; time from the durations", () => {
    const notes = scheduleTab(block(":8 0.6 5.3 (0.5 2.4).4"), {
      bpm: 60,
      capo: 2,
    });
    expect(notes.map((n) => [n.time, n.midi, n.string])).toEqual([
      [0, 42, 6],
      [0.5, 62, 3],
      [1, 47, 5],
      [1, 54, 4],
    ]);
  });

  test("ties ring on, dead notes and palm mute are muted, legato is softer", () => {
    const notes = scheduleTab(block("3.3{h} 5.3 -.3 x.6 0.6{pm}"), { bpm: 60 });
    expect(notes.map((n) => [n.time, n.midi, n.muted])).toEqual([
      [0, 58, false],
      [1, 60, false],
      [3, 40, true],
      [4, 40, true],
    ]);
    expect(notes[1]?.gain ?? 1).toBeLessThan(notes[0]?.gain ?? 0);
    expect(notes[1]?.legato).toBe(true);
  });

  test("notes the capo made unplayable can be left out", () => {
    const { block: moved } = refretBlock(
      block("0.6 7.1"),
      GUITAR_TUNINGS.standard,
      0,
      5,
    );
    expect(moved.bars[0]?.beats[0]?.notes[0]?.unreachable).toBe(true);
    const times = (skipUnreachable?: boolean) =>
      scheduleTab(moved, { bpm: 60, capo: 5, skipUnreachable }).map(
        (n) => n.time,
      );
    expect(times()).toEqual([0, 1]);
    expect(times(true)).toEqual([1]);
  });

  test("repeats play again", () => {
    expect(
      scheduleTab(block("\\ro 0.6.2 \\rc 2"), { bpm: 60 }).map((n) => n.time),
    ).toEqual([0, 2]);
  });

  test("a slide glides into the next note, which is not picked again", () => {
    const notes = scheduleTab(block("7.2{sl} 9.2"), { bpm: 60 });
    expect(notes[0]?.bend).toEqual([
      { time: expect.closeTo(0.85, 9), semitones: 0 },
      { time: 1, semitones: 2 },
    ]);
    expect(notes[0]?.legato).toBeUndefined();
    expect(notes[1]?.legato).toBe(true);
  });

  test("a slide from a tied note glides at the end of the tie", () => {
    const notes = scheduleTab(block("7.2 -.2{sl} 5.2"), { bpm: 60 });
    expect(notes).toHaveLength(2);
    expect(notes[0]?.bend?.at(-1)).toEqual({ time: 2, semitones: -2 });
  });

  test("a slide with nothing to reach stays put", () => {
    const notes = scheduleTab(block("7.2{sl} r 9.2 7.2{sl} x.2"), { bpm: 60 });
    expect(notes.map((n) => n.bend)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(notes[1]?.legato).toBeUndefined();
  });

  test("a bend takes quarter tones and is quick even in a long note", () => {
    const notes = scheduleTab(block("7.2.1{b (0 4)} 7.2.8{b (0 4 0)}"), {
      bpm: 60,
    });
    expect(notes[0]?.bend).toEqual([
      { time: 0, semitones: 0 },
      { time: expect.closeTo(0.3, 9), semitones: 2 },
    ]);
    expect(
      notes[1]?.bend?.map((point) => [point.time, point.semitones]),
    ).toEqual([
      [0, 0],
      [0.25, 2],
      [0.5, 0],
    ]);
  });

  test("a slide after a bend leaves from the bent pitch", () => {
    const notes = scheduleTab(block("7.2{b (0 4) sl} 10.2"), { bpm: 60 });
    expect(notes[0]?.bend?.map((point) => point.semitones)).toEqual([
      0, 2, 2, 3,
    ]);
  });

  test("vibrato and dead notes are marked", () => {
    const notes = scheduleTab(block("7.2{v} x.2 7.2{pm}"), { bpm: 60 });
    expect(notes.map((n) => [n.vibrato, n.muted, n.dead])).toEqual([
      [true, false, undefined],
      [undefined, true, true],
      [undefined, true, undefined],
    ]);
  });

  test("a hammer-on softens only the very next beat, not a later one across rests", () => {
    const notes = scheduleTab(block("3.3{h} r r 5.3"), { bpm: 60 });
    expect(notes.map((n) => n.time)).toEqual([0, 3]);
    expect(notes[1]?.gain).toEqual(notes[0]?.gain);
  });
});

test("open strings of the given tuning", () => {
  const notes = scheduleTab(block("0.6 0.1"), {
    bpm: 60,
    strings: GUITAR_TUNINGS["drop-d"],
  });
  expect(notes.map((note) => note.midi)).toEqual([38, 64]);
});
