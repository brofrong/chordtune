/** Ring of past samples, read at whole or fractional distances back. */
export class DelayLine {
  private readonly data: Float32Array;
  private readonly mask: number;
  private at = 0;

  constructor(longest: number) {
    const size = 2 ** Math.ceil(Math.log2(longest + 8));
    this.data = new Float32Array(size);
    this.mask = size - 1;
  }

  /** `write` first, then `read(0)` is the sample just written. */
  write(sample: number) {
    this.at = (this.at + 1) & this.mask;
    // Echoes die out into numbers so small that the processor slows down on them.
    this.data[this.at] = sample < 1e-15 && sample > -1e-15 ? 0 : sample;
  }

  read(back: number): number {
    return this.data[(this.at - back) & this.mask];
  }

  /** Four-point interpolation: a moving delay keeps its treble and does not hiss. */
  readSmooth(back: number): number {
    const whole = Math.floor(back);
    const t = back - whole;
    const { data, mask } = this;
    const i = this.at - whole;
    const before = data[(i + 1) & mask];
    const a = data[i & mask];
    const b = data[(i - 1) & mask];
    const after = data[(i - 2) & mask];
    const slope = 0.5 * (b - before);
    const c = before - 2.5 * a + 2 * b - 0.5 * after;
    const d = 0.5 * (after - before) + 1.5 * (a - b);
    return ((d * t + c) * t + slope) * t + a;
  }

  reset() {
    this.data.fill(0);
  }
}
