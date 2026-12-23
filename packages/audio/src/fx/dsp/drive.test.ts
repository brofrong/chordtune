import { describe, expect, test } from "bun:test";

import { FX_MODULES, type FxType } from "../modules";
import { createSlot, type FxSlot } from "../rig";
import { RATE, sine, through } from "../test-signals";
import { spectrumDb } from "./measure";

const SIZE = 32768;

/** Every clipping block in every voice with its gain knob at a position. */
function dirty(knob: number): { name: string; slot: FxSlot }[] {
  return (["amp", "overdrive", "distortion", "fuzz"] as const).flatMap((type) =>
    FX_MODULES[type].params.voice.options.map(({ value }) => ({
      name: `${type} ${value}`,
      slot: createSlot(type as FxType, {
        voice: value,
        [type === "amp" ? "gain" : "drive"]: knob,
      }) as FxSlot,
    })),
  );
}

/** Spectrum of a steady tone that falls exactly on a bin, and that bin. */
function toneThrough(slot: FxSlot, hz: number, amplitude: number) {
  const bin = Math.round((hz / RATE) * SIZE) | 1;
  const [out] = through([slot], sine((bin * RATE) / SIZE, amplitude));
  return { bin, spectrum: spectrumDb(out.subarray(out.length - SIZE)) };
}

/** Harmonics 2…10 against the fundamental, dB. */
function harmonics(slot: FxSlot, hz: number, amplitude: number): number {
  const { bin, spectrum } = toneThrough(slot, hz, amplitude);
  let power = 0;
  for (let h = 2; h <= 10; h++) power += 10 ** (spectrum[bin * h] / 10);
  return 10 * Math.log10(power) - spectrum[bin];
}

describe("clipping", () => {
  test("harmonics grow with the gain knob in every voice", () => {
    for (let i = 0; i < dirty(0).length; i++) {
      const [low, middle, high] = [0, 4, 9].map((knob) =>
        harmonics(dirty(knob)[i].slot, 220, 0.12),
      );
      expect(middle).toBeGreaterThanOrEqual(low - 0.5);
      // A fuzz has no clean setting: it starts out where the others end.
      expect(high).toBeGreaterThan(Math.min(low + 3, -12));
    }
  });

  test("a clean amp is clean and a high-gain amp is not", () => {
    const amp = (voice: "american" | "jazz" | "highgain", gain: number) =>
      harmonics(createSlot("amp", { voice, gain, master: 3 }), 220, 0.1);
    expect(amp("jazz", 4)).toBeLessThan(-45);
    expect(amp("american", 2)).toBeLessThan(-26);
    expect(amp("highgain", 7)).toBeGreaterThan(-12);
  });

  test("tubes add even harmonics, transistors do not", () => {
    const second = (voice: "british" | "jazz") => {
      const { bin, spectrum } = toneThrough(
        createSlot("amp", { voice, gain: 6 }),
        330,
        0.1,
      );
      return spectrum[bin * 2] - spectrum[bin];
    };
    expect(second("british")).toBeGreaterThan(-40);
    expect(second("jazz")).toBeLessThan(-100);
  });

  test("a 5 kHz sine at full gain folds back at least 65 dB down", () => {
    for (const { slot } of dirty(10)) {
      const { bin, spectrum } = toneThrough(slot, 5000, 0.3);
      let worst = -200;
      const top = Math.round((20000 / RATE) * SIZE);
      for (let b = 20; b < top; b++) {
        const beside = b % bin;
        // The harmonics themselves with the skirts of the window are not aliases.
        if (beside > 24 && beside < bin - 24) {
          worst = Math.max(worst, spectrum[b]);
        }
      }
      expect(worst - spectrum[bin]).toBeLessThan(-65);
    }
  });

  test("leaves no constant offset", () => {
    for (const { slot } of dirty(9)) {
      const [out] = through([slot], sine(200, 0.3, RATE));
      const tail = out.subarray(RATE / 2);
      const mean = tail.reduce((sum, x) => sum + x, 0) / tail.length;
      expect(Math.abs(mean)).toBeLessThan(2e-3);
    }
  });
});
