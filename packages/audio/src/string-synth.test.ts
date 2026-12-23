import { describe, expect, test } from "bun:test";

import { centsBetween, detectPitchYin, midiToHz, rms } from "./pitch";
import { renderString, STRING_RATE } from "./string-synth";

const at = (sec: number) => Math.floor(sec * STRING_RATE);
const level = (samples: Float32Array, from: number, to: number) =>
  20 * Math.log10(rms(samples.subarray(at(from), at(to))) + 1e-9);

/** Level of one partial around `sec`, in dB. */
function partial(samples: Float32Array, frequency: number, sec: number) {
  const length = at(0.12);
  let re = 0;
  let im = 0;
  for (let i = 0; i < length; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length);
    const phase = (2 * Math.PI * frequency * i) / STRING_RATE;
    const sample = (samples[at(sec) + i] ?? 0) * window;
    re += sample * Math.cos(phase);
    im += sample * Math.sin(phase);
  }
  return 20 * Math.log10(Math.hypot(re, im) / length + 1e-9);
}

/** How much of the sound is above the bass: the first difference against the signal. */
function sharpness(samples: Float32Array, from: number, to: number) {
  const part = samples.subarray(at(from), at(to));
  return (
    rms(part.map((sample, i) => sample - (part[i - 1] ?? sample))) / rms(part)
  );
}

describe("renderString", () => {
  test("is in tune over the whole neck", () => {
    for (let midi = 38; midi <= 84; midi += 2) {
      const target = midiToHz(midi);
      const samples = renderString(target);
      const from = at(0.2);
      const pitch = detectPitchYin(
        samples.subarray(from, from + 4096),
        STRING_RATE,
      );
      expect(Math.abs(centsBetween(pitch.frequency ?? 0, target))).toBeLessThan(
        5,
      );
    }
  });

  test("the overtones die before the fundamental, as on a real string", () => {
    const hz = midiToHz(45);
    const samples = renderString(hz);
    const lost = (harmonic: number) =>
      partial(samples, hz * harmonic, 0.03) -
      partial(samples, hz * harmonic, 0.6);
    expect(lost(1)).toBeLessThan(12);
    expect(lost(11)).toBeGreaterThan(lost(1) + 6);
  });

  test("strings are about equally loud", () => {
    const levels = [40, 45, 50, 55, 59, 64, 76].map((midi) =>
      level(renderString(midiToHz(midi)), 0, 0.25),
    );
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(3);
  });

  test("two takes of a note differ, the same take does not", () => {
    const hz = midiToHz(52);
    expect(renderString(hz, { take: 1 })).toEqual(
      renderString(hz, { take: 1 }),
    );
    const [a, b] = [renderString(hz), renderString(hz, { take: 1 })];
    const difference = a.map((sample, i) => sample - (b[i] ?? 0));
    expect(rms(difference.subarray(0, at(0.2)))).toBeGreaterThan(
      rms(a.subarray(0, at(0.2))) * 0.1,
    );
  });

  test("a palm mute is a short note, a dead one only a knock", () => {
    const hz = midiToHz(45);
    const open = renderString(hz);
    const palm = renderString(hz, { touch: "palm" });
    const dead = renderString(hz, { touch: "dead" });
    const drop = (samples: Float32Array, sec: number) =>
      level(samples, 0, 0.03) - level(samples, sec, sec + 0.03);
    expect(drop(open, 0.3)).toBeLessThan(15);
    expect(drop(palm, 0.05)).toBeLessThan(20);
    expect(drop(palm, 0.4)).toBeGreaterThan(30);
    expect(drop(dead, 0.1)).toBeGreaterThan(30);
  });

  test("the slap is unpitched, varies between hits and clears before the next stroke", () => {
    const slap = renderString(110, { touch: "slap" });
    expect(renderString(330, { touch: "slap" })).toEqual(slap);
    expect(renderString(110, { touch: "slap", take: 1 })).not.toEqual(slap);
    expect(level(slap, 0, 0.02)).toBeGreaterThan(-25);
    expect(level(slap, 0, 0.02) - level(slap, 0.08, 0.1)).toBeGreaterThan(35);
    expect(sharpness(slap, 0, 0.02)).toBeGreaterThan(
      sharpness(renderString(110, { touch: "palm" }), 0, 0.02) * 2,
    );
  });

  test("the strongest harmonic follows the open-string recordings", () => {
    for (const [midi, harmonic] of [
      [40, 2],
      [50, 3],
      [55, 1],
    ]) {
      const hz = midiToHz(midi);
      const samples = renderString(hz);
      const levels = [1, 2, 3].map((h) => partial(samples, h * hz, 0.01));
      expect(levels.indexOf(Math.max(...levels)) + 1).toBe(harmonic);
    }
  });

  test("a legato note has no pick attack", () => {
    const hz = midiToHz(57);
    expect(
      sharpness(renderString(hz, { touch: "legato" }), 0, 0.01),
    ).toBeLessThan(sharpness(renderString(hz), 0, 0.01) * 0.7);
  });

  test("starts and ends without a click", () => {
    for (const touch of ["pick", "legato", "palm", "dead", "slap"] as const) {
      const samples = renderString(midiToHz(40), { touch });
      expect(Math.abs(samples[0] ?? 1)).toBeLessThan(0.01);
      expect(Math.abs(samples.at(-1) ?? 1)).toBeLessThan(0.001);
    }
  });

  test("a long note dies away instead of being cut off", () => {
    const samples = renderString(midiToHz(45));
    const end = samples.length / STRING_RATE;
    expect(
      level(samples, end - 0.5, end - 0.4) - level(samples, end - 0.1, end),
    ).toBeGreaterThan(12);
  });
});
