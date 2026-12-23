import { Decimator } from "./decimator";
import { downsampleSigned } from "./fft";
import {
  findPitch,
  fitPartials,
  harmonicScore,
  type Partial,
  partialsOf,
  type SpectralPeak,
  TYPICAL_STIFFNESS,
} from "./harmonics";
import { SampleRing } from "./pcm";
import {
  centsBetween,
  DEFAULT_A4_HZ,
  frequencyToNote,
  type NoteMatch,
  rms,
} from "./pitch";
import { PeakFinder } from "./spectrum-peaks";

const DEBUG_POINTS = 128;
const SPECTRUM_BARS = 72;
const SPECTRUM_MAX_HZ = 2000;
const DEBUG_PARTIALS = 12;

/** The analysis runs at about this rate, whatever the microphone gives. */
const TARGET_RATE = 12000;
const FFT_SIZE = 8192;
/** 0.34 s: long enough to tell neighbouring strings apart and to dig a dying note out of noise. */
const LONG_WINDOW = 4096;
/** While a peg turns, half of that follows sooner. */
const SHORT_WINDOW = 2048;
const HOP = 256;
const TOP_HZ = 4200;

/** The pick and the snap of the string, left out of the window. */
const ATTACK_SAMPLES = 120;
const MIN_WINDOW = 600;
const ONSET_BLOCK = 64;
const ONSET_BLOCKS = 16;
const ONSET_RISE = 3;
const ONSET_OVER_FLOOR = 8;
const RETRIGGER_SAMPLES = 1000;

/** A loud note may share the spectrum with other strings; a faint one has to be clean. */
const LOUD_SCORE = 0.3;
const FAINT_SCORE = 0.6;
const LOUD_SNR_DB = 40;
const FAINT_SNR_DB = 18;
/** The best partial must stand this far (power) over the noise to start and to go on. */
const START_SNR = 60;
const KEEP_SNR = 14;
const SAME_NOTE_CENTS = 60;
const SAME_CONTENDER_CENTS = 25;
const STEADY_CENTS = 14;
/** Frames of agreement before a pitch is shown: right after a pluck, and out of nowhere. */
const FRAMES_AFTER_PLUCK = 3;
const FRAMES_WHEN_UNSTEADY = 14;
const FRAMES_WITHOUT_PLUCK = 30;
/** Another string took over and its pluck went unnoticed under the first one. */
const FRAMES_TO_TAKE_OVER = 8;
const RECENT_PLUCK_SEC = 0.6;
const HOLD_FRAMES = 10;
const HUM_CENTS = 6;
/** Faster than anyone turns a peg: a voice. */
const GLIDE_CENTS_PER_FRAME = 5;
const GLIDE_FRAMES = 4;

export type AnalyzerSettings = {
  a4: number;
  minHz: number;
  maxHz: number;
  debug: boolean;
};

export const DEFAULT_ANALYZER_SETTINGS: AnalyzerSettings = {
  a4: DEFAULT_A4_HZ,
  minHz: 60,
  maxHz: 1200,
  debug: false,
};

export type AnalyzerDebug = {
  waveform: Float32Array;
  spectrum: Float32Array;
  /** How far each partial of the note stands over the noise, 0..1. */
  partials: Float32Array;
  strongestHz: number;
  stiffness: number;
  windowMs: number;
  sampleRate: number;
};

export type TunerFrame = {
  frequency: number | null;
  note: NoteMatch | null;
  confidence: number;
  level: number;
  /** A string was just struck: this frame or the one before. */
  attack: boolean;
  debug: AnalyzerDebug | null;
};

type Lock = {
  hz: number;
  /** Variance of `hz`, cents². */
  variance: number;
  stiffness: number;
  stiffnessSpread: number;
  /** Consecutive readings on one side of `hz`: the peg is turning. */
  drift: number;
  glide: number;
  lastFit: number;
  missing: number;
};

type Contender = { hz: number; low: number; high: number; frames: number };

/**
 * Finds the note of one plucked string.
 *
 * The window starts at the pluck and grows to a third of a second, so the first reading comes
 * soon and later ones are fine. The note is found from its partials, not from the shape of the
 * wave: that works when a small microphone barely hears the fundamental, tells the struck string
 * from others still ringing, and reads the note long after it sank below the room noise.
 */
export class TunerAnalyzer {
  private settings: AnalyzerSettings;
  private readonly rate: number;
  private readonly decimator: Decimator;
  private readonly ring = new SampleRing(LONG_WINDOW);
  private readonly snapshot = new Float32Array(LONG_WINDOW);
  private readonly finder: PeakFinder;
  private readonly fresh = new Float32Array(HOP);
  private pending = 0;

  private sinceOnset = 0;
  /** Samples since a pluck was heard; Infinity until the first one. */
  private sincePluck = Number.POSITIVE_INFINITY;
  private readonly blocks = new Float64Array(ONSET_BLOCKS);
  private blockEnergy = 0;
  private blockFill = 0;
  private blocksSeen = 0;
  private blockFloor = 0;
  private previousSample = 0;
  private onsetPending = false;
  /** Lines that rang before the pluck: they belong to other strings, or to the mains. */
  private before: SpectralPeak[] = [];
  private lastPeaks: SpectralPeak[] = [];

  private lock: Lock | null = null;
  private contender: Contender | null = null;
  /** The last note since its pluck: what rises from its tail is its own partial. */
  private tail: { hz: number; stiffness: number } | null = null;
  /** Grows with pitches that wander like a voice; then a note has to prove itself for longer. */
  private unsteady = 0;

  constructor(
    readonly sampleRate: number,
    settings: AnalyzerSettings = DEFAULT_ANALYZER_SETTINGS,
  ) {
    this.settings = settings;
    const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
    this.rate = sampleRate / factor;
    this.decimator = new Decimator(factor);
    this.finder = new PeakFinder(
      FFT_SIZE,
      this.rate,
      settings.minHz * 0.9,
      Math.min(TOP_HZ, this.rate * 0.4),
    );
  }

  /** Samples of the microphone between two frames. */
  get hopSize(): number {
    return HOP * this.decimator.factor;
  }

  configure(settings: AnalyzerSettings) {
    const rangeChanged =
      settings.minHz !== this.settings.minHz ||
      settings.maxHz !== this.settings.maxHz;
    this.settings = settings;
    if (rangeChanged) {
      this.finder.bottomHz = settings.minHz * 0.9;
      this.reset();
    }
  }

  reset() {
    this.lock = null;
    this.contender = null;
    this.tail = null;
    this.unsteady = 0;
    this.before = [];
  }

  /** Feeds captured PCM; returns one frame per completed hop (usually zero or one). */
  push(chunk: Float32Array): TunerFrame[] {
    const frames: TunerFrame[] = [];
    this.decimator.push(chunk, (value) => {
      this.fresh[this.pending] = value;
      this.pending += 1;
      this.sinceOnset += 1;
      this.sincePluck += 1;
      this.listenForPluck(value);
      if (this.pending === HOP) {
        this.pending = 0;
        this.ring.push(this.fresh);
        frames.push(this.analyze());
      }
    });
    return frames;
  }

  /** A pluck is a jump of the treble, even when a neighbouring string still rings loudly. */
  private listenForPluck(value: number) {
    const slope = value - this.previousSample;
    this.previousSample = value;
    this.blockEnergy += slope * slope;
    this.blockFill += 1;
    if (this.blockFill < ONSET_BLOCK) {
      return;
    }
    const energy = this.blockEnergy / ONSET_BLOCK;
    this.blockEnergy = 0;
    this.blockFill = 0;
    const { blocks } = this;
    let loudest = 0;
    for (let i = 0; i < ONSET_BLOCKS; i++) {
      loudest = Math.max(loudest, blocks[i]);
    }
    if (this.blocksSeen >= ONSET_BLOCKS) {
      const floor = this.blockFloor;
      if (
        energy > loudest * ONSET_RISE &&
        energy > floor * ONSET_OVER_FLOOR &&
        energy > 1e-11
      ) {
        this.onPluck();
      }
      this.blockFloor =
        energy < floor ? floor + 0.1 * (energy - floor) : floor * 1.003 + 1e-14;
    } else {
      this.blockFloor = Math.max(this.blockFloor, energy);
    }
    blocks[this.blocksSeen % ONSET_BLOCKS] = energy;
    this.blocksSeen += 1;
  }

  private onPluck() {
    // The pick touches the string, then lets go: one pluck, and what rang before it is known.
    if (this.sincePluck > RETRIGGER_SAMPLES) {
      this.before = this.lastPeaks;
    }
    this.sinceOnset = 0;
    this.sincePluck = 0;
    this.onsetPending = true;
    this.contender = null;
    this.tail = null;
  }

  private analyze(): TunerFrame {
    const { a4, debug } = this.settings;
    const { snapshot } = this;
    const filled = this.ring.snapshot(snapshot);
    if (filled < LONG_WINDOW) {
      // Not full yet: move what there is to the end, where the newest samples belong.
      snapshot.copyWithin(LONG_WINDOW - filled, 0, filled);
      snapshot.fill(0, 0, LONG_WINDOW - filled);
    }
    const level = rms(snapshot.subarray(LONG_WINDOW - 2 * HOP));
    const attack = this.onsetPending;
    this.onsetPending = false;

    const longest =
      this.lock && Math.abs(this.lock.drift) >= 5 ? SHORT_WINDOW : LONG_WINDOW;
    const length = Math.min(longest, filled, this.sinceOnset - ATTACK_SAMPLES);
    const enough = Math.max(MIN_WINDOW, (3 * this.rate) / this.settings.minHz);
    const partials =
      length < enough
        ? null
        : this.follow(snapshot.subarray(LONG_WINDOW - length));

    const frequency = partials && this.lock ? this.lock.hz : null;
    return {
      frequency,
      note: frequency == null ? null : frequencyToNote(frequency, a4),
      confidence:
        frequency == null || !this.lock
          ? 0
          : 1 / (1 + Math.sqrt(this.lock.variance)),
      level,
      attack,
      debug: debug ? this.debugFrame(partials ?? []) : null,
    };
  }

  /** One look at the spectrum. Returns the partials behind the reading, null without one. */
  private follow(samples: Float32Array): Partial[] | null {
    const { finder, settings } = this;
    const peaks = finder.find(
      samples,
      samples.length >= SHORT_WINDOW,
      this.lock != null,
    );
    this.lastPeaks = peaks;
    const resolutionHz = this.rate / samples.length;
    const recentPluck = this.sincePluck < RECENT_PLUCK_SEC * this.rate;
    this.unsteady *= 0.985;
    this.discountOldLines(peaks, resolutionHz);

    const lock = this.lock;
    const nearLock = (hz: number) =>
      lock != null && Math.abs(centsBetween(hz, lock.hz)) < SAME_NOTE_CENTS;
    const pitch = findPitch(peaks, {
      minHz: settings.minHz,
      maxHz: settings.maxHz,
      resolutionHz,
      topHz: finder.topHz,
      prefer: (hz) => (nearLock(hz) ? (recentPluck ? 1.05 : 1.25) : 1),
    });

    // A fading note keeps its lock on whatever partials are left of it.
    if (lock && (pitch == null || nearLock(pitch.hz) || !recentPluck)) {
      const partials = this.track(lock, peaks, resolutionHz);
      const beaten =
        pitch != null &&
        !nearLock(pitch.hz) &&
        !isOvertone(pitch.hz, lock.hz) &&
        pitch.score >
          1.3 * harmonicScore(peaks, lock.hz, resolutionHz, finder.topHz);
      if (partials && this.lock && !beaten) {
        this.contender = null;
        return partials;
      }
      if (!this.lock) {
        return null;
      }
      if (!beaten) {
        lock.missing += 1;
        if (lock.missing > HOLD_FRAMES) {
          this.tail = { hz: lock.hz, stiffness: lock.stiffness };
          this.lock = null;
        }
        return lock.missing > HOLD_FRAMES ? null : [];
      }
    }

    if (pitch == null) {
      this.contender = null;
      return null;
    }
    const overtone =
      this.tail != null && !recentPluck && isOvertone(pitch.hz, this.tail.hz);
    return this.consider(
      overtone && this.tail ? this.tail.hz : pitch.hz,
      pitch.score,
      peaks,
      resolutionHz,
      recentPluck,
    );
  }

  /** Lines no stronger than before the pluck say nothing about the struck string. */
  private discountOldLines(peaks: SpectralPeak[], resolutionHz: number) {
    if (this.before.length === 0) {
      return;
    }
    let strongest = 0;
    for (const peak of peaks) {
      for (const old of this.before) {
        if (Math.abs(old.hz - peak.hz) < 0.6 * resolutionHz + 1.5) {
          peak.weight *= Math.max(0.1, 1 - (1.5 * old.power) / peak.power);
        }
      }
      strongest = Math.max(strongest, peak.weight);
    }
    for (const peak of peaks) {
      peak.weight /= strongest;
    }
  }

  private track(
    lock: Lock,
    peaks: SpectralPeak[],
    resolutionHz: number,
  ): Partial[] | null {
    const partials = partialsOf(
      peaks,
      lock.hz,
      lock.stiffness,
      resolutionHz,
      this.finder.topHz,
    );
    const best = partials.reduce((max, { snr }) => Math.max(max, snr), 0);
    if (best < KEEP_SNR || (partials.length < 2 && best < 2 * KEEP_SNR)) {
      return null;
    }
    const fit = fitPartials(
      partials,
      lock.hz,
      resolutionHz,
      lock.stiffness,
      lock.stiffnessSpread,
    );
    if (!fit) {
      return null;
    }
    const step = centsBetween(fit.hz, lock.lastFit);
    lock.lastFit = fit.hz;
    const settledSec = this.sinceOnset / this.rate;
    lock.glide =
      Math.abs(step) > GLIDE_CENTS_PER_FRAME && settledSec > 0.2
        ? lock.glide + 1
        : Math.max(0, lock.glide - 0.5);
    if (lock.glide >= GLIDE_FRAMES) {
      this.lock = null;
      this.unsteady += 6;
      return null;
    }

    const off = centsBetween(fit.hz, lock.hz);
    // Windows overlap, so neighbouring readings share most of their noise.
    const noise = 0.3 + (2 * fit.sigmaCents) ** 2;
    lock.variance += 0.03;
    const surprise = Math.abs(off) / Math.sqrt(lock.variance + noise);
    lock.drift =
      surprise > 1
        ? Math.sign(off) === Math.sign(lock.drift)
          ? lock.drift + Math.sign(off)
          : Math.sign(off)
        : lock.drift * 0.7;
    if (Math.abs(lock.drift) >= 3) {
      lock.variance += off * off;
    }
    const gain = lock.variance / (lock.variance + noise);
    lock.hz *= 2 ** ((gain * off) / 1200);
    lock.variance *= 1 - gain;
    lock.missing = 0;
    // Stiffness belongs to the string: once known it only gets surer.
    lock.stiffness += 0.05 * (fit.stiffness - lock.stiffness);
    lock.stiffnessSpread = Math.max(1e-5, lock.stiffnessSpread * 0.98);
    return partials;
  }

  /** A new pitch has to hold still for a moment before it is shown. */
  private consider(
    guess: number,
    score: number,
    peaks: SpectralPeak[],
    resolutionHz: number,
    recentPluck: boolean,
  ): Partial[] | null {
    const partials = partialsOf(
      peaks,
      guess,
      TYPICAL_STIFFNESS,
      resolutionHz,
      this.finder.topHz,
    );
    const fit = fitPartials(partials, guess, resolutionHz);
    const best = partials.reduce((max, { snr }) => Math.max(max, snr), 0);
    if (!fit || best < START_SNR || score < neededScore(best)) {
      this.contender = null;
      return null;
    }
    const { hz } = fit;
    const contender = this.contender;
    if (
      contender == null ||
      Math.abs(centsBetween(hz, contender.hz)) > SAME_CONTENDER_CENTS
    ) {
      if (contender) {
        this.unsteady += 0.5;
      }
      this.contender = { hz, low: hz, high: hz, frames: 1 };
      return null;
    }
    contender.hz = hz;
    contender.low = Math.min(contender.low, hz);
    contender.high = Math.max(contender.high, hz);
    contender.frames += 1;
    if (centsBetween(contender.high, contender.low) > STEADY_CENTS) {
      this.unsteady += 1;
      this.contender = { hz, low: hz, high: hz, frames: 1 };
      return null;
    }
    const needed = recentPluck
      ? this.unsteady > 2
        ? FRAMES_WHEN_UNSTEADY
        : FRAMES_AFTER_PLUCK
      : this.lock && this.unsteady < 1
        ? FRAMES_TO_TAKE_OVER
        : FRAMES_WITHOUT_PLUCK;
    if (contender.frames < needed || (!recentPluck && isMainsHum(hz))) {
      return null;
    }
    this.contender = null;
    this.lock = {
      hz,
      variance: (2 * fit.sigmaCents) ** 2 + 1,
      stiffness: fit.stiffness,
      stiffnessSpread: 4e-5,
      drift: 0,
      glide: 0,
      lastFit: hz,
      missing: 0,
    };
    return partials;
  }

  private debugFrame(partials: Partial[]): AnalyzerDebug {
    const { finder, snapshot } = this;
    const bars = new Float32Array(SPECTRUM_BARS);
    let strongestBin = 1;
    let strongest = 0;
    for (let k = 1; k < finder.power.length; k++) {
      const bar = Math.floor(
        (k * finder.binHz * SPECTRUM_BARS) / SPECTRUM_MAX_HZ,
      );
      if (bar >= SPECTRUM_BARS) {
        break;
      }
      bars[bar] = Math.max(bars[bar], finder.power[k]);
      if (finder.power[k] > strongest) {
        strongest = finder.power[k];
        strongestBin = k;
      }
    }
    for (let i = 0; i < SPECTRUM_BARS; i++) {
      bars[i] = decibelBar(bars[i] / (strongest || 1));
    }
    const ladder = new Float32Array(DEBUG_PARTIALS);
    for (const { n, snr } of partials) {
      if (n <= DEBUG_PARTIALS) {
        ladder[n - 1] = Math.min(1, Math.log10(snr) / 6);
      }
    }
    const window = snapshot.subarray(LONG_WINDOW - 1024);
    let peak = 1e-6;
    for (const value of window) {
      peak = Math.max(peak, Math.abs(value));
    }
    return {
      waveform: Float32Array.from(
        downsampleSigned(window, DEBUG_POINTS),
        (value) => value / peak,
      ),
      spectrum: bars,
      partials: ladder,
      strongestHz: strongestBin * finder.binHz,
      stiffness: this.lock?.stiffness ?? 0,
      windowMs:
        (Math.min(LONG_WINDOW, Math.max(0, this.sinceOnset)) / this.rate) *
        1000,
      sampleRate: this.sampleRate,
    };
  }
}

function neededScore(snr: number): number {
  const loudness =
    (10 * Math.log10(snr) - FAINT_SNR_DB) / (LOUD_SNR_DB - FAINT_SNR_DB);
  const share = Math.max(0, Math.min(1, loudness));
  return FAINT_SCORE + share * (LOUD_SCORE - FAINT_SCORE);
}

/** Is `hz` the second to eighth partial of `f1`? */
function isOvertone(hz: number, f1: number): boolean {
  const n = Math.round(hz / f1);
  return n >= 2 && n <= 8 && Math.abs(centsBetween(hz, n * f1)) < 30;
}

/** 60 dB from top to bottom. */
function decibelBar(share: number): number {
  return Math.max(0, 1 + Math.log10(share + 1e-12) / 6);
}

/** A steady tone nobody plucked on a multiple of 50 or 60 Hz comes from the wall socket. */
function isMainsHum(hz: number): boolean {
  return [50, 60].some((mains) => {
    const nearest = Math.max(1, Math.round(hz / mains)) * mains;
    return Math.abs(centsBetween(hz, nearest)) < HUM_CENTS;
  });
}
