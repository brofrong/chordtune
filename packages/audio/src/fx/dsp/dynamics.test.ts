import { describe, expect, test } from "bun:test";

import { createRig, createSlot } from "../rig";
import { play, RATE, sine, through } from "../test-signals";
import { RigEngine } from "./engine";
import { dbToGain, gainToDb } from "./math";

const peakOf = (samples: Float32Array) =>
  samples.reduce((most, x) => Math.max(most, Math.abs(x)), 0);

/** Settled level of a tone at the output for a level at the input, dB of peak. */
function curve(slot: Parameters<typeof through>[0][number], db: number) {
  const [out] = through([slot], sine(1000, dbToGain(db), RATE));
  return gainToDb(peakOf(out.subarray(RATE / 2)));
}

describe("compressor", () => {
  const slot = createSlot("compressor", {
    threshold: -30,
    ratio: 4,
    gain: 0,
    attack: 5,
    release: 400,
  });

  test("leaves what is under the threshold", () => {
    expect(curve(slot, -50)).toBeCloseTo(-50, 1);
  });

  test("4:1 lets 12 dB more in give about 3 dB more out", () => {
    const rise = curve(slot, -6) - curve(slot, -18);
    expect(rise).toBeGreaterThan(2.7);
    expect(rise).toBeLessThan(3.4);
  });

  test("the attack passes before the gain comes down", () => {
    const [out] = through([slot], sine(1000, 0.5, RATE));
    const start = peakOf(out.subarray(0, 96));
    const later = peakOf(out.subarray(RATE / 2));
    expect(gainToDb(start / later)).toBeGreaterThan(6);
  });
});

describe("gate", () => {
  const slot = createSlot("gate", { threshold: -50, range: 60, release: 60 });

  test("turns hum down by its range and leaves notes alone", () => {
    expect(curve(slot, -56)).toBeLessThan(-110);
    expect(curve(slot, -40)).toBeCloseTo(-40, 1);
  });

  test("opens within 3 ms and holds between the two thresholds", () => {
    const input = sine(1000, dbToGain(-20), RATE);
    // Quiet, loud, then a level that would not open it but keeps it open.
    for (let i = 0; i < RATE; i++) {
      input[i] *= i < RATE / 4 ? 0.001 : i < RATE / 2 ? 1 : dbToGain(-33);
    }
    const engine = new RigEngine(RATE, createRig([slot]));
    const [out] = play(engine, input);
    const from = RATE / 4;
    expect(
      peakOf(out.subarray(from + 144, from + 288)) / dbToGain(-20),
    ).toBeGreaterThan(0.95);
    expect(gainToDb(peakOf(out.subarray(RATE - 4800)))).toBeCloseTo(-53, 0);
  });

  test("reports its state", () => {
    const meter = { input: 0, output: 0, gateOpen: null, limiting: 0 };
    const engine = new RigEngine(RATE, createRig([slot]));
    play(engine, sine(1000, 0.0001, 4800));
    expect(engine.readMeter(meter).gateOpen).toBe(false);
    play(engine, sine(1000, 0.1, 4800));
    expect(engine.readMeter(meter).gateOpen).toBe(true);
    engine.setEnabled("gate", false);
    expect(engine.readMeter(meter).gateOpen).toBeNull();
  });
});

describe("limiter", () => {
  test("holds the ceiling of the output block on every sample", () => {
    for (const ceiling of [-1, -6, -18]) {
      const [left, right] = through(
        [createSlot("output", { level: 24, ceiling })],
        sine(97, 1, RATE),
      );
      expect(peakOf(left)).toBeLessThanOrEqual(dbToGain(ceiling) + 1e-6);
      expect(peakOf(right)).toBeLessThanOrEqual(dbToGain(ceiling) + 1e-6);
      expect(peakOf(left)).toBeGreaterThan(dbToGain(ceiling) * 0.97);
    }
  });

  test("the engine never goes over 0.98 even without an output block", () => {
    const [out] = through(
      [createSlot("eq", { level: 24, low: 15 })],
      sine(100, 1, RATE),
    );
    expect(peakOf(out)).toBeLessThanOrEqual(0.9801);
  });
});
