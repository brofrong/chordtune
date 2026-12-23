/** The engine works in slices this long; knobs move once per slice. */
export const SLICE = 32;

const GLIDE_SEC = 0.008;

export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

export function gainToDb(gain: number): number {
  return 20 * Math.log10(Math.max(gain, 1e-9));
}

/** Rational tanh: slope 1 at zero, exactly ±1 with a flat landing from ±3 on. */
export function softClip(x: number): number {
  if (x >= 3) return 1;
  if (x <= -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

const SOFT_CORNER = 0.5 + (4 / 3) * Math.log(4);

/** Area under `softClip` from zero. */
function softClipArea(x: number): number {
  const size = Math.abs(x);
  return size >= 3
    ? SOFT_CORNER + size - 3
    : (x * x) / 18 + (4 / 3) * Math.log(1 + (x * x) / 3);
}

/** Straight for longer, then a short knee: a pair of diodes to ground. */
export function hardClip(x: number): number {
  if (x >= 1.5) return 1;
  if (x <= -1.5) return -1;
  return x - (4 / 27) * x * x * x;
}

/** Area under `hardClip` from zero. */
function hardClipArea(x: number): number {
  const size = Math.abs(x);
  const x2 = x * x;
  return size >= 1.5 ? size - 0.5625 : x2 / 2 - (x2 * x2) / 27;
}

/** Steps shorter than this see the curve as a straight line. */
const FLAT_STEP = 0.04;

/**
 * Clipping of the line between two neighbouring samples, averaged, instead of the samples
 * themselves (antiderivative antialiasing). A steep edge lands between samples, and rounding it
 * to one of them is what turns into whistles at high gain.
 */
export function softClipBetween(from: number, to: number): number {
  if (from >= 3 && to >= 3) return 1;
  if (from <= -3 && to <= -3) return -1;
  const step = to - from;
  return step < FLAT_STEP && step > -FLAT_STEP
    ? softClip(0.5 * (from + to))
    : (softClipArea(to) - softClipArea(from)) / step;
}

/** The same for a wave whose lower half only reaches `-floor`. */
export function lopsidedClipBetween(
  from: number,
  to: number,
  floor: number,
): number {
  if (from >= 0 && to >= 0) return softClipBetween(from, to);
  if (from <= 0 && to <= 0) {
    return floor * softClipBetween(from / floor, to / floor);
  }
  const step = to - from;
  if (step < FLAT_STEP && step > -FLAT_STEP) {
    const x = 0.5 * (from + to);
    return x >= 0 ? softClip(x) : floor * softClip(x / floor);
  }
  const up = step > 0 ? to : from;
  const down = step > 0 ? from : to;
  return (
    (softClipArea(up) - floor * floor * softClipArea(down / floor)) /
    Math.abs(step)
  );
}

export function hardClipBetween(from: number, to: number): number {
  if (from >= 1.5 && to >= 1.5) return 1;
  if (from <= -1.5 && to <= -1.5) return -1;
  const step = to - from;
  return step < FLAT_STEP && step > -FLAT_STEP
    ? hardClip(0.5 * (from + to))
    : (hardClipArea(to) - hardClipArea(from)) / step;
}

/** One-pole coefficient that covers 63% of the way in `sec`. */
export function smoothing(sec: number, rate: number): number {
  return sec > 0 ? 1 - Math.exp(-1 / (sec * rate)) : 1;
}

/** A knob that glides to where it was turned instead of jumping, which would click. */
export class Glide {
  value: number;
  /** Where the knob stands, which the sound has yet to reach. */
  target: number;
  /** Runs ahead of the value, so the movement also starts gently. */
  private lead: number;
  private readonly step: number;
  private readonly near: number;

  constructor(value: number, span: number, sampleRate: number) {
    this.value = value;
    this.target = value;
    this.lead = value;
    this.step = smoothing(GLIDE_SEC, sampleRate / SLICE);
    this.near = span * 1e-4;
  }

  set(target: number) {
    this.target = target;
  }

  settle() {
    this.value = this.target;
    this.lead = this.target;
  }

  /** Move by one slice; false when it already stands still. */
  next(): boolean {
    if (this.value === this.target) {
      return false;
    }
    this.lead += (this.target - this.lead) * this.step;
    this.value += (this.lead - this.value) * this.step;
    if (
      Math.abs(this.target - this.value) < this.near &&
      Math.abs(this.target - this.lead) < this.near
    ) {
      this.settle();
    }
    return true;
  }
}

/** Spreads the change of a number over the samples of a slice. */
export class Ramp {
  /** What to add on every sample after `from`. */
  step = 0;
  private last = Number.NaN;

  /** Where to start from to arrive at the target on the last sample. */
  from(target: number, length: number): number {
    const from = Number.isNaN(this.last) ? target : this.last;
    this.step = (target - from) / length;
    this.last = target;
    return from;
  }

  /** The next target counts as the starting point too. */
  reset() {
    this.last = Number.NaN;
  }
}
