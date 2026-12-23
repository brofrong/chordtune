import { describe, expect, test } from "bun:test";

import { levelRecording, toLoop } from "./phrases";

const RATE = 8000;
const tone = (sec: number, amp: number) =>
  Float32Array.from(
    { length: sec * RATE },
    (_, i) => amp * Math.sin((2 * Math.PI * 200 * i) / RATE),
  );
const peakOf = (samples: Float32Array) =>
  samples.reduce((peak, x) => Math.max(peak, Math.abs(x)), 0);

test("what rings after the last bar is heard at the start of the next round", () => {
  const samples = new Float32Array(9 * RATE);
  samples[8 * RATE + 10] = 0.5;
  const loop = toLoop(samples, "riff", RATE);
  expect(loop).toHaveLength(8 * RATE);
  expect(loop[10]).toBeCloseTo(0.5, 5);
});

describe("the player's own recording", () => {
  test("comes to the level of the presets from the louder side", () => {
    const own = levelRecording([tone(2, 0.001), tone(2, 0.05)], RATE);
    expect(20 * Math.log10(peakOf(own))).toBeCloseTo(-10, 0);
  });

  test("starts and ends in silence, so the loop does not click", () => {
    const own = levelRecording([tone(1, 0.4).fill(0.4)], RATE);
    expect(own[0]).toBe(0);
    expect(own.at(-1)).toBe(0);
  });

  test("silence stays silence", () => {
    expect(peakOf(levelRecording([new Float32Array(RATE)], RATE))).toBe(0);
  });
});
