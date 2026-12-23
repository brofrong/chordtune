import { pitchClass } from "./chord";
import { NOTE_NAMES } from "./chord-name";

/** Drum names in the source of a part and the General MIDI drums they strike. */
export const DRUM_PITCHES: Readonly<Record<string, number>> = {
  bd: 36,
  rim: 37,
  sn: 38,
  clap: 39,
  hh: 42,
  oh: 46,
  t3: 43,
  t2: 47,
  cr: 49,
  t1: 50,
  rd: 51,
};

const DRUM_NAMES = new Map(
  Object.entries(DRUM_PITCHES).map(([name, midi]) => [midi, name]),
);

const PITCH_RE = /^([a-h])([#b]?)(-1|\d)$/i;

/** `c4` is middle C (60), `eb5`, `F#3`; the German `h` is B. `null` when it is not a note. */
export function parsePitch(text: string): number | null {
  const [, letter = "", accidental = "", octave] = PITCH_RE.exec(text) ?? [];
  if (octave === undefined) {
    return null;
  }
  // `cb4` is the B below C4 and `b#4` the C above B4, so the accidental may leave the octave.
  const shift = accidental === "#" ? 1 : accidental.toLowerCase() ? -1 : 0;
  const midi =
    (Number(octave) + 1) * 12 + pitchClass(letter.toUpperCase()) + shift;
  return midi >= 0 && midi <= 127 ? midi : null;
}

/** 61 → `c#4`. */
export function pitchName(midi: number): string {
  return `${NOTE_NAMES[midi % 12]?.toLowerCase()}${Math.floor(midi / 12) - 1}`;
}

/** 38 → `sn`; a drum without a name is its number. */
export function drumName(midi: number): string {
  return DRUM_NAMES.get(midi) ?? String(midi);
}
