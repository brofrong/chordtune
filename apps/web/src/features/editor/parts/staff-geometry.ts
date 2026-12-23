import { type PartNotation, partNotation } from "@chordtune/chord-sheet";

import { readBar } from "./notes";
import { type EditPart, ticksOf } from "./part";

/** Everything over the first string: bar number, section, chords and marks of effects. */
export const HEAD = 46;
export const CHORD_Y = 25;
export const NUMBER_Y = 10;
/** Where a note is drawn, from the start of its beat. */
export const NOTE_X = 10;
const FRET_FOOT = 32;
const PLAIN_FOOT = 16;

/** Drums from top to bottom the way a kit is read, by their General MIDI notes. */
export const DRUM_LANES = [49, 51, 46, 42, 50, 47, 43, 38, 37, 36] as const;

export type Lanes = {
  notation: PartNotation;
  /** Voices from top to bottom: strings, drums or pitches. */
  voices: number[];
  gap: number;
  height: number;
};

export const laneY = ({ gap, notation }: Lanes, index: number) =>
  HEAD + (notation === "frets" ? index * gap : index * gap + gap / 2);

export function laneAt({ gap, notation, voices }: Lanes, y: number): number {
  const index =
    notation === "frets"
      ? Math.round((y - HEAD) / gap)
      : Math.floor((y - HEAD) / gap);
  return Math.min(voices.length - 1, Math.max(0, index));
}

function pitchesOf(part: EditPart, first: number, last: number): number[] {
  const pitches: number[] = [];
  for (let bar = first; bar <= last; bar++) {
    for (const beat of part.bars[bar]?.beats ?? []) {
      for (const note of beat.notes) {
        if (note.pitch !== undefined) {
          pitches.push(note.pitch);
        }
      }
    }
  }
  return pitches;
}

const BASIC_KIT = [49, 42, 38, 36];

/** The drums a part hits, on top of those every beat is made of. */
export function usedDrums(part: EditPart): number[] {
  return [
    ...new Set([...BASIC_KIT, ...pitchesOf(part, 0, part.bars.length - 1)]),
  ];
}

/** Drums in the order of a kit, the unusual ones under it. */
export function drumLanes(drums: readonly number[]): number[] {
  const kit: readonly number[] = DRUM_LANES;
  const unique = [...new Set(drums)];
  return [
    ...kit.filter((midi) => unique.includes(midi)),
    ...unique.filter((midi) => !kit.includes(midi)).sort((a, b) => b - a),
  ];
}

const ROLL_MARGIN = 3;
const MIN_ROLL = 13;
/** Bars of silence do not need the room of a melody. */
const EMPTY_ROLL = 7;

/** Pitches a row of a piano roll shows: those in it with some air around. */
function rollLanes(
  part: EditPart,
  first: number,
  last: number,
  cursor: number | null,
): number[] {
  const own = pitchesOf(part, first, last);
  const all = own.length > 0 ? own : pitchesOf(part, 0, part.bars.length - 1);
  let low = 60;
  let high = 60;
  if (own.length > 0) {
    low = Math.min(...own) - ROLL_MARGIN;
    high = Math.max(...own) + ROLL_MARGIN;
  } else if (all.length > 0) {
    // Around what the part usually sings.
    low = Math.round(all.reduce((sum, pitch) => sum + pitch, 0) / all.length);
    high = low;
  }
  const missing = (own.length > 0 ? MIN_ROLL : EMPTY_ROLL) - (high - low + 1);
  if (missing > 0) {
    low -= Math.floor(missing / 2);
    high += Math.ceil(missing / 2);
  }
  low = Math.max(0, Math.min(low, cursor ?? low));
  high = Math.min(127, Math.max(high, cursor ?? high));
  return Array.from({ length: high - low + 1 }, (_, i) => high - i);
}

export function lanesOf(
  part: EditPart,
  first: number,
  last: number,
  {
    compact,
    drums,
    cursor = null,
  }: {
    compact: boolean;
    drums: number[];
    /** The pitch the cursor is at, always within reach in its row. */
    cursor?: { bar: number; voice: number } | null;
  },
): Lanes {
  const notation = partNotation(part);
  const make = (voices: number[], gap: number): Lanes => ({
    notation,
    voices,
    gap,
    height:
      HEAD +
      (notation === "frets"
        ? (voices.length - 1) * gap + FRET_FOOT
        : voices.length * gap + PLAIN_FOOT),
  });
  if (notation === "frets") {
    return make(
      part.strings.map((_, i) => i + 1),
      compact ? 20 : 16,
    );
  }
  return notation === "drums"
    ? make(drums, compact ? 24 : 20)
    : make(
        rollLanes(
          part,
          first,
          last,
          cursor && cursor.bar >= first && cursor.bar <= last
            ? cursor.voice
            : null,
        ),
        compact ? 14 : 11,
      );
}

/** Notes of a bar for drawing on a grid of lanes. */
export function barNotes(part: EditPart, bar: number) {
  const current = part.bars[bar];
  return current ? readBar(current, ticksOf(part, current)).notes : [];
}
