import { RealFft } from "../follow/real-fft";
import { centsBetween } from "../pitch";

/**
 * Offline pitch of a note whose string is known: long centred windows and a least-squares fit
 * of n·f0·√(1 + B·n²) through the partials. Shares nothing with the live analyzer but the FFT.
 */
const SIZE = 65536;
const fft = new RealFft(SIZE);
const windowed = new Float32Array(SIZE);
const spectrum = new Float32Array(SIZE / 2);

export type ReferencePoint = { hz: number; snrDb: number };

export function referencePitch(
  samples: Float32Array,
  rate: number,
  centre: number,
  expectedHz: number,
  spanSec: number,
  from = 0,
  to = samples.length,
): ReferencePoint | null {
  const span = Math.round(spanSec * rate);
  const start = Math.max(from, Math.round(centre * rate - span / 2));
  const end = Math.min(to, start + span);
  const length = end - start;
  if (length < 0.12 * rate) {
    return null;
  }
  windowed.fill(0);
  for (let i = 0; i < length; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / length);
    windowed[i] = samples[start + i] * w;
  }
  fft.magnitudes(windowed, spectrum);
  const bin = rate / SIZE;
  let f0 = expectedHz;
  let b = 6e-5;
  let snrDb = 0;
  // The search narrows as the fit improves.
  for (const cents of [90, 25, 12]) {
    const points: { n: number; f: number; weight: number }[] = [];
    snrDb = 0;
    for (let n = 1; n <= 12; n++) {
      const centreHz = n * f0 * Math.sqrt(1 + b * n * n);
      if (centreHz > 5000) {
        break;
      }
      const half = centreHz * (2 ** (cents / 1200) - 1) + 0.5 * bin;
      let best = 0;
      for (
        let k = Math.max(2, Math.floor((centreHz - half) / bin));
        k <= (centreHz + half) / bin;
        k++
      ) {
        if (
          spectrum[k] > (spectrum[best] ?? 0) &&
          spectrum[k] >= spectrum[k - 1] &&
          spectrum[k] >= spectrum[k + 1]
        ) {
          best = k;
        }
      }
      if (best === 0) {
        continue;
      }
      const around: number[] = [];
      const gap = Math.round((0.18 * f0) / bin);
      const reach = Math.round((0.42 * f0) / bin);
      for (let d = gap; d <= reach; d++) {
        around.push(spectrum[best - d] ?? 0, spectrum[best + d] ?? 0);
      }
      around.sort((x, y) => x - y);
      const noise = around[around.length >> 1] || 1e-9;
      const snr = 20 * Math.log10(spectrum[best] / noise);
      snrDb = Math.max(snrDb, snr);
      if (snr < 15) {
        continue;
      }
      const y0 = Math.log(spectrum[best - 1]);
      const y1 = Math.log(spectrum[best]);
      const y2 = Math.log(spectrum[best + 1]);
      const f = (best + (y0 - y2) / (2 * (y0 - 2 * y1 + y2))) * bin;
      points.push({ n, f, weight: (n * 10 ** (Math.min(snr, 45) / 20)) ** 2 });
    }
    if (points.length === 0) {
      return null;
    }
    // f/n = f0 + (f0·B/2)·n², a line in n²; the prior keeps B sane with few partials.
    let sw = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (const { n, f, weight } of points) {
      const x = n * n;
      const y = f / n - expectedHz;
      sw += weight;
      sx += weight * x;
      sy += weight * y;
      sxx += weight * x * x;
      sxy += weight * x * y;
    }
    const prior = (expectedHz * 6e-5) / 2;
    const stiff = sw * 25;
    sxx += stiff;
    sxy += stiff * prior;
    const slope = Math.max(0, (sw * sxy - sx * sy) / (sw * sxx - sx * sx));
    f0 = expectedHz + (sy - slope * sx) / sw;
    b = (2 * slope) / f0;
  }
  return { hz: f0 * Math.sqrt(1 + b), snrDb };
}

export function centsOff(hz: number, reference: number): number {
  return centsBetween(hz, reference);
}
