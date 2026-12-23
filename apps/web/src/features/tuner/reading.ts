import {
  centsBetween,
  midiToHz,
  midiToNoteName,
  type TunerFrame,
  type Tuning,
} from "@chordtune/audio";

export const IN_TUNE_CENTS = 3;
export const NEAR_CENTS = 12;
export const GAUGE_RANGE_CENTS = 50;
/** A reading leaves its zone, or its string, only when it is this much past the border. */
const ZONE_GRIP_CENTS = 1.2;
const STRING_GRIP_CENTS = 45;
/** Further than this and cents say little: the screen names the note that sounds instead. */
const OTHER_NOTE_CENTS = 100;

export type TuneZone = "in" | "near" | "off";

export type Reading = {
  frequency: number;
  /** Index in the tuning; null in chromatic mode. */
  stringIndex: number | null;
  /** The note to reach. */
  midi: number;
  cents: number;
  /** The note that sounds, when it is not the one to reach. */
  heardMidi: number | null;
};

/** The string a pitch belongs to; between two of them the last one keeps it. */
export function pickString(
  frequency: number,
  strings: readonly number[],
  a4: number,
  last: number | null,
): number {
  let best = 0;
  let distance = Number.POSITIVE_INFINITY;
  for (const [index, midi] of strings.entries()) {
    const cents =
      Math.abs(centsBetween(frequency, midiToHz(midi, a4))) -
      (index === last ? STRING_GRIP_CENTS : 0);
    if (cents < distance) {
      best = index;
      distance = cents;
    }
  }
  return best;
}

export function computeReading(
  { frequency, note }: TunerFrame,
  tuning: Tuning,
  lockedIndex: number | null,
  a4: number,
  lastIndex: number | null = null,
): Reading | null {
  if (frequency == null || note == null) {
    return null;
  }
  if (tuning.strings.length === 0) {
    return {
      frequency,
      stringIndex: null,
      midi: note.midi,
      cents: note.cents,
      heardMidi: null,
    };
  }
  const stringIndex =
    lockedIndex ?? pickString(frequency, tuning.strings, a4, lastIndex);
  const midi = tuning.strings[stringIndex];
  if (midi == null) {
    return null;
  }
  const cents = centsBetween(frequency, midiToHz(midi, a4));
  return {
    frequency,
    stringIndex,
    midi,
    cents,
    heardMidi: Math.abs(cents) > OTHER_NOTE_CENTS ? note.midi : null,
  };
}

/** `last`: the zone shown now; it holds on a little so the edge does not flicker. */
export function tuneZone(
  cents: number,
  last: TuneZone | null = null,
): TuneZone {
  const amount = Math.abs(cents);
  if (amount <= IN_TUNE_CENTS + (last === "in" ? ZONE_GRIP_CENTS : 0)) {
    return "in";
  }
  return amount <= NEAR_CENTS + (last === "near" ? ZONE_GRIP_CENTS : 0)
    ? "near"
    : "off";
}

/** Cents and where they are on the scale: the in-tune zone fits the ring, then it opens up. */
const SCALE = [
  [0, 0],
  [IN_TUNE_CENTS, 0.045],
  [10, 0.34],
  [25, 0.68],
  [GAUGE_RANGE_CENTS, 1],
] as const;

/** Where the marker stands, -1..1. */
export function gaugePosition(cents: number): number {
  const amount = Math.min(GAUGE_RANGE_CENTS, Math.abs(cents));
  for (let i = 1; i < SCALE.length; i++) {
    const [from, start] = SCALE[i - 1] as readonly [number, number];
    const [to, end] = SCALE[i] as readonly [number, number];
    if (amount <= to) {
      const share = (amount - from) / (to - from);
      return Math.sign(cents) * (start + share * (end - start));
    }
  }
  return Math.sign(cents);
}

/** The string to go on with after `current`: the next one not tuned yet, null when all are. */
export function nextString(
  tuned: ReadonlySet<number>,
  current: number | null,
  count: number,
): number | null {
  for (let step = 1; step <= count; step++) {
    const index = ((current ?? -1) + step) % count;
    if (!tuned.has(index)) {
      return index;
    }
  }
  return null;
}

/** Strings are counted from the far side of the neck: the last one is the first string. */
export function stringNumber(index: number, count: number): number {
  return count - index;
}

export function noteLabel(midi: number): string {
  const { name, octave } = midiToNoteName(midi);
  return `${name}${octave}`;
}
