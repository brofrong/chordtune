const MIN_FLUX = 0.03;
const OVER_AVERAGE = 2.2;
const AVERAGE_TAU_SEC = 0.6;
const REFRACTORY_SEC = 0.07;
const GAPS = 8;
const LONGEST_GAP_SEC = 5;

/** Finds strums and plucks in the flux of consecutive frames. */
export class OnsetDetector {
  /** Time of the last onset, −∞ before the first one. */
  last = -Infinity;
  private average = 0;
  private previous = 0;
  private previousTime = 0;
  private readonly gaps: number[] = [];

  /** Whether something was struck in this frame. */
  push(time: number, flux: number): boolean {
    const dt = Math.max(0, time - this.previousTime);
    const threshold = Math.max(MIN_FLUX, this.average * OVER_AVERAGE);
    // The first rising frame counts: waiting for the peak would cost another 20 ms.
    const onset =
      flux > threshold &&
      flux > this.previous &&
      time - this.last > REFRACTORY_SEC;
    this.average +=
      (flux - this.average) * (1 - Math.exp(-dt / AVERAGE_TAU_SEC));
    this.previous = flux;
    this.previousTime = time;
    if (onset) {
      const gap = time - this.last;
      if (gap < LONGEST_GAP_SEC) {
        this.gaps.push(gap);
        if (this.gaps.length > GAPS) {
          this.gaps.shift();
        }
      }
      this.last = time;
    }
    return onset;
  }

  /** The longer of the usual gaps between strokes, null until a few were heard. */
  get usualGap(): number | null {
    if (this.gaps.length < 3) {
      return null;
    }
    const sorted = this.gaps.toSorted((a, b) => a - b);
    return sorted[Math.floor(sorted.length * 0.75)];
  }

  reset() {
    this.last = -Infinity;
    this.average = 0;
    this.previous = 0;
    this.gaps.length = 0;
  }
}
