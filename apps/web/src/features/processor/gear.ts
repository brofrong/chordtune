/**
 * What belongs to the player's guitar, interface and room rather than to a tone: it stays on the
 * device, is remembered for every input separately and never travels with a shared tone.
 */
import { suggestInputGainDb } from "@chordtune/audio";

export type InputGear = {
  gainDb: number;
  gate: boolean;
  gateDb: number;
};

export type Gear = {
  deviceId: string | null;
  /** Browsers may give the same interface another id; its name is the second try. */
  deviceLabel: string | null;
  /** From 0. Null until chosen, by hand or by hearing where the guitar is. */
  channel: number | null;
  outputId: string | null;
  /** 0–1. */
  volume: number;
  inputs: Record<string, InputGear>;
};

export const MIN_GAIN_DB = -12;
export const MAX_GAIN_DB = 30;
export const MIN_GATE_DB = -90;
export const MAX_GATE_DB = -24;
/** The gate opens this much above the noise it was shown. */
const GATE_ABOVE_NOISE_DB = 6;
/** Quieter than this through the whole strum: nothing is plugged in. */
const NOTHING_HEARD_DB = -58;
/** Noise this close to the strum is not noise: somebody was playing. */
const LEAST_RANGE_DB = 14;

export const DEFAULT_INPUT_GEAR: InputGear = {
  // Where a passive guitar in an instrument socket usually lands.
  gainDb: 12,
  gate: false,
  gateDb: -60,
};

export const DEFAULT_GEAR: Gear = {
  deviceId: null,
  deviceLabel: null,
  channel: null,
  outputId: null,
  volume: 0.8,
  inputs: {},
};

const STORAGE_KEY = "chordtune.processor.gear";

const between = (value: unknown, min: number, max: number, other: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : other;
const text = (value: unknown) =>
  typeof value === "string" && value ? value : null;

export function readGear(value: unknown): Gear {
  if (typeof value !== "object" || value === null) return DEFAULT_GEAR;
  const raw = value as Record<string, unknown>;
  const inputs: Gear["inputs"] = {};
  if (typeof raw.inputs === "object" && raw.inputs !== null) {
    for (const [key, saved] of Object.entries(raw.inputs)) {
      inputs[key] = readInputGear(saved);
    }
  }
  return {
    deviceId: text(raw.deviceId),
    deviceLabel: text(raw.deviceLabel),
    channel:
      raw.channel === null || raw.channel === undefined
        ? null
        : Math.trunc(between(raw.channel, 0, 31, 0)),
    outputId: text(raw.outputId),
    volume: between(raw.volume, 0, 1, DEFAULT_GEAR.volume),
    inputs,
  };
}

function readInputGear(value: unknown): InputGear {
  const raw = (value ?? {}) as Record<string, unknown>;
  return {
    gainDb: between(
      raw.gainDb,
      MIN_GAIN_DB,
      MAX_GAIN_DB,
      DEFAULT_INPUT_GEAR.gainDb,
    ),
    gate: raw.gate === true,
    gateDb: between(
      raw.gateDb,
      MIN_GATE_DB,
      MAX_GATE_DB,
      DEFAULT_INPUT_GEAR.gateDb,
    ),
  };
}

export function loadGear(): Gear {
  try {
    return readGear(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_GEAR;
  }
}

export function storeGear(gear: Gear) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(gear));
  } catch {
    // Private mode: the choice lasts until the page is closed.
  }
}

/** Another socket is another guitar as far as levels go. */
export const inputKey = (label: string, channel: number) =>
  `${label || "?"}#${channel}`;

export const toDb = (peak: number) => 20 * Math.log10(Math.max(peak, 1e-6));

export type Calibration =
  | { ok: true; gear: InputGear }
  | { ok: false; reason: "nothing-heard" | "not-quiet" };

/**
 * Sets the input from two short takes: a second of silence and a few hard strums, both as peaks
 * of short stretches at the bare input.
 */
export function calibrate(
  silence: readonly number[],
  strums: readonly number[],
): Calibration {
  const noiseDb = toDb(Math.max(0, ...silence));
  const loud = strums.toSorted((a, b) => a - b);
  // One stray knock must not decide the level.
  const strumDb = toDb(loud[Math.floor(loud.length * 0.95)] ?? 0);
  if (strumDb < NOTHING_HEARD_DB) return { ok: false, reason: "nothing-heard" };
  if (strumDb - noiseDb < LEAST_RANGE_DB) {
    return { ok: false, reason: "not-quiet" };
  }
  const gainDb = Math.min(
    MAX_GAIN_DB,
    Math.max(MIN_GAIN_DB, Math.round(suggestInputGainDb(10 ** (strumDb / 20)))),
  );
  return {
    ok: true,
    gear: {
      gainDb,
      gate: true,
      gateDb: Math.round(
        Math.min(
          MAX_GATE_DB,
          Math.max(MIN_GATE_DB, noiseDb + gainDb + GATE_ABOVE_NOISE_DB),
        ),
      ),
    },
  };
}
