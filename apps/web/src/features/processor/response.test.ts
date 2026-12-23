import { expect, test } from "bun:test";

import { createSlot, type FxSlot } from "@chordtune/audio";

import { frequencyResponse } from "./response";

const at = (
  slot: FxSlot,
  place: number,
  cabinet?: Float32Array<ArrayBuffer>,
) => {
  const points = frequencyResponse(
    slot,
    cabinet && { name: "own", sampleRate: 48000, samples: cabinet },
  );
  return points[Math.round(place * (points.length - 1))].db;
};

test("the curve shows what the equaliser was told", () => {
  const flat = createSlot("eq") as FxSlot;
  const boosted = createSlot("eq", { low: 9 }) as FxSlot;
  expect(at(flat, 0.5)).toBeCloseTo(0, 0);
  expect(at(boosted, 0.1) - at(flat, 0.1)).toBeGreaterThan(5);
  expect(at(boosted, 0.8) - at(flat, 0.8)).toBeLessThan(1);
});

test("a cabinet of the player's own is on the curve", () => {
  const slot = createSlot("cabinet", { cab: "user" }) as FxSlot;
  // A dull one: every next sample a little quieter.
  const dull = Float32Array.from({ length: 2000 }, (_, i) => 0.9 ** i);
  const tilt = (cabinet?: Float32Array<ArrayBuffer>) =>
    at(slot, 0.4, cabinet) - at(slot, 0.85, cabinet);
  expect(tilt(dull)).toBeGreaterThan(tilt() + 10);
});
