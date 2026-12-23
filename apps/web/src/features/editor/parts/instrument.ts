import {
  BASS_STRINGS,
  GUITAR_TUNINGS,
  MAX_PARTS,
  PART_DEFAULTS,
  type PartInstrument,
  partNotation,
} from "@chordtune/chord-sheet";

import { fretFor, retune, soundOfNote } from "./edit";
import { barTicks, emptyBar, readBar, writeBar } from "./notes";
import { type EditPart, withBars } from "./part";

export const PART_TUNINGS: Record<
  "guitar" | "bass",
  Record<string, number[]>
> = {
  guitar: Object.fromEntries(
    Object.entries(GUITAR_TUNINGS).map(([id, strings]) => [id, [...strings]]),
  ),
  bass: {
    standard: [...BASS_STRINGS],
    "drop-d": [26, 33, 38, 43],
    "half-step-down": [27, 32, 37, 42],
    "d-standard": [26, 31, 36, 41],
    "five-strings": [23, ...BASS_STRINGS],
  },
};

/** What a player calls the strings of a part; `null` for a tuning of its own. */
export function tuningOf(part: EditPart): string | null {
  const known =
    part.instrument === "guitar" || part.instrument === "bass"
      ? PART_TUNINGS[part.instrument]
      : {};
  return (
    Object.entries(known).find(
      ([, strings]) => strings.join() === part.strings.join(),
    )?.[0] ?? null
  );
}

const stringsOf = (instrument: PartInstrument): number[] =>
  instrument === "guitar"
    ? [...GUITAR_TUNINGS.standard]
    : instrument === "bass"
      ? [...BASS_STRINGS]
      : [];

export function newPart(
  parts: readonly EditPart[],
  instrument: PartInstrument,
  count: number,
  time: [number, number],
): EditPart | null {
  if (parts.length >= MAX_PARTS) {
    return null;
  }
  const taken = new Set(parts.map(({ id }) => id));
  let number = 1;
  while (taken.has(`${instrument}-${number}`)) {
    number++;
  }
  const { name, program } = PART_DEFAULTS[instrument];
  return {
    id: `${instrument}-${number}`,
    name: number > 1 ? `${name} ${number}` : name,
    instrument,
    program,
    strings: stringsOf(instrument),
    capo: 0,
    volume: 0.8,
    pan: 0,
    preset: null,
    tempo: null,
    time,
    bars: Array.from({ length: count }, () => emptyBar(time)),
    source: null,
  };
}

/** The same notes on another instrument: frets become pitches and pitches find their frets. */
export function changeInstrument(
  part: EditPart,
  instrument: PartInstrument,
): EditPart {
  if (instrument === part.instrument) {
    return part;
  }
  const strings = stringsOf(instrument);
  const { program } = PART_DEFAULTS[instrument];
  const next = { ...part, instrument, program, preset: null };
  const from = partNotation(part);
  const to = partNotation({ instrument, strings });
  if (from === to) {
    return to === "frets" ? retune(next, strings) : next;
  }
  const target = { ...next, strings, capo: 0 };
  return withBars(
    target,
    part.bars.map((bar) => {
      const read = readBar(bar, barTicks(bar.time ?? part.time));
      return writeBar(
        {
          ...read,
          notes: read.notes.flatMap((note) => {
            const midi = soundOfNote(note, part);
            if (midi === null) {
              return [];
            }
            const { pitch: _pitch, ...rest } = note;
            if (to === "pitches") {
              return [{ ...rest, string: 0, fret: 0, pitch: midi }];
            }
            const place = fretFor(target, midi);
            return place ? [{ ...rest, ...place }] : [];
          }),
        },
        bar,
      );
    }),
  );
}
