import { describe, expect, test } from "bun:test";

import { Decimator } from "./decimator";
import { rms } from "./pitch";
import { sineWave } from "./test-utils/wav";

function thin(samples: Float32Array, factor: number): number[] {
  const out: number[] = [];
  new Decimator(factor).push(samples, (value) => out.push(value));
  return out;
}

describe("Decimator", () => {
  test("keeps one sample of `factor`", () => {
    expect(thin(new Float32Array(4800), 4)).toHaveLength(1200);
  });

  test("lets the strings through and stops what would fold onto them", () => {
    const level = (hz: number) =>
      rms(thin(sineWave(hz, 48000, 9600), 4).slice(200));
    expect(level(330)).toBeCloseTo(Math.SQRT1_2, 2);
    expect(level(3000)).toBeCloseTo(Math.SQRT1_2, 1);
    expect(level(11800)).toBeLessThan(0.003);
  });

  test("a factor of one changes nothing", () => {
    expect(thin(Float32Array.from([1, 2, 3]), 1)).toEqual([1, 2, 3]);
  });
});
