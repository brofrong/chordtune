import { describe, expect, test } from "bun:test";

import { softClip } from "./output";

describe("softClip", () => {
  test("leaves ordinary levels alone", () => {
    for (const x of [0, 0.1, -0.4, 0.6]) {
      expect(softClip(x)).toBeCloseTo(x, 9);
    }
  });

  test("never reaches full scale, however hard the strum", () => {
    let last = -1;
    for (let x = -4; x <= 4; x += 0.01) {
      const y = softClip(x);
      expect(Math.abs(y)).toBeLessThan(1);
      expect(y).toBeGreaterThan(last);
      last = y;
    }
  });
});
