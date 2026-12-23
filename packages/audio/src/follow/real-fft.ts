/**
 * Magnitudes of a real signal with precomputed twiddles and no allocation per call: the
 * follower runs two of these per frame on a phone. `size` is a power of two.
 */
export class RealFft {
  private readonly half: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly reversed: Uint32Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;

  constructor(readonly size: number) {
    const half = size / 2;
    this.half = half;
    this.cos = new Float64Array(half);
    this.sin = new Float64Array(half);
    for (let i = 0; i < half; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / size);
    }
    this.reversed = new Uint32Array(half);
    const bits = Math.log2(half);
    for (let i = 0; i < half; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) {
        r |= ((i >> b) & 1) << (bits - 1 - b);
      }
      this.reversed[i] = r;
    }
    this.re = new Float64Array(half);
    this.im = new Float64Array(half);
  }

  /** Fills `out` with `size / 2` magnitudes; `samples` holds `size` values. */
  magnitudes(samples: ArrayLike<number>, out: Float32Array): void {
    const { half, cos, sin, reversed, re, im } = this;
    // Even samples in the real part, odd in the imaginary: one FFT of half the size.
    for (let i = 0; i < half; i++) {
      const j = reversed[i];
      re[j] = samples[2 * i];
      im[j] = samples[2 * i + 1];
    }
    for (let span = 1; span < half; span <<= 1) {
      const stride = half / span;
      for (let k = 0; k < span; k++) {
        const wr = cos[k * stride];
        const wi = sin[k * stride];
        for (let a = k; a < half; a += span * 2) {
          const b = a + span;
          const tr = wr * re[b] - wi * im[b];
          const ti = wr * im[b] + wi * re[b];
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
    for (let k = 0; k < half; k++) {
      const m = (half - k) % half;
      const evenRe = (re[k] + re[m]) / 2;
      const evenIm = (im[k] - im[m]) / 2;
      const oddRe = (im[k] + im[m]) / 2;
      const oddIm = (re[m] - re[k]) / 2;
      const x = evenRe + cos[k] * oddRe - sin[k] * oddIm;
      const y = evenIm + cos[k] * oddIm + sin[k] * oddRe;
      out[k] = Math.sqrt(x * x + y * y);
    }
  }
}
