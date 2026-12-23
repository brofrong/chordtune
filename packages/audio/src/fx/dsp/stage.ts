import {
  hardClipBetween,
  lopsidedClipBetween,
  smoothing,
  softClip,
} from "./math";

export type StageSpec = {
  /** What the coupling capacitor lets through before the gain, Hz. */
  highpass: number;
  /** What is left of the top after it, Hz. */
  lowpass: number;
  gain: number;
  /**
   * Operating point off centre. The two halves of the wave then clip differently, which adds
   * the even harmonics that sound warm.
   */
  bias?: number;
  /** How far the lower half reaches, compared to 1 of the upper. */
  floor?: number;
  hard?: boolean;
};

/** One tube, transistor or pair of diodes with the filters around it. */
export class Stage {
  private readonly high: number;
  private readonly low: number;
  private readonly bias: number;
  private readonly rest: number;
  private readonly floor: number;
  private readonly hard: boolean;
  private slow = 0;
  private last: number;
  private out = 0;

  constructor(
    readonly spec: StageSpec,
    rate: number,
  ) {
    this.high = smoothing(1 / (2 * Math.PI * spec.highpass), rate);
    this.low = smoothing(1 / (2 * Math.PI * spec.lowpass), rate);
    this.bias = spec.bias ?? 0;
    this.floor = spec.floor ?? 1;
    this.rest =
      this.bias >= 0
        ? softClip(this.bias)
        : this.floor * softClip(this.bias / this.floor);
    this.last = this.bias;
    this.hard = spec.hard ?? false;
  }

  /** The gain moves in a straight line over the block, so a turned knob does not crackle. */
  run(samples: Float64Array, length: number, from: number, to: number) {
    const { high, low, bias, rest, floor } = this;
    const step = (to - from) / length;
    let { slow, last, out } = this;
    let gain = from;
    if (this.hard) {
      for (let i = 0; i < length; i++) {
        const x = samples[i];
        slow += high * (x - slow);
        gain += step;
        const v = (x - slow) * gain;
        out += low * (hardClipBetween(last, v) - out);
        last = v;
        samples[i] = out;
      }
    } else {
      for (let i = 0; i < length; i++) {
        const x = samples[i];
        slow += high * (x - slow);
        gain += step;
        const v = (x - slow) * gain + bias;
        out += low * (lopsidedClipBetween(last, v, floor) - rest - out);
        last = v;
        samples[i] = out;
      }
    }
    this.slow = Math.abs(slow) < 1e-20 ? 0 : slow;
    this.last = last;
    this.out = Math.abs(out) < 1e-20 ? 0 : out;
  }

  reset() {
    this.slow = 0;
    this.last = this.bias;
    this.out = 0;
  }
}

/** Takes the constant offset off, which lopsided clipping leaves behind. */
export class DcBlocker {
  private readonly step: number;
  private slow = 0;

  constructor(sampleRate: number, hz = 12) {
    this.step = smoothing(1 / (2 * Math.PI * hz), sampleRate);
  }

  run(samples: Float32Array, length: number) {
    let { slow } = this;
    for (let i = 0; i < length; i++) {
      slow += this.step * (samples[i] - slow);
      samples[i] -= slow;
    }
    this.slow = Math.abs(slow) < 1e-20 ? 0 : slow;
  }

  reset() {
    this.slow = 0;
  }
}

/** Fewer doublings are needed when the interface already runs at 88.2 or 96 kHz. */
export function oversamplingFor(factor: number, sampleRate: number): number {
  return sampleRate >= 176000
    ? Math.max(1, factor / 4)
    : sampleRate >= 88000
      ? Math.max(1, factor / 2)
      : factor;
}
