import { mulberry32 } from "../../random";
import type { FxParams } from "../modules";
import { Fft } from "./fft";

export type CabName = Exclude<FxParams<"cabinet">["cab"], "user">;

type CabShape = {
  /** Level in dB at each frequency in Hz, joined smoothly. */
  curve: readonly (readonly [hz: number, db: number])[];
  /** How uneven the cone gets once it stops moving as one piece, dB. */
  breakup: number;
};

const CAB_IR_SEC = 0.042;
const DESIGN_SIZE = 8192;
/** The cone moves as one piece below this. */
const BREAKUP_FROM_HZ = 900;

/**
 * Close-miked speakers, drawn from published responses of the speakers and a dynamic mic on the
 * cone. A guitar cab is a steep lowpass: without it a distorted amp is all fizz.
 */
const CABS: Record<CabName, CabShape> = {
  // Jensen C12N, open back: loose lows, glassy top.
  "american-2x12": {
    curve: [
      [40, -20],
      [70, -7],
      [105, 1],
      [180, 0],
      [400, -3],
      [900, -1],
      [1800, 2],
      [3000, 6],
      [4200, 4],
      [5500, 0],
      [7000, -9],
      [10000, -24],
      [16000, -45],
    ],
    breakup: 2,
  },
  // Roland's own 12": flat and wide, the sound of clean chorus.
  "jazz-2x12": {
    curve: [
      [40, -18],
      [75, -4],
      [120, 0],
      [300, -1],
      [800, 0],
      [2000, 1],
      [3500, 4],
      [5500, 2],
      [7500, -4],
      [10000, -14],
      [16000, -36],
    ],
    breakup: 1.2,
  },
  // Celestion Blue, open back: chiming upper middle.
  "chime-2x12": {
    curve: [
      [40, -22],
      [75, -7],
      [110, 1],
      [220, 0],
      [500, -3],
      [1000, -1],
      [1700, 3],
      [2600, 6],
      [3800, 5],
      [5000, 1],
      [6500, -7],
      [9000, -21],
      [16000, -46],
    ],
    breakup: 2.4,
  },
  // Celestion Greenback, closed back: warm middle, early roll-off.
  "british-4x12": {
    curve: [
      [40, -20],
      [70, -6],
      [115, 3],
      [200, 1],
      [420, -2],
      [800, 0],
      [1500, 2],
      [2600, 5],
      [3500, 3],
      [4600, -2],
      [6000, -11],
      [8000, -24],
      [16000, -50],
    ],
    breakup: 2.2,
  },
  // Celestion Vintage 30, closed back: deep thump and the 2.5 kHz bite.
  "modern-4x12": {
    curve: [
      [40, -16],
      [65, -3],
      [105, 4],
      [180, 1],
      [420, -4],
      [800, -2],
      [1500, 1],
      [2500, 7],
      [3400, 5],
      [4700, 0],
      [6000, -8],
      [8000, -20],
      [16000, -48],
    ],
    breakup: 2.5,
  },
  // One old 12" in a small box: all middle.
  "tweed-1x12": {
    curve: [
      [50, -24],
      [90, -7],
      [140, 2],
      [280, 1],
      [600, 0],
      [1200, 2],
      [2200, 4],
      [3200, 3],
      [4200, -2],
      [5500, -11],
      [8000, -26],
      [16000, -48],
    ],
    breakup: 2.6,
  },
  // Sealed ten-inch bass stack: punch without the lowest octave.
  "bass-8x10": {
    curve: [
      [25, -18],
      [45, -6],
      [70, 0],
      [110, 2],
      [250, 0],
      [500, -1],
      [1000, 0],
      [2000, 3],
      [3200, 2],
      [4500, -5],
      [6500, -17],
      [10000, -32],
      [16000, -48],
    ],
    breakup: 1.8,
  },
  // One fifteen: round lows, little bite.
  "bass-1x15": {
    curve: [
      [25, -12],
      [40, -3],
      [60, 3],
      [100, 2],
      [250, 0],
      [600, -2],
      [1200, -2],
      [2200, -1],
      [3200, -7],
      [5000, -20],
      [8000, -34],
      [16000, -50],
    ],
    breakup: 1.4,
  },
  // What a magnetic pickup misses of an acoustic: the air and top modes, then the sparkle.
  "acoustic-body": {
    curve: [
      [50, -14],
      [80, -2],
      [102, 6],
      [135, 0],
      [195, 5],
      [280, -1],
      [450, -5],
      [900, -9],
      [1600, -8],
      [2600, -4],
      [4000, 0],
      [7000, 4],
      [11000, 3],
      [16000, -4],
      [20000, -14],
    ],
    breakup: 3,
  },
  // Straight into the desk, only without rumble and hiss.
  direct: {
    curve: [
      [20, -8],
      [35, 0],
      [1000, 0],
      [9000, 0],
      [14000, -6],
      [20000, -16],
    ],
    breakup: 0,
  },
};

export const CAB_NAMES = Object.keys(CABS) as CabName[];

/** Intended level of a cab at a frequency, before the breakup ripple. */
export function cabCurveDb(name: CabName, hz: number): number {
  const { curve } = CABS[name];
  const x = Math.log2(Math.max(hz, 1));
  let i = curve.findIndex(([at]) => at > hz);
  if (i === 0) {
    // Below the first point a closed box falls by 24 dB an octave.
    return curve[0][1] + 24 * (x - Math.log2(curve[0][0]));
  }
  if (i < 0) {
    i = curve.length;
    return curve[i - 1][1] - 30 * (x - Math.log2(curve[i - 1][0]));
  }
  const [fromHz, fromDb] = curve[i - 1];
  const [toHz, toDb] = curve[i];
  const t = (x - Math.log2(fromHz)) / (Math.log2(toHz) - Math.log2(fromHz));
  const eased = t * t * (3 - 2 * t);
  return fromDb + (toDb - fromDb) * (0.5 * t + 0.5 * eased);
}

const cache = new Map<string, Float32Array>();

/** Minimum-phase impulse response of a cab: it starts at once, so it adds no delay. */
export function cabImpulse(name: CabName, sampleRate: number): Float32Array {
  const key = `${name}:${sampleRate}`;
  let impulse = cache.get(key);
  if (!impulse) {
    impulse = renderCab(name, sampleRate);
    cache.set(key, impulse);
  }
  return impulse;
}

function renderCab(name: CabName, sampleRate: number): Float32Array {
  const { breakup } = CABS[name];
  const rng = mulberry32(CAB_NAMES.indexOf(name) * 1009 + 7);
  // Resonances of the cone: narrow, closer together as they go up.
  const modes = Array.from({ length: breakup ? 26 : 0 }, () => ({
    at: Math.log2(BREAKUP_FROM_HZ) + rng() * 3.4,
    width: 0.025 + rng() * 0.07,
    db: (rng() * 2.4 - 1.4) * breakup,
  }));
  const half = DESIGN_SIZE / 2;
  const db = new Float64Array(half + 1);
  for (let bin = 0; bin <= half; bin++) {
    const hz = Math.max(4, (bin * sampleRate) / DESIGN_SIZE);
    const x = Math.log2(hz);
    let level = Math.max(-90, cabCurveDb(name, hz));
    for (const mode of modes) {
      const d = (x - mode.at) / mode.width;
      if (Math.abs(d) < 4) level += mode.db * Math.exp(-d * d);
    }
    db[bin] = level;
  }
  const impulse = minimumPhase(
    db,
    Math.min(half, Math.ceil(CAB_IR_SEC * sampleRate)),
  );
  // The same loudness for every cab, judged on the slope of a guitar's spectrum.
  let power = 0;
  let weight = 0;
  for (let hz = 82; hz < 6000; hz *= 1.06) {
    const w = 1 / (1 + (hz / 700) ** 1.5);
    power += w * 10 ** (db[Math.round((hz * DESIGN_SIZE) / sampleRate)] / 10);
    weight += w;
  }
  const gain = Math.sqrt(weight / power);
  for (let i = 0; i < impulse.length; i++) {
    impulse[i] *= gain;
  }
  return impulse;
}

/** Turns levels (dB, from 0 Hz to Nyquist) into the shortest impulse response that has them. */
function minimumPhase(db: Float64Array, length: number): Float32Array {
  const size = (db.length - 1) * 2;
  const fft = new Fft(size);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    re[i] = (db[i < db.length ? i : size - i] * Math.LN10) / 20;
  }
  fft.inverse(re, im);
  for (let i = 1; i < size / 2; i++) {
    re[i] *= 2;
    re[size - i] = 0;
  }
  im.fill(0);
  fft.forward(re, im);
  for (let i = 0; i < size; i++) {
    const gain = Math.exp(re[i]);
    const phase = im[i];
    re[i] = gain * Math.cos(phase);
    im[i] = gain * Math.sin(phase);
  }
  fft.inverse(re, im);
  const out = new Float32Array(length);
  const fade = Math.floor(length / 4);
  for (let i = 0; i < length; i++) {
    const left = length - i;
    out[i] =
      re[i] * (left < fade ? 0.5 - 0.5 * Math.cos((Math.PI * left) / fade) : 1);
  }
  return out;
}

const USER_IR_MAX_SEC = 0.2;

/** Prepares someone's own impulse response: context rate, no leading silence, usual loudness. */
export function prepareImpulse(
  samples: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const level = Math.abs(samples[i]);
    if (level > peak && Number.isFinite(level)) peak = level;
  }
  if (!(peak > 0) || !(fromRate > 0)) {
    return Float32Array.of(1);
  }
  let start = 0;
  while (!(Math.abs(samples[start]) > peak * 0.01)) {
    start++;
  }
  const ratio = fromRate / toRate;
  const length = Math.max(
    1,
    Math.min(
      Math.floor((samples.length - start) / ratio),
      Math.floor(USER_IR_MAX_SEC * toRate),
    ),
  );
  const out = new Float32Array(length);
  // Windowed sinc, narrowed when going down so nothing folds back.
  const cutoff = Math.min(1, 1 / ratio);
  const reach = Math.ceil(16 / cutoff);
  let energy = 0;
  for (let i = 0; i < length; i++) {
    const at = start + i * ratio;
    const middle = Math.floor(at);
    let sum = 0;
    for (let j = middle - reach + 1; j <= middle + reach; j++) {
      const sample = samples[j];
      if (!Number.isFinite(sample)) continue;
      const d = at - j;
      const x = Math.PI * d * cutoff;
      const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x;
      sum +=
        sample * cutoff * sinc * (0.5 + 0.5 * Math.cos((Math.PI * d) / reach));
    }
    const left = length - i;
    out[i] = sum * Math.min(1, left / (length / 8));
    energy += out[i] * out[i];
  }
  const gain = energy > 0 ? USER_IR_NORM / Math.sqrt(energy) : 1;
  for (let i = 0; i < length; i++) {
    out[i] *= gain;
  }
  return out;
}

/** Root of the summed squares that the built-in cabs have on average. */
const USER_IR_NORM = 0.55;
