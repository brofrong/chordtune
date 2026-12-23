import { describe, expect, test } from "bun:test";

import {
  HEADSTOCK_WIDTH,
  headstockPegs,
  NUT_Y,
  pegRadius,
} from "./headstock-layout";

describe("headstockPegs", () => {
  test("a guitar has three a side, the thickest string nearest to the nut on the left", () => {
    const pegs = headstockPegs(6);
    expect(pegs.map(({ side }) => side)).toEqual([
      "left",
      "left",
      "left",
      "right",
      "right",
      "right",
    ]);
    const [low, , d, g, , high] = pegs;
    expect(low?.y).toBe(high?.y as number);
    expect(d?.y).toBe(g?.y as number);
    expect(low?.y).toBeGreaterThan(d?.y as number);
  });

  for (const count of [3, 4, 5, 6, 7, 8]) {
    test(`${count} strings: pegs keep apart, strings do not cross`, () => {
      const pegs = headstockPegs(count);
      const radius = pegRadius(count);
      expect(pegs).toHaveLength(count);
      for (const [index, peg] of pegs.entries()) {
        expect(peg.y + radius).toBeLessThan(NUT_Y);
        expect(peg.x - radius).toBeGreaterThan(0);
        expect(peg.x + radius).toBeLessThan(HEADSTOCK_WIDTH);
        for (const value of [peg.y, peg.postX, peg.nutX, peg.width]) {
          expect(Math.round(value * 100) / 100).toBe(value);
        }
        const next = pegs[index + 1];
        if (!next) {
          continue;
        }
        expect(next.nutX).toBeGreaterThan(peg.nutX);
        expect(next.width).toBeLessThan(peg.width);
        expect(next.postX).toBeGreaterThan(peg.postX);
        if (next.side === peg.side) {
          expect(Math.abs(next.y - peg.y)).toBeGreaterThan(radius * 2);
        }
      }
    });
  }
});
