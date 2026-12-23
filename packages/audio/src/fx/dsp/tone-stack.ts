/** Parts of the passive bass/middle/treble network, in ohms and farads. */
export type StackParts = {
  treble: number;
  bass: number;
  middle: number;
  slope: number;
  c1: number;
  c2: number;
  c3: number;
};

export const STACKS = {
  /** Fender Twin Reverb. */
  american: {
    treble: 250e3,
    bass: 250e3,
    middle: 10e3,
    slope: 100e3,
    c1: 250e-12,
    c2: 100e-9,
    c3: 47e-9,
  },
  /** Vox-like: little slope resistance, thin treble cap. */
  chime: {
    treble: 1e6,
    bass: 1e6,
    middle: 22e3,
    slope: 100e3,
    c1: 100e-12,
    c2: 22e-9,
    c3: 22e-9,
  },
  /** Marshall JCM800. */
  british: {
    treble: 220e3,
    bass: 1e6,
    middle: 25e3,
    slope: 33e3,
    c1: 470e-12,
    c2: 22e-9,
    c3: 22e-9,
  },
  /** Mesa Dual Rectifier. */
  highgain: {
    treble: 250e3,
    bass: 1e6,
    middle: 25e3,
    slope: 47e3,
    c1: 500e-12,
    c2: 20e-9,
    c3: 20e-9,
  },
} satisfies Record<string, StackParts>;

/** Transfer function of the network, lowest power of s first. */
export type StackPolynomials = { b: number[]; a: number[] };

/**
 * D. T. Yeh and J. O. Smith, "Discretization of the '59 Fender Bassman Tone Stack". The knobs
 * push and pull on each other as in the amp: that is what separates this from three filters.
 */
export function stackPolynomials(
  parts: StackParts,
  bass: number,
  middle: number,
  treble: number,
  out: StackPolynomials = { b: [0, 0, 0, 0], a: [1, 0, 0, 0] },
): StackPolynomials {
  const { treble: R1, bass: R2, middle: R3, slope: R4 } = parts;
  const { c1: C1, c2: C2, c3: C3 } = parts;
  const t = treble;
  const m = middle;
  // Tapers of a real bass pot: most of the resistance is in the last third.
  const l = Math.exp((bass - 1) * 3.4);
  const { b, a } = out;
  const C123 = C1 * C2 * C3;

  b[1] = t * C1 * R1 + m * C3 * R3 + l * (C1 + C2) * R2 + (C1 + C2) * R3;
  b[2] =
    t * (C1 * C2 + C1 * C3) * R1 * R4 -
    m * m * (C1 + C2) * C3 * R3 * R3 +
    m * (C1 * C3 * R1 * R3 + (C1 + C2) * C3 * R3 * R3) +
    l * (C1 * C2 * R1 * R2 + C1 * C2 * R2 * R4 + C1 * C3 * R2 * R4) +
    l * m * (C1 + C2) * C3 * R2 * R3 +
    (C1 * C2 * R1 * R3 + C1 * C2 * R3 * R4 + C1 * C3 * R3 * R4);
  b[3] =
    C123 *
    (l * m * (R1 * R2 * R3 + R2 * R3 * R4) -
      m * m * (R1 + R4) * R3 * R3 +
      m * (R1 + R4) * R3 * R3 +
      t * R1 * R3 * R4 -
      t * m * R1 * R3 * R4 +
      t * l * R1 * R2 * R4);
  a[1] =
    C1 * R1 +
    C1 * R3 +
    C2 * R3 +
    C2 * R4 +
    C3 * R4 +
    m * C3 * R3 +
    l * (C1 + C2) * R2;
  a[2] =
    m * (C1 * C3 * R1 * R3 - C2 * C3 * R3 * R4 + (C1 + C2) * C3 * R3 * R3) +
    l * m * (C1 + C2) * C3 * R2 * R3 -
    m * m * (C1 + C2) * C3 * R3 * R3 +
    l * R2 * (C1 * C2 * R4 + C1 * C2 * R1 + C1 * C3 * R4 + C2 * C3 * R4) +
    (C1 * C2 * R1 * R4 +
      C1 * C3 * R1 * R4 +
      C1 * C2 * R3 * R4 +
      C1 * C2 * R1 * R3 +
      C1 * C3 * R3 * R4 +
      C2 * C3 * R3 * R4);
  a[3] =
    C123 *
    (l * m * (R1 * R2 * R3 + R2 * R3 * R4) -
      m * m * (R1 + R4) * R3 * R3 +
      m * (R3 * R3 * R4 + R1 * R3 * R3 - R1 * R3 * R4) +
      l * R1 * R2 * R4 +
      R1 * R3 * R4);
  return out;
}

/** Gain of the analogue network at a frequency. */
export function stackResponse({ b, a }: StackPolynomials, hz: number): number {
  const w = 2 * Math.PI * hz;
  const size = (p: readonly number[]) =>
    Math.hypot(p[0] - p[2] * w * w, p[1] * w - p[3] * w ** 3);
  return size(b) / size(a);
}

/** The network as a third-order filter at the given rate (bilinear transform). */
export class ToneStack {
  private readonly analogue: StackPolynomials = {
    b: [0, 0, 0, 0],
    a: [1, 0, 0, 0],
  };
  /** Numerator and denominator, four of each: where the filter is and where it goes. */
  private readonly now = new Float64Array(8);
  private readonly wanted = new Float64Array(8);
  private fresh = true;
  private readonly state = new Float64Array(3);
  /** The network only takes away; this brings the middle position back to unity. */
  private readonly makeup: number;

  constructor(
    private readonly parts: StackParts,
    private readonly sampleRate: number,
  ) {
    const flat = stackPolynomials(parts, 0.5, 0.5, 0.5);
    let sum = 0;
    const points = [100, 200, 400, 800, 1600, 3200];
    for (const hz of points) {
      sum += Math.log(stackResponse(flat, hz));
    }
    this.makeup = Math.exp(-sum / points.length);
  }

  /** Knobs are 0…1. */
  set(bass: number, middle: number, treble: number) {
    const { b, a } = stackPolynomials(
      this.parts,
      bass,
      middle,
      treble,
      this.analogue,
    );
    const c = 2 * this.sampleRate;
    const c2 = c * c;
    const c3 = c2 * c;
    const A0 = a[0] + a[1] * c + a[2] * c2 + a[3] * c3;
    expand(this.wanted, 0, b, c, c2, c3, this.makeup / A0);
    expand(this.wanted, 4, a, c, c2, c3, 1 / A0);
  }

  run(samples: Float64Array, length: number) {
    const { now, wanted } = this;
    if (this.fresh) {
      now.set(wanted);
      this.fresh = false;
    }
    const scale = 1 / length;
    let b0 = now[0];
    let b1 = now[1];
    let b2 = now[2];
    let b3 = now[3];
    let a1 = now[5];
    let a2 = now[6];
    let a3 = now[7];
    const b0Step = (wanted[0] - b0) * scale;
    const b1Step = (wanted[1] - b1) * scale;
    const b2Step = (wanted[2] - b2) * scale;
    const b3Step = (wanted[3] - b3) * scale;
    const a1Step = (wanted[5] - a1) * scale;
    const a2Step = (wanted[6] - a2) * scale;
    const a3Step = (wanted[7] - a3) * scale;
    let s1 = this.state[0];
    let s2 = this.state[1];
    let s3 = this.state[2];
    for (let i = 0; i < length; i++) {
      b0 += b0Step;
      b1 += b1Step;
      b2 += b2Step;
      b3 += b3Step;
      a1 += a1Step;
      a2 += a2Step;
      a3 += a3Step;
      const x = samples[i];
      const y = b0 * x + s1;
      s1 = b1 * x - a1 * y + s2;
      s2 = b2 * x - a2 * y + s3;
      s3 = b3 * x - a3 * y;
      samples[i] = y;
    }
    now.set(wanted);
    this.state[0] = s1;
    this.state[1] = s2;
    this.state[2] = s3;
  }

  reset() {
    this.state.fill(0);
    this.fresh = true;
  }
}

/** Σ pₖ·cᵏ·(1−z)ᵏ·(1+z)³⁻ᵏ, scaled. */
function expand(
  out: Float64Array,
  at: number,
  p: readonly number[],
  c: number,
  c2: number,
  c3: number,
  scale: number,
) {
  const p1 = p[1] * c;
  const p2 = p[2] * c2;
  const p3 = p[3] * c3;
  out[at] = (p[0] + p1 + p2 + p3) * scale;
  out[at + 1] = (3 * p[0] + p1 - p2 - 3 * p3) * scale;
  out[at + 2] = (3 * p[0] - p1 - p2 + 3 * p3) * scale;
  out[at + 3] = (p[0] - p1 + p2 - p3) * scale;
}
