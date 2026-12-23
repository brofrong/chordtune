import { mulberry32 } from "./random";

export const STRING_RATE = 24000;
export const STRING_RING_SEC = 3;

/** A dead tab note hits one string. A slap lands on the whole instrument. */
export type StringTouch = "pick" | "legato" | "palm" | "dead" | "slap";

export type StringOptions = {
  touch?: StringTouch;
  take?: number;
};

const LEVEL = 0.07;
const LEVEL_WINDOW_SEC = 0.25;
const MAX_PARTIALS = 60;
const MAX_HZ = 10000;
const INHARMONICITY = 6e-5;
const SILENCE = 3e-4;
const FADE_OUT_SEC = 0.5;
const LINGERING_PARTIALS = 8;

// Open strings in fixtures/notes. Relative peaks (dB) in a 75 ms Hann window at
// the attack, and amplitude decay times (s) fitted over the first 750 ms.
// Rounded and smoothed where a weak partial falls into the recording noise.
const STRINGS = [
  {
    hz: 82.41,
    db: [-11, 0, -14, -18, -24, -22, -20, -37, -50, -38, -34, -42],
    decay: [0.44, 0.68, 0.44, 0.99, 1, 0.9, 0.56, 0.45],
  },
  {
    hz: 110,
    db: [0, -2, -15, -21, -32, -24, -23, -32, -40, -38, -28, -34],
    decay: [0.95, 0.75, 1.24, 1.2, 0.9, 0.61, 0.34, 0.18],
  },
  {
    hz: 146.83,
    db: [-4, -9, 0, -20, -29, -24, -21, -20, -48, -40, -27, -39],
    decay: [1.3, 1.2, 0.52, 1, 0.53, 0.26, 0.4, 0.36],
  },
  {
    hz: 196,
    db: [0, -8, -21, -50, -42, -27, -32, -49, -43, -40, -40, -54],
    decay: [0.3, 0.59, 0.66, 0.48, 0.5, 0.4, 0.29, 0.24],
  },
  {
    hz: 246.94,
    db: [-2, 0, -25, -29, -24, -39, -36, -43, -31, -32, -41, -47],
    decay: [0.34, 0.42, 0.98, 0.35, 0.65, 0.45, 0.37, 0.4],
  },
  {
    hz: 329.63,
    db: [0, -15, -18, -43, -26, -27, -33, -44, -41, -33, -34, -42],
    decay: [0.41, 0.26, 0.35, 0.55, 0.49, 0.22, 0.26, 0.18],
  },
];

export function renderString(
  frequency: number,
  { touch = "pick", take = 0 }: StringOptions = {},
): Float32Array<ArrayBuffer> {
  if (touch === "dead" || touch === "slap") {
    return impact(
      touch === "slap",
      touch === "slap" ? take : take + Math.round(frequency),
    );
  }

  const rng = mulberry32(Math.round(frequency * 100) + take * 7919);
  const pluckAt = 0.16 + rng() * 0.1;
  const hi = STRINGS.findLastIndex((s) => s.hz < frequency) + 1;
  const a = STRINGS[Math.max(0, hi - 1)];
  const b = STRINGS[hi] ?? a;
  const mix = a === b ? 0 : (frequency - a.hz) / (b.hz - a.hz);
  // The wound strings lose their very high harmonics much faster.
  const treble = Math.max(0, Math.min(1, (frequency - 190) / 110));
  const rolloff = touch === "legato" ? 0.65 : touch === "palm" ? 0.32 : 0;
  const partials: { hz: number; amp: number; decay: number }[] = [];
  let power = 0;
  for (let h = 1; h <= MAX_PARTIALS; h++) {
    const hz =
      frequency *
      h *
      Math.sqrt((1 + INHARMONICITY * h * h) / (1 + INHARMONICITY));
    if (hz > MAX_HZ) break;

    // Blend the neighbouring spectra in dB. The pick moves between takes,
    // shifting the nulls in the upper harmonics.
    const node = Math.abs(Math.sin(Math.PI * h * pluckAt));
    const i = h - 1;
    const level =
      i < a.db.length
        ? 10 ** ((a.db[i] * (1 - mix) + b.db[i] * mix) / 20) *
          (0.65 + 0.55 * node)
        : ((0.55 + 0.9 * treble) * node) / h ** 1.28;
    const amp = (level * (0.85 + rng() * 0.3)) / h ** rolloff;
    const open =
      i < a.decay.length
        ? (a.decay[i] * (1 - mix) + b.decay[i] * mix) *
          Math.min(1, b.hz / frequency)
        : 1 / (1 + (2.4 - treble * 1.25) * (hz / 1000) ** 1.3);
    power +=
      ((amp * amp) / 2) *
      (open / (2 * LEVEL_WINDOW_SEC)) *
      (1 - Math.exp((-2 * LEVEL_WINDOW_SEC) / open));
    const decay = touch === "palm" ? 1 / (1 / open + 14 + hz / 60) : open;
    partials.push({ hz, amp, decay });
  }

  const gain = LEVEL / Math.sqrt(power);
  const out = new Float32Array(Math.floor(STRING_RING_SEC * STRING_RATE));
  let length = 0;
  const add = (hz: number, amp: number, decay: number, phase: number) => {
    length = Math.max(length, addPartial(out, hz, amp, decay, phase));
  };
  partials.forEach(({ hz, amp, decay }, index) => {
    const phase = rng() * 2 * Math.PI;
    if (touch !== "palm" && index < LINGERING_PARTIALS) {
      // The two directions of vibration decay and drift apart at different rates.
      add(hz, amp * gain * 0.8, decay * 0.85, phase);
      add(hz + 0.15 + rng() * 0.3, amp * gain * 0.2, decay * 1.8, phase);
    } else {
      add(hz, amp * gain, decay, phase);
    }
  });

  // Tension is highest on release. Read the first few cycles slightly sharp,
  // settling smoothly to concert pitch without affecting the player's bends.
  const attack =
    STRING_RATE * (touch === "legato" ? 0.009 : 0.002 + rng() * 0.003);
  const settle = Math.floor(STRING_RATE * 0.12);
  const pull = touch === "legato" ? 0 : ((0.002 + rng() * 0.004) * settle) / 3;
  for (let i = settle - 1; i >= 0; i--) {
    const pos = Math.max(0, i - pull * (1 - i / settle) ** 3);
    const j = Math.floor(pos);
    out[i] =
      (out[j] + (pos - j) * (out[j + 1] - out[j])) * Math.min(1, i / attack);
  }

  if (touch !== "legato") {
    const strength = touch === "palm" ? 0.5 : 0.32;
    addPartial(out, 106, LEVEL * strength, 0.025);
    addPartial(out, 202, LEVEL * strength, 0.018);
    brush(out, rng, LEVEL * (0.4 + rng() * 0.35), 0.005, 0);
  }
  const fade = Math.floor(Math.min(length / 4, FADE_OUT_SEC * STRING_RATE));
  for (let i = 0; i < fade; i++) {
    out[length - 1 - i] *= i / fade;
  }
  return out.slice(0, length);
}

/** Palm on the soundboard, followed by a tight cluster of string rattles.
 * None of these modes tracks the fretted chord. */
function impact(slap: boolean, take: number) {
  const rng = mulberry32(take + 17);
  const out = new Float32Array(Math.floor(STRING_RATE * 0.16));
  const level = LEVEL * (slap ? 2.15 : 0.95);
  if (slap) {
    addPartial(out, 104, level * 0.65, 0.021);
    addPartial(out, 194, level * 0.92, 0.016);
    addPartial(out, 378, -level * 0.47, 0.011);
  }
  for (let i = 0; i < (slap ? 6 : 1); i++) {
    const start = Math.floor(STRING_RATE * i * (0.0016 + rng() * 0.0008));
    const segment = out.subarray(start);
    addPartial(
      segment,
      450 + rng() * 1200,
      level * 0.47,
      0.006 + rng() * 0.006,
    );
    brush(segment, rng, level * 1.15, 0.007 + rng() * 0.005, 0.0006);
  }
  return out;
}

/** Two-pole resonator, with the phase set by the bridge response. */
function addPartial(
  out: Float32Array,
  hz: number,
  amp: number,
  decay: number,
  phase = 0,
): number {
  const audible = decay * Math.log(Math.abs(amp) / (LEVEL * SILENCE));
  const length = Math.min(out.length, Math.ceil(audible * STRING_RATE));
  if (!(length > 1)) return 0;
  const step = (2 * Math.PI * hz) / STRING_RATE;
  const fade = Math.exp(-1 / (decay * STRING_RATE));
  const a = 2 * fade * Math.cos(step);
  const b = fade * fade;
  let before = amp * Math.sin(phase);
  let current = amp * fade * Math.sin(phase + step);
  out[0] += before;
  for (let i = 1; i < length; i++) {
    out[i] += current;
    const next = a * current - b * before;
    before = current;
    current = next;
  }
  return length;
}

/** Band-limited contact noise, with a fast rise and a softer tail. */
function brush(
  out: Float32Array,
  rng: () => number,
  amp: number,
  decay: number,
  rise: number,
) {
  const length = Math.min(out.length, Math.floor(7 * decay * STRING_RATE));
  let high = 0;
  let low = 0;
  for (let i = 1; i < length; i++) {
    const noise = rng() * 2 - 1;
    high += 0.72 * (noise - high);
    low += 0.19 * (high - low);
    const t = i / STRING_RATE;
    out[i] +=
      (high - low) *
      amp *
      Math.exp(-t / decay) *
      (rise ? Math.min(1, t / rise) : 1);
  }
}
