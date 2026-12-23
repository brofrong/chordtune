import { describe, expect, test } from "bun:test";

import { SampleRing, toMono } from "./pcm";

describe("toMono", () => {
  test("keeps the first channel of an interleaved recording", () => {
    expect(
      Array.from(toMono(Float32Array.from([1, 2, 3, 4, 5, 6]), 2)),
    ).toEqual([1, 3, 5]);
  });

  test("hands a mono recording back as it is", () => {
    const samples = Float32Array.from([1, 2]);
    expect(toMono(samples, 1)).toBe(samples);
  });
});

describe("SampleRing", () => {
  test("a snapshot has the samples in order, the newest last", () => {
    const ring = new SampleRing(4);
    const out = new Float32Array(4);
    ring.push([1, 2, 3]);
    expect(ring.snapshot(out)).toBe(3);
    ring.push([4, 5, 6]);
    expect(ring.snapshot(out)).toBe(4);
    expect(Array.from(out)).toEqual([3, 4, 5, 6]);
  });
});
