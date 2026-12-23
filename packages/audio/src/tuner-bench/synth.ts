import { mulberry32 } from "../random";

export const BENCH_RATE = 48000;

export type Pluck = {
  hz: number;
  /** Seconds from the start of the scene. */
  at: number;
  /** Peak amplitude, about what a laptop microphone records at half a metre. */
  level?: number;
  /** Stiffness: partial n sounds at n·f0·√(1 + B·n²). */
  inharmonicity?: number;
  /** Decay time of the fundamental, seconds to 1/e. */
  decay?: number;
  seed?: number;
  /** The peg turns while the note rings: from this many cents away, over `turnSec`. */
  turnCents?: number;
  turnSec?: number;
};

const TURN_FROM_SEC = 0.5;

/** Where the string is on its way to `hz`, cents. */
function turnedOff(pluck: Pluck, sinceSec: number): number {
  const { turnCents = 0, turnSec = 1 } = pluck;
  const share = Math.min(1, Math.max(0, (sinceSec - TURN_FROM_SEC) / turnSec));
  return turnCents * (1 - share);
}

/** What a tuner should show: the first partial, where a strobe tuner stands still. */
export function pluckTruth(pluck: Pluck, sinceSec: number): number {
  const { hz, inharmonicity = 6e-5 } = pluck;
  const off = turnedOff(pluck, sinceSec);
  return hz * Math.sqrt(1 + inharmonicity) * 2 ** (off / 1200);
}

/** A laptop or phone microphone hears little below 150 Hz: about 12 dB per octave. */
function smallMic(hz: number): number {
  const x = (hz / 150) ** 2;
  return x / Math.sqrt(1 + x * x);
}

export function addPluck(out: Float32Array, pluck: Pluck, rate = BENCH_RATE) {
  const { hz, at, level = 0.05, inharmonicity = 6e-5, seed = 1 } = pluck;
  const decay = pluck.decay ?? 2.6 * (82 / hz) ** 0.45;
  const random = mulberry32(seed);
  const start = Math.round(at * rate);
  const position = 0.12 + random() * 0.18;
  const partials: { w: number; a: number; d: number; phase: number }[] = [];
  let sum = 0;
  for (let n = 1; n <= 30; n++) {
    const f = n * hz * Math.sqrt(1 + inharmonicity * n * n);
    if (f > 9000) {
      break;
    }
    const a =
      (Math.abs(Math.sin(Math.PI * n * position)) / n) *
      smallMic(f) *
      (0.4 + 1.2 * random());
    sum += a;
    const d = decay / (1 + 0.12 * (n - 1) + 0.004 * (n - 1) ** 2);
    // Two planes of vibration a hair apart, so the partial beats slowly as it dies.
    const split = 0.12 * random();
    partials.push({
      w: 2 * Math.PI * (f + split / 2),
      a: a * 0.75,
      d,
      phase: 0,
    });
    partials.push({
      w: 2 * Math.PI * (f - split / 2),
      a: a * 0.25,
      d: d * 1.6,
      phase: random(),
    });
  }
  const end = Math.min(out.length, start + Math.round(rate * decay * 7));
  for (const { w, a, d, phase } of partials) {
    const gain = (a / sum) * level * 1.6;
    // Rotation instead of sin() per sample: a scene is half a minute long.
    const k = Math.exp(-1 / (d * rate));
    let cos = Math.cos(w / rate) * k;
    let sin = Math.sin(w / rate) * k;
    let re = Math.cos(phase) * gain;
    let im = Math.sin(phase) * gain;
    for (let i = start; i < end; i++) {
      if (pluck.turnCents && (i - start) % 64 === 0) {
        const now = w * 2 ** (turnedOff(pluck, (i - start) / rate) / 1200);
        cos = Math.cos(now / rate) * k;
        sin = Math.sin(now / rate) * k;
      }
      // The pick lets go over the first two milliseconds.
      out[i] += im * Math.min(1, (i - start) / (0.002 * rate));
      const next = re * cos - im * sin;
      im = re * sin + im * cos;
      re = next;
    }
  }
  const click = Math.round(0.012 * rate);
  for (let i = start; i < Math.min(out.length, start + click); i++) {
    out[i] += (random() * 2 - 1) * level * 0.5 * (1 - (i - start) / click) ** 2;
  }
}

/** Room noise with more bass than treble, by RMS. */
export function addNoise(out: Float32Array, level: number, seed = 7) {
  const random = mulberry32(seed);
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    const white = random() * 2 - 1;
    low += 0.02 * (white - low);
    out[i] += level * (0.8 * white + 9 * low);
  }
}

export function addHum(
  out: Float32Array,
  level: number,
  mains = 50,
  rate = BENCH_RATE,
) {
  const parts = [0.5, 1, 0.25, 0.5, 0.12, 0.3];
  for (let i = 0; i < out.length; i++) {
    let value = 0;
    for (let n = 0; n < parts.length; n++) {
      value +=
        parts[n] * Math.sin((2 * Math.PI * mains * (n + 1) * i) / rate + n);
    }
    out[i] += value * level;
  }
}

/** Mixes a recording in at a peak level, looped over the scene. */
export function addClip(
  out: Float32Array,
  clip: Float32Array,
  level: number,
  from = 0,
) {
  let peak = 1e-6;
  for (const value of clip) {
    peak = Math.max(peak, Math.abs(value));
  }
  for (let i = from; i < out.length; i++) {
    out[i] += (clip[(i - from) % clip.length] * level) / peak;
  }
}
