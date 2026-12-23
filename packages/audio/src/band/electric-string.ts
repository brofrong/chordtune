import { mulberry32 } from "../random";
import type { StringTouch } from "../string-synth";

export const ELECTRIC_RATE = 24000;
export const ELECTRIC_RING_SEC = 4;

const LEVEL = 0.07;
const TOP_HZ = 7500;
/** Where a partial is given up, against `LEVEL`: −70 dB. */
const SILENCE = 2e-5;
/** From the bridge, as shares of the string: a pick over the neck pickup's edge. */
const PICK_AT = 0.13;
const PICKUP_AT = 0.21;
const INHARMONICITY = 4e-5;

/**
 * A solid-body string as its pickup hears it, before any amp: no wood, less attack noise and a
 * note that lives several times longer than on an acoustic, which is what an amp needs to sustain.
 */
export function renderElectricString(
  frequency: number,
  { touch = "pick", take = 0 }: { touch?: StringTouch; take?: number } = {},
): Float32Array<ArrayBuffer> {
  const rng = mulberry32(Math.round(frequency * 100) + take * 7919);
  const muted = touch === "palm" || touch === "dead" || touch === "slap";
  const sec = touch === "palm" ? 0.7 : muted ? 0.15 : ELECTRIC_RING_SEC;
  const out = new Float32Array(Math.round(sec * ELECTRIC_RATE));
  const pick = PICK_AT + (rng() - 0.5) * 0.03;
  const soft = touch === "legato" ? 0.5 : touch === "palm" ? 0.35 : 0;
  let power = 0;
  const partials: { hz: number; amp: number; decay: number }[] = [];
  for (let h = 1; h <= 70; h++) {
    const hz = frequency * h * Math.sqrt(1 + INHARMONICITY * h * h);
    if (hz > TOP_HZ) {
      break;
    }
    const amp =
      ((Math.abs(Math.sin(Math.PI * h * pick)) + 0.05) *
        (Math.abs(Math.sin(Math.PI * h * PICKUP_AT)) + 0.05) *
        (0.9 + rng() * 0.2)) /
      h ** (0.75 + soft) /
      // The pickup's own resonance and the cable end the treble.
      Math.sqrt(1 + (hz / 4200) ** 4);
    const open =
      (2.6 * Math.min(1.3, (196 / frequency) ** 0.35)) /
      (1 + 0.45 * (hz / 1000) ** 1.2);
    const decay =
      touch === "palm" ? 1 / (1 / open + 9 + hz / 70) : muted ? 0.012 : open;
    partials.push({ hz, amp, decay });
    power += (amp * amp) / 2;
  }
  const gain = LEVEL / Math.sqrt(power);
  for (const { hz, amp, decay } of partials) {
    ring(out, hz, amp * gain, decay, rng() * 2 * Math.PI);
  }
  const attack = ELECTRIC_RATE * (touch === "legato" ? 0.008 : 0.0015);
  for (let i = 0; i < attack; i++) {
    out[i] *= i / attack;
  }
  if (touch !== "legato") {
    scrape(out, rng, LEVEL * (muted ? 1.4 : 0.8));
  }
  const fade = Math.floor(Math.min(out.length / 3, ELECTRIC_RATE * 0.5));
  for (let i = 0; i < fade; i++) {
    out[out.length - 1 - i] *= i / fade;
  }
  return out;
}

function ring(
  out: Float32Array,
  hz: number,
  amp: number,
  decay: number,
  phase: number,
) {
  const length = Math.min(
    out.length,
    Math.ceil(decay * Math.log(amp / SILENCE) * ELECTRIC_RATE),
  );
  const step = (2 * Math.PI * hz) / ELECTRIC_RATE;
  const fade = Math.exp(-1 / (decay * ELECTRIC_RATE));
  const a = 2 * fade * Math.cos(step);
  const b = fade * fade;
  let before = amp * Math.sin(phase);
  let current = amp * fade * Math.sin(phase + step);
  for (let i = 0; i < length; i++) {
    out[i] += before;
    const next = a * current - b * before;
    before = current;
    current = next;
  }
}

/** The pick leaving the string. */
function scrape(out: Float32Array, rng: () => number, amp: number) {
  let high = 0;
  let low = 0;
  const length = Math.min(out.length, ELECTRIC_RATE * 0.03);
  for (let i = 0; i < length; i++) {
    high += 0.5 * (rng() * 2 - 1 - high);
    low += 0.12 * (high - low);
    out[i] += (high - low) * amp * Math.exp(-i / (ELECTRIC_RATE * 0.004));
  }
}
