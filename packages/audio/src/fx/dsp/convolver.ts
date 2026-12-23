import { Fft } from "./fft";

const PART = 128;
const SIZE = PART * 2;

/**
 * Convolution with an impulse response and no delay: the first 128 taps are multiplied out
 * directly, the rest goes through FFTs of blocks that are already complete by the time they are
 * due. Both channels travel in one complex FFT, left as the real part and right as the imaginary.
 */
export class Convolver {
  private readonly head: Float64Array;
  private readonly partsRe: Float64Array[] = [];
  private readonly partsIm: Float64Array[] = [];
  private readonly spectraRe: Float64Array[] = [];
  private readonly spectraIm: Float64Array[] = [];
  private readonly fft = new Fft(SIZE);
  /** The last block and the one being filled. */
  private readonly left = new Float64Array(SIZE);
  private readonly right = new Float64Array(SIZE);
  private readonly tailLeft = new Float64Array(PART);
  private readonly tailRight = new Float64Array(PART);
  private readonly re = new Float64Array(SIZE);
  private readonly im = new Float64Array(SIZE);
  private position = 0;
  private newest = 0;

  constructor(impulse: Float32Array) {
    // Reversed, so the inner loop walks both arrays forwards.
    this.head = new Float64Array(PART);
    for (let i = 0; i < PART; i++) {
      this.head[PART - 1 - i] = impulse[i] ?? 0;
    }
    for (let from = PART; from < impulse.length; from += PART) {
      const re = new Float64Array(SIZE);
      const im = new Float64Array(SIZE);
      re.set(impulse.subarray(from, from + PART));
      this.fft.forward(re, im);
      this.partsRe.push(re);
      this.partsIm.push(im);
      this.spectraRe.push(new Float64Array(SIZE));
      this.spectraIm.push(new Float64Array(SIZE));
    }
  }

  process(left: Float32Array, right: Float32Array | null, length: number) {
    const { head } = this;
    for (let i = 0; i < length; i++) {
      const at = PART + this.position;
      const from = at - PART + 1;
      this.left[at] = left[i];
      let sum = this.tailLeft[this.position];
      for (let k = 0; k < PART; k++) {
        sum += head[k] * this.left[from + k];
      }
      left[i] = sum;
      if (right) {
        this.right[at] = right[i];
        sum = this.tailRight[this.position];
        for (let k = 0; k < PART; k++) {
          sum += head[k] * this.right[from + k];
        }
        right[i] = sum;
      }
      if (++this.position === PART) {
        this.position = 0;
        this.turn(right !== null);
      }
    }
  }

  reset() {
    this.left.fill(0);
    this.right.fill(0);
    this.tailLeft.fill(0);
    this.tailRight.fill(0);
    for (const spectrum of this.spectraRe) spectrum.fill(0);
    for (const spectrum of this.spectraIm) spectrum.fill(0);
    this.position = 0;
  }

  /** A block is complete: work out what the taps after the head add to the next one. */
  private turn(stereo: boolean) {
    const count = this.partsRe.length;
    const { re, im, left, right } = this;
    if (count > 0) {
      this.newest = (this.newest + count - 1) % count;
      const newRe = this.spectraRe[this.newest];
      const newIm = this.spectraIm[this.newest];
      newRe.set(left);
      if (stereo) {
        newIm.set(right);
      } else {
        newIm.fill(0);
      }
      this.fft.forward(newRe, newIm);
      re.fill(0);
      im.fill(0);
      for (let p = 0; p < count; p++) {
        const at = (this.newest + p) % count;
        const xr = this.spectraRe[at];
        const xi = this.spectraIm[at];
        const hr = this.partsRe[p];
        const hi = this.partsIm[p];
        for (let k = 0; k < SIZE; k++) {
          re[k] += xr[k] * hr[k] - xi[k] * hi[k];
          im[k] += xr[k] * hi[k] + xi[k] * hr[k];
        }
      }
      this.fft.inverse(re, im);
      for (let i = 0; i < PART; i++) {
        this.tailLeft[i] = re[PART + i];
        this.tailRight[i] = stereo ? im[PART + i] : 0;
      }
    }
    left.copyWithin(0, PART);
    right.copyWithin(0, PART);
  }
}
