import { RealFft } from "./follow/real-fft";
import type { SpectralPeak } from "./harmonics";

const BLOCK_BINS = 64;
/** Of an exponential distribution, which is what noise power follows. */
const QUANTILE = 0.3;
const QUANTILE_OF_MEAN = -Math.log(1 - QUANTILE);
const PEAK_SNR = 12;
/** A peak this far over the noise carries no weight yet. */
const BARE_SNR = 8;
const WEIGHT_POWER = 0.35;
const FLOOR_FALL = 0.25;
const FLOOR_RISE_VOICED = 1.004;
const FLOOR_RISE = 1.06;
/** Rounding noise of 16-bit audio: nothing below it is a string. */
const SMALLEST_FLOOR = 1e-11;

/** Turns a stretch of a signal into its spectral lines, against a noise floor it learns. */
export class PeakFinder {
  readonly power: Float32Array;
  private readonly fft: RealFft;
  private readonly padded: Float32Array;
  private readonly magnitudes: Float32Array;
  private readonly floor: Float64Array;
  private readonly sorted = new Float32Array(BLOCK_BINS);
  private learned = false;

  constructor(
    readonly size: number,
    readonly rate: number,
    public bottomHz: number,
    readonly topHz: number,
  ) {
    this.fft = new RealFft(size);
    this.padded = new Float32Array(size);
    this.magnitudes = new Float32Array(size / 2);
    this.power = new Float32Array(size / 2);
    this.floor = new Float64Array(Math.ceil(size / 2 / BLOCK_BINS));
  }

  get binHz(): number {
    return this.rate / this.size;
  }

  reset() {
    this.learned = false;
  }

  /** `learn`: the window is long enough to see between the partials of a note. */
  find(samples: Float32Array, learn: boolean, voiced: boolean): SpectralPeak[] {
    const { padded, magnitudes, power, size, binHz } = this;
    const length = samples.length;
    let energy = 0;
    let gain = 0;
    for (let i = 0; i < length; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / length);
      padded[i] = samples[i] * w;
      energy += w * w;
      gain += w;
    }
    padded.fill(0, length);
    this.fft.magnitudes(padded, magnitudes);
    for (let k = 0; k < power.length; k++) {
      power[k] = magnitudes[k] ** 2 / energy;
    }
    this.updateFloor(learn, voiced);

    // From power per window energy to the power of a sine, the same for every length.
    const sine = (energy / gain ** 2) * 2;
    const last = Math.min(power.length - 2, Math.floor(this.topHz / binHz));
    const found: (SpectralPeak & { bin: number })[] = [];
    let strongest = 0;
    let clearest = PEAK_SNR * 2;
    for (
      let k = Math.max(2, Math.ceil(this.bottomHz / binHz));
      k <= last;
      k++
    ) {
      const value = power[k];
      if (value < power[k - 1] || value <= power[k + 1]) {
        continue;
      }
      const snr = value / this.floorAt(k);
      if (snr < PEAK_SNR) {
        continue;
      }
      const before = Math.log(power[k - 1] + 1e-30);
      const middle = Math.log(value);
      const after = Math.log(power[k + 1] + 1e-30);
      const shift = (before - after) / (2 * (before - 2 * middle + after));
      const bin = k + (Number.isFinite(shift) ? shift : 0);
      found.push({ bin, hz: bin * binHz, power: value * sine, snr, weight: 0 });
      strongest = Math.max(strongest, value * sine);
      clearest = Math.max(clearest, snr);
    }

    const perBin = length / size;
    const peaks: SpectralPeak[] = [];
    for (const peak of found) {
      let leaked = false;
      for (const other of found) {
        if (other.power <= peak.power * 4) {
          continue;
        }
        // Side lobes of the Hann window around a much stronger line.
        const x = Math.abs(other.bin - peak.bin) * perBin;
        const lobe = x < 1.6 ? 1 : 1 / (Math.PI * x * (x * x - 1));
        if (other.power * lobe * lobe * 2 > peak.power) {
          leaked = true;
          break;
        }
      }
      if (!leaked) {
        const { hz, power: value, snr } = peak;
        peaks.push({
          hz,
          power: value,
          snr,
          weight:
            (value / strongest) ** WEIGHT_POWER *
            (Math.log(snr / BARE_SNR) / Math.log(clearest / BARE_SNR)),
        });
      }
    }
    return peaks;
  }

  private floorAt(bin: number): number {
    const at = bin / BLOCK_BINS - 0.5;
    const index = Math.max(0, Math.min(this.floor.length - 2, Math.floor(at)));
    const share = Math.max(0, Math.min(1, at - index));
    return this.floor[index] * (1 - share) + this.floor[index + 1] * share;
  }

  private updateFloor(learn: boolean, voiced: boolean) {
    const { floor, power, sorted } = this;
    const first = !this.learned;
    if (!first && !learn) {
      return;
    }
    for (let block = 0; block < floor.length; block++) {
      const from = block * BLOCK_BINS;
      sorted.set(power.subarray(from, from + BLOCK_BINS));
      sorted.sort();
      const estimate = Math.max(
        SMALLEST_FLOOR,
        sorted[Math.floor(QUANTILE * BLOCK_BINS)] / QUANTILE_OF_MEAN,
      );
      if (first) {
        floor[block] = estimate;
      } else if (estimate < floor[block]) {
        floor[block] += FLOOR_FALL * (estimate - floor[block]);
      } else {
        floor[block] = Math.min(
          estimate,
          floor[block] * (voiced ? FLOOR_RISE_VOICED : FLOOR_RISE),
        );
      }
    }
    this.learned = true;
  }
}
