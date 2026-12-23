import { RealFft } from "./real-fft";

/** The analysis runs at about this rate; everything the follower needs lies below 5 kHz. */
const TARGET_RATE = 12000;
const HOP = 256;
const LONG_FFT = 4096;
const LONG_WINDOW = 1536;
const SHORT_FFT = 512;
const TAPS_PER_FACTOR = 8;

export const LOWEST_MIDI = 36;
export const PITCH_COUNT = 60;

const MIN_PEAK_HZ = 62;
const MAX_PEAK_HZ = 1900;
/** Peaks this far below the strongest one are noise or window leakage. */
const PEAK_RANGE = 0.02;
const TUNING_TAU_SEC = 6;
/** Strings hold their partials; a voice glides and wobbles within this many frames. */
const STEADY_LAG = 3;
const STEADY_SEMITONES = 0.12;
const STEADY_FROM_MIDI = 48;
/** Higher up the peaks of noise lie too close together to tell whether one moved. */
const STEADY_TO_MIDI = 84;
const MAX_PEAKS = 80;
const MIN_LEVEL = 0.0006;
const GATE_OVER_FLOOR = 2.5;
const FLOOR_RISE_PER_SEC = 0.05;
const MAX_FLOOR = 0.003;
/** Hiss has peaks everywhere and none of them stays: half a second of it sets the floor. */
const NOISE_PEAKS = 60;
const NOISE_STEADY = 0.4;
const NOISE_SEC = 0.5;
const MAX_NOISE_FLOOR = 0.012;
const FLUX_MIN_HZ = 150;
const FLUX_MAX_HZ = 5000;
/** Loudness of the playing is levelled to this before onsets are looked for. */
const FLUX_LEVEL = 0.12;
const LOUDNESS_FALL_PER_SEC = 0.12;
const MIN_LOUDNESS = 0.004;

/** What the follower hears about 47 times a second. */
export type FollowFrame = {
  /** Seconds since the start, at the end of the analysed audio. */
  time: number;
  /** Root mean square of the last 40 ms. */
  level: number;
  /** Below the noise gate: nothing is being played. */
  silent: boolean;
  /** Rise of the spectrum since the frame before, 0 when nothing new was struck. */
  flux: number;
  /** Strength of each semitone from `LOWEST_MIDI` up, tuning corrected, loudest = 1. */
  pitches: Float32Array;
  /** Loudness of the loudest pitch, to compare `pitches` of different frames. */
  strength: number;
  /** Share of the sound that held its pitch for the last 60 ms: low for speech, high for strings. */
  steady: number;
  /** How far the guitar is from A = 440, in semitones, −0.5…0.5. */
  tuning: number;
};

export type FeatureOptions = {
  /** 0…1, 0.5 by default: higher hears quieter playing. */
  sensitivity?: number;
};

/** Turns microphone samples at any rate into `FollowFrame`s. */
export class FeatureExtractor {
  private readonly factor: number;
  private readonly rate: number;
  private readonly taps: Float32Array;
  private readonly delay: Float32Array;
  private delayAt = 0;
  private skip = 0;

  private readonly ring = new Float32Array(LONG_FFT);
  private ringAt = 0;
  private pending = 0;
  private samples = 0;

  private readonly longFft = new RealFft(LONG_FFT);
  private readonly longWindow: Float32Array;
  private readonly longIn = new Float32Array(LONG_FFT);
  private readonly longOut = new Float32Array(LONG_FFT / 2);
  private readonly shortFft = new RealFft(SHORT_FFT);
  private readonly shortWindow = hann(SHORT_FFT);
  private readonly shortIn = new Float32Array(SHORT_FFT);
  private readonly shortOut = new Float32Array(SHORT_FFT / 2);
  private readonly before = new Float32Array(SHORT_FFT / 2);
  private readonly before2 = new Float32Array(SHORT_FFT / 2);

  private floor = MIN_LEVEL;
  private loudness = MIN_LOUDNESS;
  private tuningRe = 0;
  private tuningIm = 0;
  private readonly gate: number;
  /** Peaks of the last frames as fractional MIDI notes, ascending; −1 ends a list. */
  private readonly history = Array.from({ length: STEADY_LAG + 1 }, () =>
    new Float32Array(MAX_PEAKS + 1).fill(-1),
  );
  private frame = 0;
  private strength = 0;
  private peaks = 0;
  private noiseSec = 0;
  private quietest = 0;

  constructor(
    readonly sampleRate: number,
    { sensitivity = 0.5 }: FeatureOptions = {},
  ) {
    this.factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
    this.rate = sampleRate / this.factor;
    this.taps = lowPass(this.factor);
    this.delay = new Float32Array(this.taps.length);
    this.longWindow = hann(LONG_WINDOW);
    this.gate = 4 ** (0.5 - sensitivity);
  }

  get frameSeconds(): number {
    return HOP / this.rate;
  }

  push(chunk: Float32Array): FollowFrame[] {
    const frames: FollowFrame[] = [];
    const { taps, delay, factor, ring } = this;
    const size = taps.length;
    for (let i = 0; i < chunk.length; i++) {
      delay[this.delayAt] = chunk[i];
      this.delayAt = (this.delayAt + 1) % size;
      this.skip += 1;
      if (this.skip < factor) {
        continue;
      }
      this.skip = 0;
      let sum = 0;
      for (let t = 0, d = this.delayAt; t < size; t++) {
        sum += taps[t] * delay[d];
        d = d + 1 === size ? 0 : d + 1;
      }
      ring[this.ringAt] = sum;
      this.ringAt = (this.ringAt + 1) % LONG_FFT;
      this.samples += 1;
      this.pending += 1;
      if (this.pending === HOP) {
        this.pending = 0;
        frames.push(this.analyze());
      }
    }
    return frames;
  }

  private analyze(): FollowFrame {
    const { ring, ringAt, shortIn, longIn } = this;
    let energy = 0;
    for (let i = 0; i < SHORT_FFT; i++) {
      const value = ring[(ringAt - SHORT_FFT + i + LONG_FFT) % LONG_FFT];
      energy += value * value;
      shortIn[i] = value * this.shortWindow[i];
    }
    const level = Math.sqrt(energy / SHORT_FFT);
    const threshold = Math.max(MIN_LEVEL, this.floor * GATE_OVER_FLOOR);
    const silent = level < threshold * this.gate;
    // Down at once, up slowly: a ringing chord must not become the floor.
    this.floor =
      level < this.floor
        ? Math.max(level, 1e-5)
        : Math.min(
            Math.max(MAX_FLOOR, this.floor),
            this.floor * (1 + FLOOR_RISE_PER_SEC * this.frameSeconds),
          );

    this.loudness = Math.max(
      level,
      MIN_LOUDNESS,
      this.loudness * (1 - LOUDNESS_FALL_PER_SEC * this.frameSeconds),
    );
    const flux = this.fluxOf(silent);
    const pitches = new Float32Array(PITCH_COUNT);
    let steady = 0;
    this.strength = 0;
    this.frame += 1;
    this.history[this.frame % this.history.length][0] = -1;
    if (!silent) {
      const from = LONG_FFT - LONG_WINDOW;
      for (let i = 0; i < LONG_WINDOW; i++) {
        longIn[i] = ring[(ringAt + from + i) % LONG_FFT] * this.longWindow[i];
      }
      this.longFft.magnitudes(longIn, this.longOut);
      steady = this.fold(pitches);
      this.learnNoise(level, steady);
    }
    return {
      time: this.samples / this.rate,
      level,
      silent,
      flux,
      pitches,
      strength: this.strength,
      steady,
      tuning: this.tuning,
    };
  }

  private learnNoise(level: number, steady: number) {
    if (this.peaks < NOISE_PEAKS || steady > NOISE_STEADY) {
      this.noiseSec = 0;
      return;
    }
    this.quietest =
      this.noiseSec === 0 ? level : Math.min(this.quietest, level);
    this.noiseSec += this.frameSeconds;
    if (this.noiseSec > NOISE_SEC) {
      this.floor = Math.max(
        this.floor,
        Math.min(MAX_NOISE_FLOOR, this.quietest),
      );
      this.noiseSec = 0;
    }
  }

  private get tuning(): number {
    return Math.atan2(this.tuningIm, this.tuningRe) / (2 * Math.PI);
  }

  private fluxOf(silent: boolean): number {
    const { shortOut, before, before2 } = this;
    this.shortFft.magnitudes(this.shortIn, shortOut);
    const binHz = this.rate / SHORT_FFT;
    const from = Math.ceil(FLUX_MIN_HZ / binHz);
    const to = Math.min(SHORT_FFT / 2, Math.floor(FLUX_MAX_HZ / binHz));
    const gain = FLUX_LEVEL / this.loudness;
    let sum = 0;
    // Log compression keeps soft strums visible next to loud ones.
    for (let k = from; k < to; k++) {
      const value = Math.log1p(shortOut[k] * gain);
      const rise = value - Math.max(before[k], before2[k]);
      if (rise > 0) {
        sum += rise;
      }
      before2[k] = before[k];
      before[k] = value;
    }
    return silent ? 0 : sum / (to - from);
  }

  /**
   * Spectral peaks folded onto semitones; every peak also votes for the tuning. Returns the
   * steady share.
   */
  private fold(pitches: Float32Array): number {
    const mags = this.longOut;
    const binHz = this.rate / LONG_FFT;
    const from = Math.floor(MIN_PEAK_HZ / binHz);
    const to = Math.min(mags.length - 2, Math.ceil(MAX_PEAK_HZ / binHz));
    let loudest = 0;
    for (let k = from; k <= to; k++) {
      loudest = Math.max(loudest, mags[k]);
    }
    if (loudest <= 0) {
      return 0;
    }
    this.strength = Math.sqrt(loudest);
    const threshold = loudest * PEAK_RANGE;
    const keep = Math.exp(-this.frameSeconds / TUNING_TAU_SEC);
    this.tuningRe *= keep;
    this.tuningIm *= keep;
    const tuning = this.tuning;
    const now = this.history[this.frame % this.history.length];
    const then = this.history[(this.frame + 1) % this.history.length];
    let count = 0;
    let before = 0;
    let held = 0;
    let total = 0;
    let peak = 0;
    for (let k = from; k <= to; k++) {
      const mag = mags[k];
      if (mag < threshold || mag < mags[k - 1] || mag <= mags[k + 1]) {
        continue;
      }
      const left = mags[k - 1];
      const right = mags[k + 1];
      const shift = (0.5 * (left - right)) / (left - 2 * mag + right);
      const midi = 69 + 12 * Math.log2(((k + shift) * binHz) / 440);
      const strength = Math.sqrt(mag / loudest);
      if (count < MAX_PEAKS) {
        now[count] = midi;
        count += 1;
      }
      while (
        then[before] >= 0 &&
        then[before + 1] >= 0 &&
        Math.abs(then[before + 1] - midi) <= Math.abs(then[before] - midi)
      ) {
        before += 1;
      }
      if (midi > STEADY_FROM_MIDI && midi < STEADY_TO_MIDI) {
        const moved =
          then[before] < 0 ? 9 : (then[before] - midi) / STEADY_SEMITONES;
        held += strength * Math.exp(-moved * moved);
        total += strength;
      }
      if (midi > 45) {
        this.tuningRe += strength * Math.cos(2 * Math.PI * midi);
        this.tuningIm += strength * Math.sin(2 * Math.PI * midi);
      }
      const index = Math.round(midi - tuning) - LOWEST_MIDI;
      if (index >= 0 && index < PITCH_COUNT) {
        pitches[index] = Math.max(pitches[index], strength);
        peak = Math.max(peak, pitches[index]);
      }
    }
    if (peak > 0) {
      for (let i = 0; i < PITCH_COUNT; i++) {
        pitches[i] /= peak;
      }
    }
    now[count] = -1;
    this.peaks = count;
    return total > 0 ? held / total : 0;
  }
}

function hann(size: number): Float32Array {
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / size);
  }
  return window;
}

/** Windowed sinc that keeps what is below the new Nyquist frequency. */
function lowPass(factor: number): Float32Array {
  const size = factor === 1 ? 1 : TAPS_PER_FACTOR * factor + 1;
  const taps = new Float32Array(size);
  const middle = (size - 1) / 2;
  const cutoff = 0.42 / factor;
  let sum = 0;
  for (let i = 0; i < size; i++) {
    const x = i - middle;
    const sinc =
      x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const window =
      size === 1 ? 1 : 0.54 + 0.46 * Math.cos((Math.PI * x) / (middle + 1));
    taps[i] = sinc * window;
    sum += taps[i];
  }
  for (let i = 0; i < size; i++) {
    taps[i] /= sum;
  }
  return taps;
}
