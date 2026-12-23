import { describe, expect, test } from "bun:test";

import { findTuning, frequencyToNote, midiToHz } from "@chordtune/audio";

import {
  computeReading,
  GAUGE_RANGE_CENTS,
  gaugePosition,
  IN_TUNE_CENTS,
  nextString,
  noteLabel,
  pickString,
  stringNumber,
  tuneZone,
} from "./reading";

const GUITAR = findTuning("guitar", "standard");
const CHROMATIC = findTuning("chromatic", "chromatic");

const hzAt = (midi: number, cents = 0) =>
  midiToHz(midi, 440) * 2 ** (cents / 1200);
const frame = (hz: number | null) => ({
  frequency: hz,
  note: hz == null ? null : frequencyToNote(hz, 440),
  confidence: 1,
  level: 0.1,
  attack: false,
  debug: null,
});

describe("pickString", () => {
  test("takes the nearest string", () => {
    for (const [index, midi] of GUITAR.strings.entries()) {
      expect(pickString(hzAt(midi, -90), GUITAR.strings, 440, null)).toBe(
        index,
      );
    }
  });

  test("between two strings the last one keeps the note, until it is clearly the other", () => {
    // Halfway from E2 to A2 is 250 cents.
    expect(pickString(hzAt(40, 262), GUITAR.strings, 440, null)).toBe(1);
    expect(pickString(hzAt(40, 262), GUITAR.strings, 440, 0)).toBe(0);
    expect(pickString(hzAt(40, 238), GUITAR.strings, 440, 1)).toBe(1);
    expect(pickString(hzAt(40, 300), GUITAR.strings, 440, 0)).toBe(1);
  });

  test("follows the reference pitch", () => {
    expect(pickString(midiToHz(45, 432), GUITAR.strings, 432, null)).toBe(1);
  });
});

describe("computeReading", () => {
  test("silence is no reading", () => {
    expect(computeReading(frame(null), GUITAR, null, 440)).toBeNull();
  });

  test("measures to the string, not to the nearest note", () => {
    const reading = computeReading(frame(hzAt(45, -70)), GUITAR, null, 440);
    expect(reading?.stringIndex).toBe(1);
    expect(reading?.midi).toBe(45);
    expect(reading?.cents).toBeCloseTo(-70, 3);
    expect(reading?.heardMidi).toBeNull();
  });

  test("a locked string stays the goal and the other note is named", () => {
    const reading = computeReading(frame(hzAt(40)), GUITAR, 1, 440);
    expect(reading?.stringIndex).toBe(1);
    expect(reading?.cents).toBeCloseTo(-500, 3);
    expect(reading?.heardMidi).toBe(40);
  });

  test("chromatic mode takes the note itself", () => {
    const reading = computeReading(frame(hzAt(61, 20)), CHROMATIC, null, 440);
    expect(reading).toMatchObject({
      stringIndex: null,
      midi: 61,
      heardMidi: null,
    });
    expect(reading?.cents).toBeCloseTo(20, 3);
  });
});

describe("tuneZone", () => {
  test("the same both ways", () => {
    for (const sign of [-1, 1]) {
      expect(tuneZone(sign * 2.9)).toBe("in");
      expect(tuneZone(sign * 3.5)).toBe("near");
      expect(tuneZone(sign * 13)).toBe("off");
    }
  });

  test("a zone holds on a little past its edge, but only its own", () => {
    expect(tuneZone(3.8, "in")).toBe("in");
    expect(tuneZone(3.8, "near")).toBe("near");
    expect(tuneZone(4.5, "in")).toBe("near");
    expect(tuneZone(12.8, "near")).toBe("near");
    expect(tuneZone(12.8, "off")).toBe("off");
  });
});

describe("gaugePosition", () => {
  test("grows with the error, mirrors, and ends at the edge", () => {
    let last = -1;
    for (let cents = 0; cents <= GAUGE_RANGE_CENTS; cents += 0.5) {
      const at = gaugePosition(cents);
      expect(at).toBeGreaterThan(last);
      expect(gaugePosition(-cents)).toBeCloseTo(-at, 10);
      last = at;
    }
    expect(gaugePosition(0)).toBeCloseTo(0, 10);
    expect(gaugePosition(400)).toBe(1);
    expect(gaugePosition(-400)).toBe(-1);
  });

  test("in tune stays inside the ring, out of tune is seen outside it", () => {
    expect(gaugePosition(IN_TUNE_CENTS)).toBeLessThanOrEqual(0.05);
    expect(gaugePosition(10)).toBeGreaterThan(0.3);
  });
});

describe("nextString", () => {
  test("goes on from the string at hand and comes back for the skipped ones", () => {
    expect(nextString(new Set(), null, 6)).toBe(0);
    expect(nextString(new Set([0]), 0, 6)).toBe(1);
    expect(nextString(new Set([0, 1, 2]), 1, 6)).toBe(3);
    expect(nextString(new Set([3, 4, 5]), 5, 6)).toBe(0);
  });

  test("nothing is left when all are tuned, or there are no strings", () => {
    expect(nextString(new Set([0, 1, 2, 3]), 2, 4)).toBeNull();
    expect(nextString(new Set(), null, 0)).toBeNull();
  });
});

test("the thickest string has the highest number", () => {
  expect(stringNumber(0, 6)).toBe(6);
  expect(stringNumber(5, 6)).toBe(1);
  expect(noteLabel(40)).toBe("E2");
});
