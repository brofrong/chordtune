/** Helpers for the tests and the preset renders: what a signal looks like in numbers. */
import { Fft } from "./fft";

/** Level of one frequency in dB relative to full scale, over the whole signal with a window. */
export function toneDb(
  samples: ArrayLike<number>,
  hz: number,
  sampleRate: number,
): number {
  let re = 0;
  let im = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / samples.length;
    // Blackman-Harris: leakage stays 92 dB down.
    const w =
      0.35875 -
      0.48829 * Math.cos(2 * Math.PI * t) +
      0.14128 * Math.cos(4 * Math.PI * t) -
      0.01168 * Math.cos(6 * Math.PI * t);
    const a = (2 * Math.PI * hz * i) / sampleRate;
    re += samples[i] * w * Math.cos(a);
    im += samples[i] * w * Math.sin(a);
    sum += w;
  }
  return 20 * Math.log10((2 * Math.hypot(re, im)) / sum + 1e-12);
}

/** Magnitudes in dB of a windowed stretch whose length is a power of two. */
export function spectrumDb(samples: ArrayLike<number>): Float64Array {
  const size = samples.length;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let sum = 0;
  for (let i = 0; i < size; i++) {
    const t = i / size;
    const w =
      0.35875 -
      0.48829 * Math.cos(2 * Math.PI * t) +
      0.14128 * Math.cos(4 * Math.PI * t) -
      0.01168 * Math.cos(6 * Math.PI * t);
    re[i] = samples[i] * w;
    sum += w;
  }
  new Fft(size).forward(re, im);
  return Float64Array.from(
    { length: size / 2 },
    (_, i) => 20 * Math.log10((2 * Math.hypot(re[i], im[i])) / sum + 1e-12),
  );
}

export function rms(samples: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/**
 * Loudness in LUFS after ITU-R BS.1770 with its gating, so that tones with different spectra
 * can be levelled against each other.
 */
export function loudness(
  channels: readonly Float32Array[],
  sampleRate: number,
): number {
  const block = Math.round(0.4 * sampleRate);
  const hop = Math.round(block / 4);
  const length = channels[0].length;
  const weighted = channels.map((samples) => kWeight(samples, sampleRate));
  const powers: number[] = [];
  for (let from = 0; from + block <= length; from += hop) {
    let power = 0;
    for (const samples of weighted) {
      let sum = 0;
      for (let i = from; i < from + block; i++) sum += samples[i] * samples[i];
      power += sum / block;
    }
    powers.push(power);
  }
  const mean = (list: number[]) =>
    list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  const lufs = (power: number) => -0.691 + 10 * Math.log10(power + 1e-15);
  const audible = powers.filter((p) => lufs(p) > -70);
  const gate = lufs(mean(audible)) - 10;
  return lufs(mean(audible.filter((p) => lufs(p) > gate)));
}

function kWeight(samples: Float32Array, rate: number): Float64Array {
  const out = Float64Array.from(samples);
  const run = (
    b0: number,
    b1: number,
    b2: number,
    a0: number,
    a1: number,
    a2: number,
  ) => {
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < out.length; i++) {
      const x = out[i];
      const y = (b0 * x + s1) / a0;
      s1 = b1 * x - a1 * y + s2;
      s2 = b2 * x - a2 * y;
      out[i] = y;
    }
  };
  let k = Math.tan((Math.PI * 1681.974450955533) / rate);
  let q = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  run(
    vh + (vb * k) / q + k * k,
    2 * (k * k - vh),
    vh - (vb * k) / q + k * k,
    1 + k / q + k * k,
    2 * (k * k - 1),
    1 - k / q + k * k,
  );
  k = Math.tan((Math.PI * 38.13547087602444) / rate);
  q = 0.5003270373238773;
  const a0 = 1 + k / q + k * k;
  run(a0, -2 * a0, a0, a0, 2 * (k * k - 1), 1 - k / q + k * k);
  return out;
}
