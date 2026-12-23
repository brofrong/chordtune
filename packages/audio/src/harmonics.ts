/** One line of the spectrum. `power` is what a sine of that strength would give in any window. */
export type SpectralPeak = {
  hz: number;
  power: number;
  /** Power over the noise around it. */
  snr: number;
  /** How much the search trusts it, 0..1. */
  weight: number;
};

export type Partial = { n: number; hz: number; snr: number };

export type HarmonicFit = {
  /** The first partial, where a strobe tuner stands still. */
  hz: number;
  /** Stiffness B of the string: partial n sounds at n·f0·√(1 + B·n²). */
  stiffness: number;
  /** Expected error of `hz` in cents, one sigma. */
  sigmaCents: number;
};

/** Guitar strings lie between 2e-5 (thin) and 2e-4 (thick wound). */
export const TYPICAL_STIFFNESS = 6e-5;
const STIFFNESS_SPREAD = 5e-5;
const MAX_STIFFNESS = 5e-4;
const SCORED_PARTIALS = 14;
/** Strong peaks have to be explained, a crowd of weak ones may come from the room. */
const STRESS = 1.6;
const CENT = Math.LN2 / 1200;
/** Partials of a real string stray a little from the formula. */
const MODEL_CENTS = 0.8;
const OUTLIER_CENTS = 4;

export function partialHz(f1: number, n: number, stiffness: number): number {
  return n * f1 * Math.sqrt((1 + stiffness * n * n) / (1 + stiffness));
}

/** Half the width in which partial n of a candidate is looked for. */
function reach(f1: number, n: number, resolutionHz: number): number {
  const drift = n * f1 * (0.005 + 6e-5 * n * n);
  return Math.min(0.2 * f1, 0.5 * resolutionHz + drift);
}

/** Index of the peak closest to `hz` within `within`, or -1. Peaks are sorted by frequency. */
function closestPeak(
  peaks: readonly SpectralPeak[],
  hz: number,
  within: number,
): number {
  let low = 0;
  let high = peaks.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (peaks[middle].hz < hz) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  let best = -1;
  let distance = within;
  for (const i of [low - 1, low]) {
    const peak = peaks[i];
    if (peak && Math.abs(peak.hz - hz) <= distance) {
      best = i;
      distance = Math.abs(peak.hz - hz);
    }
  }
  return best;
}

/**
 * How well a pitch explains the spectrum, 0..1: the share of the peaks that are its partials,
 * times the share of its partials that are there. The first factor drops with a pitch an octave
 * too high, the second with one too low.
 */
export function harmonicScore(
  peaks: readonly SpectralPeak[],
  f1: number,
  resolutionHz: number,
  maxHz: number,
): number {
  let explained = 0;
  let total = 0;
  const reachHz = (SCORED_PARTIALS + 0.5) * f1;
  for (const peak of peaks) {
    if (peak.hz < reachHz) {
      total += peak.weight ** STRESS;
    }
  }
  if (total === 0) {
    return 0;
  }
  let expected = 0;
  let expectedToLast = 0;
  let present = 0;
  let last = -1;
  for (let n = 1; n <= SCORED_PARTIALS; n++) {
    const hz = partialHz(f1, n, TYPICAL_STIFFNESS);
    if (hz > maxHz) {
      break;
    }
    const importance = 1 / Math.sqrt(n);
    expected += importance;
    const index = closestPeak(peaks, hz, reach(f1, n, resolutionHz));
    if (index < 0 || index === last) {
      continue;
    }
    last = index;
    const { weight } = peaks[index];
    explained += weight ** STRESS;
    // A trace of a partial is not proof of the pitch.
    present += importance * Math.min(1, weight * 4);
    expectedToLast = expected;
  }
  return expectedToLast === 0
    ? 0
    : (explained / total) * (present / expectedToLast);
}

/** The partials of a pitch among the peaks. */
export function partialsOf(
  peaks: readonly SpectralPeak[],
  f1: number,
  stiffness: number,
  resolutionHz: number,
  maxHz: number,
): Partial[] {
  const partials: Partial[] = [];
  for (let n = 1; n <= SCORED_PARTIALS; n++) {
    const hz = partialHz(f1, n, stiffness);
    if (hz > maxHz) {
      break;
    }
    const index = closestPeak(peaks, hz, reach(f1, n, resolutionHz));
    const peak = peaks[index];
    if (peak) {
      partials.push({ n, hz: peak.hz, snr: peak.snr });
    }
  }
  return partials;
}

/**
 * Least squares through the partials. f/n = f0 + (f0·B/2)·n² is a line in n², so the pitch and
 * the stiffness come out together; what is known of B keeps it sane when partials are few.
 */
export function fitPartials(
  partials: readonly Partial[],
  guess: number,
  resolutionHz: number,
  stiffness = TYPICAL_STIFFNESS,
  stiffnessSpread = STIFFNESS_SPREAD,
): HarmonicFit | null {
  if (partials.length === 0) {
    return null;
  }
  const cent = guess * CENT;
  const priorSlope = (guess * stiffness) / 2;
  const priorWeight = 1 / ((guess * stiffnessSpread) / 2) ** 2;
  let f0 = guess;
  let slope = priorSlope;
  let variance = 0;
  // The second and third pass know which partials stray: another string rings there.
  for (let pass = 0; pass < 3; pass++) {
    let sw = 0;
    let sx = 0;
    let sy = 0;
    let sxx = priorWeight;
    let sxy = priorWeight * priorSlope;
    for (const { n, hz, snr } of partials) {
      const x = n * n;
      const y = hz / n - guess;
      const measured = (0.45 * resolutionHz) / Math.sqrt(snr) / n;
      let weight = 1 / (measured ** 2 + (MODEL_CENTS * cent) ** 2);
      if (pass > 0) {
        const off = (y + guess - f0 - slope * x) / cent;
        weight /= (1 + (off / OUTLIER_CENTS) ** 2) ** 2;
      }
      sw += weight;
      sx += weight * x;
      sy += weight * y;
      sxx += weight * x * x;
      sxy += weight * x * y;
    }
    const determinant = sw * sxx - sx * sx;
    slope = (sw * sxy - sx * sy) / determinant;
    slope = Math.min((guess * MAX_STIFFNESS) / 2, Math.max(0, slope));
    f0 = guess + (sy - slope * sx) / sw;
    variance = sxx / determinant;
  }
  const fitted = (2 * slope) / f0;
  return {
    hz: f0 * Math.sqrt(1 + fitted),
    stiffness: fitted,
    sigmaCents: Math.sqrt(variance) / cent,
  };
}

/** The best-scoring pitch in the range; every strong peak may be any of the first partials. */
export function findPitch(
  peaks: readonly SpectralPeak[],
  options: {
    minHz: number;
    maxHz: number;
    resolutionHz: number;
    topHz: number;
    /** Tilts the choice, 1 for neutral. */
    prefer?: (hz: number) => number;
  },
): { hz: number; score: number } | null {
  const { minHz, maxHz, resolutionHz, topHz, prefer } = options;
  const strongest = [...peaks].sort((a, b) => b.weight - a.weight).slice(0, 8);
  let best: { hz: number; score: number } | null = null;
  for (const peak of strongest) {
    for (let n = 1; n <= 8; n++) {
      const hz = peak.hz / partialHz(1, n, TYPICAL_STIFFNESS);
      if (hz < minHz) {
        break;
      }
      if (hz > maxHz) {
        continue;
      }
      const score =
        harmonicScore(peaks, hz, resolutionHz, topHz) * (prefer?.(hz) ?? 1);
      if (best == null || score > best.score) {
        best = { hz, score };
      }
    }
  }
  return best;
}
