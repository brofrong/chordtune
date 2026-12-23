import { mulberry32 } from "./random";

/** A guitar has next to nothing above 10 kHz, so half the usual rate saves half the memory. */
export const STRING_RATE = 24000;
/** The longest a string rings, in seconds. */
export const STRING_RING_SEC = 3;

/**
 * How the string is set going: `pick`, `legato` (hammer-on, pull-off or slide, so no pick),
 * `palm` (short and dark) or `dead` (a knock with no pitch to speak of).
 */
export type StringTouch = "pick" | "legato" | "palm" | "dead";

export type StringOptions = {
  touch?: StringTouch;
  /** Takes of one note differ slightly, so that repeated hits are not copies. */
  take?: number;
};

const LEVEL = 0.07;
const LEVEL_WINDOW_SEC = 0.25;
const MAX_PARTIALS = 60;
const MAX_HZ = 10000;
/** Stiffness: partials run a little sharp of whole multiples. */
const INHARMONICITY = 6e-5;
/** A partial is dropped once it is this far down (−70 dB). */
const SILENCE = 3e-4;
/** The end of a long note; short ones give at most a quarter of themselves to it. */
const FADE_OUT_SEC = 0.5;
/** Partials that get the slow second decay and its beating. */
const LINGERING_PARTIALS = 8;

/** Air and top-plate resonances of an acoustic body. */
const BODY = [
  { hz: 108, width: 30, gain: 0.7 },
  { hz: 205, width: 45, gain: 0.8 },
  { hz: 400, width: 110, gain: 0.35 },
];

const ROLLOFF: Record<StringTouch, number> = {
  pick: 1.25,
  legato: 1.9,
  palm: 1.6,
  dead: 1.4,
};
/** The knock of the hit on the body and the scratch of the pick, against the string's level. */
const KNOCK: Record<StringTouch, number> = {
  pick: 0.5,
  legato: 0.15,
  palm: 0.8,
  dead: 1.2,
};
const SCRATCH: Record<StringTouch, number> = {
  pick: 0.7,
  legato: 0,
  palm: 0.5,
  dead: 1.6,
};
const KNOCK_DECAY_SEC = 0.022;
const SCRATCH_DECAY_SEC = 0.004;
const LEGATO_ATTACK_SEC = 0.006;

/**
 * One string of an acoustic guitar as a sum of decaying partials. The decays, the stretch of the
 * partials and the pluck position follow the recordings in `fixtures/notes`: the fundamental
 * fades over about a second, partials around 3 kHz within a tenth of one.
 */
export function renderString(
  frequency: number,
  { touch = "pick", take = 0 }: StringOptions = {},
): Float32Array<ArrayBuffer> {
  const rng = mulberry32(Math.round(frequency * 100) + take * 7919);
  const pluckAt = 0.2 + rng() * 0.06;
  const partials: { hz: number; amp: number; decay: number }[] = [];
  let power = 0;

  for (let h = 1; h <= MAX_PARTIALS; h++) {
    const hz =
      frequency *
      h *
      Math.sqrt((1 + INHARMONICITY * h * h) / (1 + INHARMONICITY));
    if (hz > MAX_HZ) {
      break;
    }
    const amp =
      (Math.sin(Math.PI * h * pluckAt) / h ** ROLLOFF[touch]) *
      bodyGain(hz) *
      (0.85 + rng() * 0.3);
    const open = openDecay(hz);
    power +=
      ((amp * amp) / 2) *
      (open / (2 * LEVEL_WINDOW_SEC)) *
      (1 - Math.exp((-2 * LEVEL_WINDOW_SEC) / open));
    partials.push({ hz, amp, decay: touchDecay(touch, hz, open) });
  }

  const gain = LEVEL / Math.sqrt(power);
  const out = new Float32Array(Math.floor(STRING_RING_SEC * STRING_RATE));
  let length = 0;
  const add = (hz: number, amp: number, decay: number) => {
    length = Math.max(length, addPartial(out, hz, amp, decay));
  };

  const rings = touch === "pick" || touch === "legato";
  partials.forEach(({ hz, amp, decay }, index) => {
    if (rings && index < LINGERING_PARTIALS) {
      // A string swings in two planes: one feeds the body and dies soon, the other lingers.
      add(hz, amp * gain * 0.75, decay * 0.8);
      add(hz + 0.15 + rng() * 0.3, amp * gain * 0.25, decay * 1.9);
    } else {
      add(hz, amp * gain, decay);
    }
  });
  if (touch === "legato") {
    const attack = Math.floor(LEGATO_ATTACK_SEC * STRING_RATE);
    for (let i = 0; i < attack; i++) {
      out[i] *= i / attack;
    }
  }
  for (const mode of BODY) {
    add(mode.hz, LEVEL * KNOCK[touch] * mode.gain, KNOCK_DECAY_SEC);
  }
  addScratch(out, LEVEL * SCRATCH[touch], rng);

  const samples = out.slice(0, length);
  const fade = Math.floor(Math.min(length / 4, FADE_OUT_SEC * STRING_RATE));
  for (let i = 0; i < fade; i++) {
    samples[length - 1 - i] *= i / fade;
  }
  return samples;
}

function bodyGain(hz: number): number {
  let gain = 0.6;
  for (const mode of BODY) {
    gain += mode.gain / (1 + ((hz - mode.hz) / mode.width) ** 2);
  }
  // The body is too small to carry the lowest notes' fundamental.
  return (gain * hz * hz) / (hz * hz + 70 * 70);
}

function openDecay(hz: number): number {
  return 1 / (1 + 1.7 * (hz / 1000) ** 1.3);
}

function touchDecay(touch: StringTouch, hz: number, open: number): number {
  switch (touch) {
    case "palm":
      return 1 / (1 / open + 9 + hz / 100);
    case "dead":
      return 0.016;
    default:
      return open;
  }
}

/** Adds a decaying sine from zero; returns the sample at which it has died away. */
function addPartial(
  out: Float32Array,
  hz: number,
  amp: number,
  decay: number,
): number {
  const audible = decay * Math.log(Math.abs(amp) / (LEVEL * SILENCE));
  const length = Math.min(out.length, Math.ceil(audible * STRING_RATE));
  if (!(length > 1)) {
    return 0;
  }
  // Two-pole resonator: the decaying sine without a sine per sample.
  const step = (2 * Math.PI * hz) / STRING_RATE;
  const fade = Math.exp(-1 / (decay * STRING_RATE));
  const a = 2 * fade * Math.cos(step);
  const b = fade * fade;
  let before = 0;
  let current = amp * fade * Math.sin(step);
  for (let i = 1; i < length; i++) {
    out[i] += current;
    const next = a * current - b * before;
    before = current;
    current = next;
  }
  return length;
}

function addScratch(out: Float32Array, amp: number, rng: () => number) {
  if (amp === 0) {
    return;
  }
  const length = Math.floor(SCRATCH_DECAY_SEC * 6 * STRING_RATE);
  let low = 0;
  for (let i = 1; i < length; i++) {
    const noise = rng() * 2 - 1;
    low += 0.35 * (noise - low);
    // Above about 1.5 kHz only: a scratch, not a thump.
    out[i] +=
      (noise - low) * amp * Math.exp(-i / (SCRATCH_DECAY_SEC * STRING_RATE));
  }
}
