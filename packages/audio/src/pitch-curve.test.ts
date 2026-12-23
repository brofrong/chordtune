import { describe, expect, test } from "bun:test";

import { pitchCurve } from "./pitch-curve";

describe("pitchCurve", () => {
  test("a plain note needs none", () => {
    expect(pitchCurve({}, 3)).toEqual([]);
  });

  test("a bend is given as playback rates", () => {
    const curve = pitchCurve(
      {
        bend: [
          { time: 0, semitones: 0 },
          { time: 0.3, semitones: 12 },
        ],
      },
      3,
    );
    expect(curve[0]).toEqual({ time: 0, rate: 1 });
    expect(curve.at(-1)).toEqual({ time: 0.3, rate: 2 });
    expect(curve.find((point) => point.time >= 0.15)?.rate).toBeCloseTo(
      Math.SQRT2,
      1,
    );
  });

  test("vibrato sways above the note, after a moment, to the end", () => {
    const curve = pitchCurve({ vibrato: true }, 2);
    const early = curve.filter((point) => point.time <= 0.1);
    expect(early.every((point) => point.rate === 1)).toBe(true);
    const rates = curve.map((point) => point.rate);
    expect(Math.min(...rates)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...rates)).toBeGreaterThan(1.01);
    expect(Math.max(...rates)).toBeLessThan(1.04);
    expect(curve.at(-1)?.time).toBeCloseTo(2, 1);
  });

  test("vibrato rides on a bend", () => {
    const curve = pitchCurve(
      { vibrato: true, bend: [{ time: 0, semitones: 12 }] },
      1,
    );
    expect(curve.every((point) => point.rate >= 2)).toBe(true);
  });
});
