import { expect, test } from "bun:test";

import { suggestInputGainDb } from "./level";

test("input gain brings hard strums to the reference level", () => {
  expect(suggestInputGainDb(10 ** (-22 / 20))).toBeCloseTo(12);
  // Read through 12 dB of gain already, the level is right.
  expect(suggestInputGainDb(10 ** (-10 / 20), 12)).toBeCloseTo(12);
  expect(suggestInputGainDb(1)).toBeCloseTo(-10);
  expect(suggestInputGainDb(0, 5)).toBe(5);
  expect(suggestInputGainDb(0.001)).toBe(36);
});
