import { mulberry32 } from "../random";
import { WAVE_RATE } from "./synth-waves";

type Ring = {
  hz: number;
  /** Where the pitch falls to, and how fast. */
  to?: number;
  fall?: number;
  amp: number;
  decay: number;
};
type Hiss = {
  amp: number;
  decay: number;
  /** One-pole edges of the noise, Hz. */
  low: number;
  high: number;
};
type Drum = { sec: number; rings?: Ring[]; hiss?: Hiss[]; choke?: string };

const METAL = [2.0, 3.01, 4.16, 5.43, 6.79, 8.21];

function metal(hz: number, amp: number, decay: number): Ring[] {
  return METAL.map((ratio) => ({ hz: hz * ratio, amp, decay }));
}

function tom(hz: number): Drum {
  return {
    sec: 0.8,
    rings: [
      { hz: hz * 1.5, to: hz, fall: 0.04, amp: 0.55, decay: 0.2 },
      { hz: hz * 1.6, amp: 0.12, decay: 0.07 },
    ],
    hiss: [{ amp: 0.25, decay: 0.012, low: 300, high: 5000 }],
  };
}

const KICK: Drum = {
  sec: 0.45,
  rings: [
    { hz: 170, to: 52, fall: 0.028, amp: 0.85, decay: 0.13 },
    { hz: 2400, amp: 0.1, decay: 0.004 },
  ],
  hiss: [{ amp: 0.25, decay: 0.006, low: 800, high: 6000 }],
};
const SNARE: Drum = {
  sec: 0.4,
  rings: [
    { hz: 240, to: 185, fall: 0.02, amp: 0.4, decay: 0.07 },
    { hz: 330, amp: 0.2, decay: 0.045 },
  ],
  hiss: [
    { amp: 0.75, decay: 0.075, low: 1200, high: 9000 },
    { amp: 0.5, decay: 0.01, low: 2500, high: 12000 },
  ],
};
const HAT: Drum = {
  sec: 0.12,
  rings: metal(1560, 0.025, 0.02),
  hiss: [{ amp: 0.4, decay: 0.022, low: 7000, high: 15000 }],
  choke: "hat",
};
const OPEN_HAT: Drum = {
  ...HAT,
  sec: 0.9,
  rings: metal(1560, 0.02, 0.16),
  hiss: [{ amp: 0.35, decay: 0.2, low: 6500, high: 15000 }],
};
const CRASH: Drum = {
  sec: 2.4,
  rings: metal(980, 0.025, 0.7),
  hiss: [
    { amp: 0.35, decay: 0.55, low: 3500, high: 14000 },
    { amp: 0.3, decay: 0.05, low: 1500, high: 14000 },
  ],
};
const RIDE: Drum = {
  sec: 1.6,
  rings: metal(1330, 0.035, 0.45),
  hiss: [{ amp: 0.16, decay: 0.25, low: 6000, high: 14000 }],
};
const CLICK: Drum = {
  sec: 0.08,
  rings: [
    { hz: 1700, amp: 0.45, decay: 0.012 },
    { hz: 2600, amp: 0.2, decay: 0.008 },
  ],
};
const CLAP: Drum = {
  sec: 0.3,
  hiss: [{ amp: 0.7, decay: 0.06, low: 900, high: 4500 }],
};
const SHAKER: Drum = {
  sec: 0.1,
  hiss: [{ amp: 0.2, decay: 0.025, low: 5000, high: 13000 }],
};

/** General MIDI keys. The rest of the percussion map falls back to the nearest relative. */
const KIT: Record<number, Drum> = {
  35: KICK,
  36: KICK,
  37: CLICK,
  38: SNARE,
  39: CLAP,
  40: SNARE,
  41: tom(75),
  42: HAT,
  43: tom(88),
  44: HAT,
  45: tom(105),
  46: OPEN_HAT,
  47: tom(125),
  48: tom(150),
  49: CRASH,
  50: tom(178),
  51: RIDE,
  52: CRASH,
  53: RIDE,
  54: SHAKER,
  55: CRASH,
  56: CLICK,
  57: CRASH,
  59: RIDE,
};

export function drumOf(key: number): Drum {
  return (
    KIT[key] ??
    (key < 41 ? KICK : key < 60 ? RIDE : key < 69 ? tom(key * 2.6) : SHAKER)
  );
}

export function renderDrum(key: number): Float32Array<ArrayBuffer> {
  const { sec, rings = [], hiss = [] } = drumOf(key);
  const out = new Float32Array(Math.round(sec * WAVE_RATE));
  const rng = mulberry32(key);
  for (const { hz, to = hz, fall = 1, amp, decay } of rings) {
    let phase = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / WAVE_RATE;
      out[i] += amp * Math.exp(-t / decay) * Math.sin(phase);
      phase +=
        (2 * Math.PI * (to + (hz - to) * Math.exp(-t / fall))) / WAVE_RATE;
    }
  }
  for (const { amp, decay, low, high } of hiss) {
    const cutLow = 1 - Math.exp((-2 * Math.PI * low) / WAVE_RATE);
    const cutHigh = 1 - Math.exp((-2 * Math.PI * high) / WAVE_RATE);
    let bottom = 0;
    let top = 0;
    for (let i = 0; i < out.length; i++) {
      top += cutHigh * (rng() * 2 - 1 - top);
      bottom += cutLow * (top - bottom);
      out[i] += amp * Math.exp(-i / WAVE_RATE / decay) * (top - bottom);
    }
  }
  const tail = Math.round(0.02 * WAVE_RATE);
  for (let i = 0; i < tail; i++) {
    out[out.length - 1 - i] *= i / tail;
  }
  return out;
}
