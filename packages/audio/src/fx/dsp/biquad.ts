/**
 * Second-order filter for two channels, transposed direct form II. The shapes follow the Audio
 * EQ Cookbook. Coefficients may change between calls without a reset.
 */
export class Biquad {
  b0 = 1;
  b1 = 0;
  b2 = 0;
  a1 = 0;
  a2 = 0;
  private cos = 1;
  private alpha = 0;
  private readonly state = new Float64Array(4);
  /** Coefficients at the end of the previous slice. */
  private readonly was = new Float64Array(5).fill(Number.NaN);
  private moved = true;

  constructor(private readonly sampleRate: number) {}

  lowpass(hz: number, q = Math.SQRT1_2) {
    this.angle(hz, q);
    const { cos, alpha } = this;
    this.set(
      (1 - cos) / 2,
      1 - cos,
      (1 - cos) / 2,
      1 + alpha,
      -2 * cos,
      1 - alpha,
    );
  }

  highpass(hz: number, q = Math.SQRT1_2) {
    this.angle(hz, q);
    const { cos, alpha } = this;
    this.set(
      (1 + cos) / 2,
      -(1 + cos),
      (1 + cos) / 2,
      1 + alpha,
      -2 * cos,
      1 - alpha,
    );
  }

  /** 0 dB at the peak. */
  bandpass(hz: number, q: number) {
    this.angle(hz, q);
    const { cos, alpha } = this;
    this.set(alpha, 0, -alpha, 1 + alpha, -2 * cos, 1 - alpha);
  }

  peak(hz: number, q: number, db: number) {
    this.angle(hz, q);
    const { cos, alpha } = this;
    const a = 10 ** (db / 40);
    this.set(
      1 + alpha * a,
      -2 * cos,
      1 - alpha * a,
      1 + alpha / a,
      -2 * cos,
      1 - alpha / a,
    );
  }

  lowShelf(hz: number, db: number) {
    this.angle(hz, Math.SQRT1_2);
    const { cos, alpha } = this;
    const a = 10 ** (db / 40);
    const s = 2 * Math.sqrt(a) * alpha;
    this.set(
      a * (a + 1 - (a - 1) * cos + s),
      2 * a * (a - 1 - (a + 1) * cos),
      a * (a + 1 - (a - 1) * cos - s),
      a + 1 + (a - 1) * cos + s,
      -2 * (a - 1 + (a + 1) * cos),
      a + 1 + (a - 1) * cos - s,
    );
  }

  highShelf(hz: number, db: number) {
    this.angle(hz, Math.SQRT1_2);
    const { cos, alpha } = this;
    const a = 10 ** (db / 40);
    const s = 2 * Math.sqrt(a) * alpha;
    this.set(
      a * (a + 1 + (a - 1) * cos + s),
      -2 * a * (a - 1 + (a + 1) * cos),
      a * (a + 1 + (a - 1) * cos - s),
      a + 1 - (a - 1) * cos + s,
      2 * (a - 1 - (a + 1) * cos),
      a + 1 - (a - 1) * cos - s,
    );
  }

  /** `last` is false while the other channel still has to pass through the same settings. */
  run(
    samples: Float32Array | Float64Array,
    length: number,
    channel: 0 | 1 = 0,
    last = true,
  ) {
    const { b0, b1, b2, a1, a2, state, was } = this;
    const at = channel * 2;
    let s1 = state[at];
    let s2 = state[at + 1];
    if (this.moved && !Number.isNaN(was[0])) {
      // Sliding from the old coefficients to the new ones is stable and does not click.
      const scale = 1 / length;
      let c0 = was[0];
      let c1 = was[1];
      let c2 = was[2];
      let d1 = was[3];
      let d2 = was[4];
      const c0Step = (b0 - c0) * scale;
      const c1Step = (b1 - c1) * scale;
      const c2Step = (b2 - c2) * scale;
      const d1Step = (a1 - d1) * scale;
      const d2Step = (a2 - d2) * scale;
      for (let i = 0; i < length; i++) {
        c0 += c0Step;
        c1 += c1Step;
        c2 += c2Step;
        d1 += d1Step;
        d2 += d2Step;
        const x = samples[i];
        const y = c0 * x + s1;
        s1 = c1 * x - d1 * y + s2;
        s2 = c2 * x - d2 * y;
        samples[i] = y;
      }
    } else {
      for (let i = 0; i < length; i++) {
        const x = samples[i];
        const y = b0 * x + s1;
        s1 = b1 * x - a1 * y + s2;
        s2 = b2 * x - a2 * y;
        samples[i] = y;
      }
    }
    if (last && this.moved) {
      was[0] = b0;
      was[1] = b1;
      was[2] = b2;
      was[3] = a1;
      was[4] = a2;
      this.moved = false;
    }
    state[at] = Math.abs(s1) < 1e-20 ? 0 : s1;
    state[at + 1] = Math.abs(s2) < 1e-20 ? 0 : s2;
  }

  reset() {
    this.state.fill(0);
    this.was.fill(Number.NaN);
    this.moved = true;
  }

  private angle(hz: number, q: number) {
    const w =
      (2 * Math.PI * Math.min(hz, this.sampleRate * 0.49)) / this.sampleRate;
    this.cos = Math.cos(w);
    this.alpha = Math.sin(w) / (2 * q);
  }

  private set(
    b0: number,
    b1: number,
    b2: number,
    a0: number,
    a1: number,
    a2: number,
  ) {
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
    this.moved = true;
  }
}
