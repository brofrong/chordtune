import { describe, expect, test } from "bun:test";

import { mulberry32 } from "../../random";
import { decodeAdpcm, encodeAdpcm } from "./adpcm";

function noiseDb(samples: Float32Array) {
  const bytes = encodeAdpcm(samples);
  expect(bytes.length).toBeLessThan(samples.length * 0.52 + 32);
  const back = decodeAdpcm(bytes, samples.length);
  let [signal, noise] = [0, 0];
  samples.forEach((x, i) => {
    signal += x * x;
    noise += (x - back[i]) ** 2;
  });
  return 10 * Math.log10(noise / signal);
}

describe("sample encoding", () => {
  test("keeps a tone clean", () => {
    const tone = Float32Array.from(
      { length: 9001 },
      (_, i) =>
        0.4 * Math.sin(i * 0.05) +
        0.2 * Math.sin(i * 0.31) * Math.exp(-i / 4000),
    );
    expect(noiseDb(tone)).toBeLessThan(-45);
  });

  test("keeps the start of a hit out of silence", () => {
    const rng = mulberry32(1);
    const hit = Float32Array.from(
      { length: 5000 },
      (_, i) => 0.9 * Math.exp(-i / 600) * (rng() * 2 - 1),
    );
    expect(noiseDb(hit)).toBeLessThan(-14);
  });

  test("silence stays silent", () => {
    const back = decodeAdpcm(encodeAdpcm(new Float32Array(3000)), 3000);
    expect(Math.max(...back.map(Math.abs))).toBeLessThan(1e-3);
  });
});
