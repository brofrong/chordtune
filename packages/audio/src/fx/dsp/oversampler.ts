import { SLICE } from "./math";

/**
 * Raises the rate before a distortion and lowers it after, so the harmonics it makes above the
 * audible range are filtered out instead of folding back as whistles. Each doubling is a pair of
 * allpass chains (an elliptic half-band filter), which costs little and delays the lows by well
 * under a tenth of a millisecond, unlike a linear-phase filter.
 */
export class Oversampler {
  /** The raised-rate signal of the last `up`, to be shaped in place. */
  readonly buffer: Float64Array;
  private readonly stages: HalfBand[];
  private readonly levels: Float64Array[];

  /** `factor` is 1, 2, 4 or 8. */
  constructor(readonly factor: number) {
    const count = Math.round(Math.log2(factor));
    this.stages = STAGES.slice(0, count).map(
      ({ coefficients, transition }) => new HalfBand(coefficients, transition),
    );
    this.levels = Array.from(
      { length: count + 1 },
      (_, i) => new Float64Array(SLICE << i),
    );
    this.buffer = this.levels[count];
  }

  /** Fills `buffer` and returns how many samples are in it. */
  up(input: Float32Array, length: number): number {
    const first = this.levels[0];
    for (let i = 0; i < length; i++) {
      first[i] = input[i];
    }
    let n = length;
    for (let s = 0; s < this.stages.length; s++) {
      this.stages[s].up(this.levels[s], this.levels[s + 1], n);
      n *= 2;
    }
    return n;
  }

  down(output: Float32Array, length: number) {
    for (let s = this.stages.length - 1; s >= 0; s--) {
      this.stages[s].down(this.levels[s + 1], this.levels[s], length << s);
    }
    const first = this.levels[0];
    for (let i = 0; i < length; i++) {
      output[i] = first[i];
    }
  }

  reset() {
    for (const stage of this.stages) {
      stage.reset();
    }
  }
}

/** Only the first doubling has to be steep: later ones have an empty octave to fall in. */
const STAGES = [
  { coefficients: 8, transition: 0.055 },
  { coefficients: 4, transition: 0.26 },
  { coefficients: 3, transition: 0.37 },
];

class HalfBand {
  private readonly even: number[];
  private readonly odd: number[];
  private readonly upEven: Float64Array;
  private readonly upOdd: Float64Array;
  private readonly downEven: Float64Array;
  private readonly downOdd: Float64Array;
  private readonly a = new Float64Array(SLICE * 4);
  private readonly b = new Float64Array(SLICE * 4);

  constructor(count: number, transition: number) {
    const all = halfBandCoefficients(count, transition);
    this.even = all.filter((_, i) => i % 2 === 0);
    this.odd = all.filter((_, i) => i % 2 === 1);
    this.upEven = new Float64Array(this.even.length * 2);
    this.upOdd = new Float64Array(this.odd.length * 2);
    this.downEven = new Float64Array(this.even.length * 2);
    this.downOdd = new Float64Array(this.odd.length * 2);
  }

  up(input: Float64Array, output: Float64Array, length: number) {
    const { a, b } = this;
    for (let i = 0; i < length; i++) {
      a[i] = input[i];
      b[i] = input[i];
    }
    allpass(a, length, this.even, this.upEven);
    allpass(b, length, this.odd, this.upOdd);
    for (let i = 0; i < length; i++) {
      output[2 * i] = a[i];
      output[2 * i + 1] = b[i];
    }
  }

  down(input: Float64Array, output: Float64Array, length: number) {
    const { a, b } = this;
    for (let i = 0; i < length; i++) {
      a[i] = input[2 * i + 1];
      b[i] = input[2 * i];
    }
    allpass(a, length, this.even, this.downEven);
    allpass(b, length, this.odd, this.downOdd);
    for (let i = 0; i < length; i++) {
      output[i] = 0.5 * (a[i] + b[i]);
    }
  }

  reset() {
    this.upEven.fill(0);
    this.upOdd.fill(0);
    this.downEven.fill(0);
    this.downOdd.fill(0);
  }
}

/** A chain of first-order allpasses, one after another over the whole block. */
function allpass(
  samples: Float64Array,
  length: number,
  coefficients: readonly number[],
  state: Float64Array,
) {
  for (let c = 0; c < coefficients.length; c++) {
    const k = coefficients[c];
    let x1 = state[2 * c];
    let y1 = state[2 * c + 1];
    for (let i = 0; i < length; i++) {
      const x = samples[i];
      y1 = k * (x - y1) + x1;
      x1 = x;
      samples[i] = y1;
    }
    state[2 * c] = x1;
    state[2 * c + 1] = Math.abs(y1) < 1e-20 ? 0 : y1;
  }
}

/**
 * Elliptic half-band design by Valenzuela and Constantinides, the way Laurent de Soras' HIIR
 * computes it. `transition` is the width of the slope around a quarter of the higher rate.
 */
export function halfBandCoefficients(
  count: number,
  transition: number,
): number[] {
  const k = Math.tan(((1 - transition * 2) * Math.PI) / 4) ** 2;
  const root = (1 - k * k) ** 0.25;
  const e = (0.5 * (1 - root)) / (1 + root);
  const e4 = e ** 4;
  const q = e * (1 + e4 * (2 + e4 * (15 + 150 * e4)));
  const order = count * 2 + 1;
  return Array.from({ length: count }, (_, index) => {
    const c = index + 1;
    let top = 0;
    for (let i = 0, sign = 1; i < 12; i++, sign = -sign) {
      top +=
        sign *
        q ** (i * (i + 1)) *
        Math.sin(((i * 2 + 1) * c * Math.PI) / order);
    }
    let bottom = 0.5;
    for (let i = 1, sign = -1; i < 12; i++, sign = -sign) {
      bottom += sign * q ** (i * i) * Math.cos((i * 2 * c * Math.PI) / order);
    }
    const w = ((top * q ** 0.25) / bottom) ** 2;
    const x = Math.sqrt((1 - w * k) * (1 - w / k)) / (1 + w);
    return (1 - x) / (1 + x);
  });
}
