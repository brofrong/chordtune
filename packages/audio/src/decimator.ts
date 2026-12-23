/**
 * Low-passes and thins out a stream. A tuner needs nothing above 5 kHz, and at a quarter of the
 * rate the same FFT sees four times as long a stretch of the note.
 */
export class Decimator {
  private readonly taps: Float64Array;
  private readonly history: Float64Array;
  private write = 0;
  private phase = 0;

  constructor(readonly factor: number) {
    const count = factor === 1 ? 1 : factor * 16 + 1;
    this.taps = new Float64Array(count);
    this.history = new Float64Array(count);
    const cutoff = 0.42 / factor;
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const x = i - (count - 1) / 2;
      const sinc =
        x === 0
          ? 2 * cutoff
          : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
      const window =
        count === 1 ? 1 : 0.5 + 0.5 * Math.cos((2 * Math.PI * x) / (count + 1));
      this.taps[i] = sinc * window;
      sum += this.taps[i];
    }
    for (let i = 0; i < count; i++) {
      this.taps[i] /= sum;
    }
  }

  /** Hands every kept sample to `emit`. */
  push(samples: ArrayLike<number>, emit: (value: number) => void) {
    const { taps, history, factor } = this;
    const count = taps.length;
    for (let i = 0; i < samples.length; i++) {
      history[this.write] = samples[i];
      this.write = this.write + 1 === count ? 0 : this.write + 1;
      this.phase += 1;
      if (this.phase < factor) {
        continue;
      }
      this.phase = 0;
      let sum = 0;
      let at = this.write;
      for (let t = 0; t < count; t++) {
        sum += taps[t] * history[at];
        at = at + 1 === count ? 0 : at + 1;
      }
      emit(sum);
    }
  }
}
