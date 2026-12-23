import { mulberry32 } from "../random";

export const WAVE_RATE = 32000;
const WAVE_SEC = 2;
const TOP_HZ = 12000;
const LEVEL = 0.12;

export type WaveOptions = {
  /** Strength of harmonic `h`, which lies at `hz`. */
  harmonic: (h: number, hz: number) => number;
  /** How far apart the players of the section are, in cents. 0 is one clean tone. */
  spread?: number;
};

/**
 * A tone that repeats without a seam: every partial makes a whole number of turns. With `spread`
 * each harmonic is a small cloud of partials with random phases, which beats like a section of
 * players rather than like one oscillator.
 */
export function renderWave(
  frequency: number,
  { harmonic, spread = 0 }: WaveOptions,
): Float32Array<ArrayBuffer> {
  const length = WAVE_SEC * WAVE_RATE;
  const out = new Float32Array(length);
  const rng = mulberry32(Math.round(frequency * 10));
  let power = 0;
  for (let h = 1; frequency * h < TOP_HZ; h++) {
    const level = harmonic(h, frequency * h);
    if (level < 1e-3) {
      continue;
    }
    const voices = spread ? 5 : 1;
    for (let v = 0; v < voices; v++) {
      const place = voices === 1 ? 0 : (v / (voices - 1)) * 2 - 1;
      const hz = frequency * h * 2 ** ((place * spread) / 1200);
      const amp = level * Math.exp(-2 * place * place);
      const turns = Math.round(hz * WAVE_SEC);
      power += (amp * amp) / 2;
      addSine(out, (2 * Math.PI * turns) / length, amp, rng() * 2 * Math.PI);
    }
  }
  const gain = LEVEL / Math.sqrt(power);
  for (let i = 0; i < length; i++) {
    out[i] *= gain;
  }
  return out;
}

function addSine(out: Float32Array, step: number, amp: number, phase: number) {
  const turn = 2 * Math.cos(step);
  let before = amp * Math.sin(phase - step);
  let current = amp * Math.sin(phase);
  for (let i = 0; i < out.length; i++) {
    out[i] += current;
    const next = turn * current - before;
    before = current;
    current = next;
  }
}

export type StruckOptions = {
  sec: number;
  partials: readonly { ratio: number; amp: number; decay: number }[];
};

/** A bar, a string or a tine hit once: partials that only fade. */
export function renderStruck(
  frequency: number,
  { sec, partials }: StruckOptions,
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(sec * WAVE_RATE));
  const rng = mulberry32(Math.round(frequency * 10));
  for (const { ratio, amp, decay } of partials) {
    const hz = frequency * ratio;
    if (hz >= TOP_HZ) {
      continue;
    }
    const step = (2 * Math.PI * hz) / WAVE_RATE;
    const fade = Math.exp(-1 / (decay * WAVE_RATE));
    const a = 2 * fade * Math.cos(step);
    const b = fade * fade;
    const phase = rng() * 0.6;
    let before = (LEVEL * amp * Math.sin(phase - step)) / fade;
    let current = LEVEL * amp * Math.sin(phase);
    for (let i = 0; i < out.length; i++) {
      out[i] += current;
      const next = a * current - b * before;
      before = current;
      current = next;
    }
  }
  const tail = Math.round(0.1 * WAVE_RATE);
  for (let i = 0; i < tail; i++) {
    out[out.length - 1 - i] *= i / tail;
  }
  return out;
}
