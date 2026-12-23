import { describe, expect, test } from "bun:test";

import { mulberry32 } from "../../random";
import { createSlot } from "../rig";
import { click, RATE, through } from "../test-signals";
import { CAB_NAMES, cabCurveDb, cabImpulse, prepareImpulse } from "./cab-ir";
import { Convolver } from "./convolver";
import { spectrumDb } from "./measure";

/** Level around a frequency, over a third of an octave, so single ripples do not count. */
function bandDb(impulse: Float32Array, hz: number, rate: number): number {
  let power = 0;
  let count = 0;
  for (let f = hz / 1.12; f <= hz * 1.12; f *= 1.01, count++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < impulse.length; i++) {
      re += impulse[i] * Math.cos((2 * Math.PI * f * i) / rate);
      im += impulse[i] * Math.sin((2 * Math.PI * f * i) / rate);
    }
    power += re * re + im * im;
  }
  return 10 * Math.log10(power / count);
}

describe("cabinets", () => {
  test("follow their curves within 4 dB at 44.1, 48 and 96 kHz", () => {
    for (const rate of [44100, 48000, 96000]) {
      for (const name of CAB_NAMES) {
        const impulse = cabImpulse(name, rate);
        const base = bandDb(impulse, 1000, rate) - cabCurveDb(name, 1000);
        for (const hz of [100, 200, 500, 2000, 3000, 5000, 7000]) {
          const off = bandDb(impulse, hz, rate) - base - cabCurveDb(name, hz);
          expect(Math.abs(off)).toBeLessThan(4);
        }
      }
    }
  });

  test("guitar speakers drop at least 18 dB from their peak by 8 kHz", () => {
    for (const name of ["british-4x12", "modern-4x12", "tweed-1x12"] as const) {
      const impulse = cabImpulse(name, RATE);
      expect(
        bandDb(impulse, 2500, RATE) - bandDb(impulse, 8000, RATE),
      ).toBeGreaterThan(18);
    }
  });

  test("add no delay: a third of the energy is out within a millisecond", () => {
    for (const name of ["american-2x12", "modern-4x12"] as const) {
      const impulse = cabImpulse(name, RATE);
      const energy = (to: number) =>
        impulse.subarray(0, to).reduce((sum, x) => sum + x * x, 0);
      expect(energy(48) / energy(impulse.length)).toBeGreaterThan(0.33);
    }
  });
});

describe("Convolver", () => {
  test("equals the convolution written out, in both channels, from the first sample", () => {
    const rng = mulberry32(3);
    const noise = (n: number) =>
      Float32Array.from({ length: n }, () => rng() * 2 - 1);
    const impulse = noise(1000);
    const left = noise(2000);
    const right = noise(2000);
    const plain = (x: Float32Array) =>
      x.map((_, i) => {
        let sum = 0;
        for (let k = 0; k <= Math.min(i, 999); k++)
          sum += impulse[k] * x[i - k];
        return sum;
      });
    const expected = [plain(left), plain(right)];
    const convolver = new Convolver(impulse);
    for (let from = 0; from < 2000; from += 37) {
      convolver.process(
        left.subarray(from, from + 37),
        right.subarray(from, from + 37),
        Math.min(37, 2000 - from),
      );
    }
    for (let i = 0; i < 2000; i++) {
      expect(Math.abs(left[i] - expected[0][i])).toBeLessThan(1e-4);
      expect(Math.abs(right[i] - expected[1][i])).toBeLessThan(1e-4);
    }
  });
});

describe("own impulse response", () => {
  test("loses its silent start and keeps its spectrum when resampled", () => {
    const from = 44100;
    const cab = cabImpulse("modern-4x12", from);
    const file = new Float32Array(cab.length + 500);
    file.set(cab, 500);
    const ready = prepareImpulse(file, from, RATE);
    expect(Math.abs(ready[0])).toBeGreaterThan(0);
    const base = bandDb(ready, 1000, RATE) - bandDb(cab, 1000, from);
    for (const hz of [120, 500, 2500, 6000]) {
      const off = bandDb(ready, hz, RATE) - bandDb(cab, hz, from) - base;
      expect(Math.abs(off)).toBeLessThan(1);
    }
  });

  test("survives garbage", () => {
    expect([...prepareImpulse(new Float32Array(10), 44100, RATE)]).toEqual([1]);
    const broken = Float32Array.of(
      1,
      Number.NaN,
      0.5,
      Number.POSITIVE_INFINITY,
    );
    expect(prepareImpulse(broken, 44100, RATE).every(Number.isFinite)).toBe(
      true,
    );
  });

  test("a user cabinet without one passes the sound on", () => {
    const [out] = through(
      [createSlot("cabinet", { cab: "user", highCut: 20000, lowCut: 20 })],
      click(8192),
    );
    const spectrum = spectrumDb(
      Float32Array.from({ length: 8192 }, (_, i) => out[(i + 4096) % 8192]),
    );
    const at = (hz: number) => spectrum[Math.round((hz / RATE) * 8192)];
    expect(Math.abs(at(300) - at(5000))).toBeLessThan(1.5);
  });
});
