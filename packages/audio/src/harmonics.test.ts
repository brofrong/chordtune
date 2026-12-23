import { describe, expect, test } from "bun:test";

import {
  findPitch,
  fitPartials,
  harmonicScore,
  partialHz,
  type SpectralPeak,
} from "./harmonics";
import { centsBetween } from "./pitch";

const RESOLUTION = 3;
const TOP = 4200;

function lines(
  f1: number,
  weights: number[],
  stiffness = 6e-5,
): SpectralPeak[] {
  return weights.flatMap((weight, i) =>
    weight > 0
      ? [
          {
            hz: partialHz(f1, i + 1, stiffness),
            power: weight ** 3,
            snr: 1e4 * weight ** 3,
            weight,
          },
        ]
      : [],
  );
}

const mix = (...groups: SpectralPeak[][]) =>
  groups.flat().sort((a, b) => a.hz - b.hz);

const find = (peaks: SpectralPeak[]) =>
  findPitch(peaks, {
    minHz: 60,
    maxHz: 1200,
    resolutionHz: RESOLUTION,
    topHz: TOP,
  })?.hz ?? 0;

describe("findPitch", () => {
  test("a low E whose fundamental a small microphone barely hears stays a low E", () => {
    const peaks = lines(82.4, [0.05, 0.6, 1, 0.8, 0.7, 0.5, 0.4]);
    expect(Math.abs(centsBetween(find(peaks), 82.4))).toBeLessThan(15);
  });

  test("a bare sine is its own first partial", () => {
    expect(find(lines(440, [1]))).toBeCloseTo(440, 0);
  });

  test("a string picked in the middle has no even partials and keeps its octave", () => {
    const peaks = lines(196, [1, 0, 0.6, 0, 0.4, 0, 0.3]);
    expect(Math.abs(centsBetween(find(peaks), 196))).toBeLessThan(15);
  });

  test("a quieter neighbour does not take over", () => {
    const peaks = mix(
      lines(110, [1, 0.8, 0.5, 0.5, 0.3]),
      lines(147, [0.4, 0.3, 0.2]),
    );
    expect(Math.abs(centsBetween(find(peaks), 110))).toBeLessThan(15);
  });

  test("the octaves on both sides explain a note worse than the note does", () => {
    const peaks = lines(110, [1, 0.8, 0.6, 0.5, 0.4, 0.3]);
    const score = (hz: number) => harmonicScore(peaks, hz, RESOLUTION, TOP);
    expect(score(110)).toBeGreaterThan(score(55) * 1.5);
    expect(score(110)).toBeGreaterThan(score(220) * 1.5);
  });
});

describe("fitPartials", () => {
  const partials = (f1: number, stiffness: number, numbers: number[]) =>
    numbers.map((n) => ({ n, hz: partialHz(f1, n, stiffness), snr: 1e4 }));

  test("a stiff string reads as its first partial, not sharp like the upper ones", () => {
    const stiffness = 1.5e-4;
    const fit = fitPartials(
      partials(82.4, stiffness, [2, 3, 4, 5, 6, 7, 8]),
      82,
      RESOLUTION,
    );
    // The eighth partial alone would say +8 cents.
    expect(Math.abs(centsBetween(fit?.hz ?? 0, 82.4))).toBeLessThan(0.7);
    expect(fit?.stiffness).toBeGreaterThan(1e-4);
  });

  test("one partial that belongs to another string is set aside", () => {
    const own = partials(110, 6e-5, [1, 2, 3, 4, 5, 6]);
    own[2] = { n: 3, hz: 330 * 2 ** (15 / 1200), snr: 1e5 };
    const fit = fitPartials(own, 110, RESOLUTION);
    expect(Math.abs(centsBetween(fit?.hz ?? 0, 110))).toBeLessThan(1);
  });

  test("less noise means a surer reading", () => {
    const at = (snr: number) =>
      fitPartials(
        partials(110, 6e-5, [1, 2, 3]).map((p) => ({ ...p, snr })),
        110,
        RESOLUTION,
      )?.sigmaCents ?? 0;
    expect(at(1e5)).toBeLessThan(at(20));
  });

  test("nothing to fit, no reading", () => {
    expect(fitPartials([], 110, RESOLUTION)).toBeNull();
  });
});
