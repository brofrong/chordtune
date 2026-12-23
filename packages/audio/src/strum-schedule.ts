import {
  barBeats,
  type ChordEvent,
  type Rhythm,
  type Step,
  type StringRef,
  tabQuarters,
  type TimelineEvent,
} from "@chordtune/chord-sheet";

import { type GuitarFrets, OPEN_STRING_MIDI } from "./guitar-synth";
import type { BendPoint } from "./pitch-curve";
import { mulberry32 } from "./random";
import { scheduleTab } from "./tab-schedule";
import { voicingFor } from "./voicing";

export type ScheduledNote = {
  /** Seconds from the start of the first event. */
  time: number;
  midi: number;
  /** 1 = high E … 6 = low E. */
  string: number;
  /** How hard the string is hit; harder is also brighter. */
  gain: number;
  /** Damped by the hand: short, and a mere knock when `dead`. */
  muted: boolean;
  dead?: true;
  /** First contact of the palm across the strings. With dead, a single percussive slap. */
  dampAll?: true;
  /** New chord on the first hit. MIDI pitches, bass first. Only common strings can ring on. */
  shape?: readonly (number | null)[];
  /** Reached by a hammer-on, pull-off or slide: sounds without a pick. */
  legato?: true;
  /** The way of the pitch, in seconds from the attack. */
  bend?: BendPoint[];
  vibrato?: true;
};

/** The same notes played `speed` times as fast. */
export function notesAtSpeed(
  notes: readonly ScheduledNote[],
  speed: number,
): ScheduledNote[] {
  return notes.map((note) => ({
    ...note,
    time: note.time / speed,
    ...(note.bend && {
      bend: note.bend.map((point) => ({ ...point, time: point.time / speed })),
    }),
  }));
}

export type ScheduleOptions = {
  bpm: number;
  /** Frets the capo raises every note by. */
  capo?: number;
  /** Open strings as MIDI notes, thickest first; standard tuning when missing. */
  strings?: readonly number[];
  voicing?: (chord: string) => GuitarFrets | null;
};

const DOWN_SEC = 0.007;
const UP_SEC = 0.005;
const UP_STRINGS = 4;
const UP_GAIN = 0.8;
const PICK_GAIN = 0.9;
const ACCENT_GAIN = 1.3;
const EPSILON = 1e-9;

const BEAT_STRUM: Rhythm = {
  key: "",
  name: "",
  kind: "strum",
  time: "4/4",
  steps: [{ stroke: "D" }, { stroke: "D" }, { stroke: "D" }, { stroke: "D" }],
};

function rhythmOf(event: ChordEvent, rhythms: readonly Rhythm[]): Rhythm {
  return rhythms.find((rhythm) => rhythm.key === event.rhythm) ?? BEAT_STRUM;
}

function barSeconds(rhythm: Rhythm, bpm: number): number {
  return (barBeats(rhythm.time) * 60) / bpm;
}

function eventLength(
  event: TimelineEvent,
  rhythms: readonly Rhythm[],
  bpm: number,
): number {
  const tempo = event.tempo ?? bpm;
  return event.kind === "tab"
    ? (tabQuarters(event.block) * 60) / tempo
    : event.length * barSeconds(rhythmOf(event, rhythms), tempo);
}

/** Start and end of each event in seconds; events play back to back from 0. */
export function eventSeconds(
  events: readonly TimelineEvent[],
  rhythms: readonly Rhythm[],
  bpm: number,
): { start: number; end: number }[] {
  let cursor = 0;
  return events.map((event) => {
    const start = cursor;
    cursor += eventLength(event, rhythms, bpm);
    return { start, end: cursor };
  });
}

/** Turns chord events and rhythm patterns into individual string hits. */
export function scheduleNotes(
  events: readonly TimelineEvent[],
  rhythms: readonly Rhythm[],
  options: ScheduleOptions,
): ScheduledNote[] {
  const strings = options.strings ?? OPEN_STRING_MIDI;
  const capo = options.capo ?? 0;
  const seconds = eventSeconds(events, rhythms, options.bpm);
  const notes: ScheduledNote[] = [];

  events.forEach((event, index) => {
    const offset = seconds[index]?.start ?? 0;
    if (event.kind === "tab") {
      for (const note of scheduleTab(event.block, {
        bpm: event.tempo ?? options.bpm,
        capo,
        strings,
      })) {
        notes.push({ ...note, time: note.time + offset });
      }
      return;
    }
    const chord = scheduleChord(event, rhythms, options, offset);
    for (const step of chord.steps) {
      notes.push(...step.notes);
    }
  });

  return notes.sort((a, b) => a.time - b.time);
}

/** Preserve the written step boundaries (including rests) before spreading a strum. */
export function scheduleChord(
  event: ChordEvent,
  rhythms: readonly Rhythm[],
  options: ScheduleOptions,
  offset: number,
) {
  const strings = options.strings ?? OPEN_STRING_MIDI;
  const frets = options.voicing
    ? options.voicing(event.chord)
    : voicingFor(event.chord, strings);
  const rhythm = rhythmOf(event, rhythms);
  const barSec = barSeconds(rhythm, event.tempo ?? options.bpm);
  const end = event.start + event.length;
  const steps: {
    bar: number;
    index: number;
    time: number;
    notes: ScheduledNote[];
  }[] = [];
  for (let bar = event.bar; bar < end - EPSILON; bar++) {
    rhythm.steps.forEach((step, index) => {
      const at = bar + index / rhythm.steps.length;
      if (at >= event.start - EPSILON && at < end - EPSILON) {
        const time = offset + Math.max(0, at - event.start) * barSec;
        const notes =
          step && frets
            ? playStep(
                step,
                rhythm.kind,
                bar * rhythm.steps.length + index,
                frets,
                time,
                options.capo ?? 0,
                strings,
              )
            : [];
        steps.push({ bar, index, time, notes });
      }
    });
  }
  const first = steps.find((step) => step.notes.length)?.notes[0];
  if (frets && first && !first.dampAll) {
    first.shape = frets.map((fret, index) =>
      fret === null ? null : strings[index] + fret + (options.capo ?? 0),
    );
  }
  return { rhythm, frets, steps, barSec };
}

const SHAPE_SPREAD_SEC = 0.03;

/** One slow down strum of a shape, for trying a chord out. */
export function strumShape(
  frets: GuitarFrets,
  strings: readonly number[] = OPEN_STRING_MIDI,
  capo = 0,
): ScheduledNote[] {
  const notes: ScheduledNote[] = [];
  frets.forEach((fret, index) => {
    if (fret !== null) {
      notes.push(
        note(
          index,
          fret,
          notes.length * SHAPE_SPREAD_SEC,
          PICK_GAIN,
          false,
          capo,
          strings,
        ),
      );
    }
  });
  return notes;
}

function note(
  index: number,
  fret: number,
  time: number,
  gain: number,
  muted: boolean,
  capo: number,
  strings: readonly number[],
) {
  return {
    time,
    midi: (strings[index] ?? strings[0]) + fret + capo,
    string: strings.length - index,
    gain,
    muted,
  };
}

function playStep(
  step: NonNullable<Step>,
  kind: Rhythm["kind"],
  stepNumber: number,
  frets: GuitarFrets,
  time: number,
  capo: number,
  strings: readonly number[],
): ScheduledNote[] {
  const accent = step.accent ? ACCENT_GAIN : 1;
  // Indices into `frets`, low E first.
  const sounding = frets.flatMap((fret, index) =>
    fret === null ? [] : [index],
  );

  if (kind === "pick") {
    return (step.strings ?? []).flatMap((ref) => {
      const index = pickedString(ref, frets, sounding, strings);
      return index === null
        ? []
        : [
            note(
              index,
              frets[index] ?? 0,
              time,
              PICK_GAIN * accent,
              false,
              capo,
              strings,
            ),
          ];
    });
  }

  const stroke = step.stroke;
  if (!stroke) {
    return [];
  }
  if (stroke === "x") {
    // One hand impact on the beat, independent of the chord or the number of strings.
    return [
      {
        ...note(0, 0, time, accent, true, capo, strings),
        dead: true,
        dampAll: true,
      },
    ];
  }

  const up = stroke === "U" || stroke === "u";
  const muted = stroke === "d" || stroke === "u";
  const indices = up ? sounding.slice(-UP_STRINGS).reverse() : sounding;
  // Keep the first string on the grid. The hand speeds up through the stroke.
  const rng = mulberry32(stepNumber);
  const spread = ((up ? UP_SEC : DOWN_SEC) * (0.8 + rng() * 0.4)) / accent;
  const force = (up ? UP_GAIN : 1) * accent;
  let at = time;
  return indices.map((index, order) => {
    const progress = order / indices.length;
    const gain = force * (1 - 0.15 * progress);
    const hit = note(index, frets[index] ?? 0, at, gain, muted, capo, strings);
    at += spread * (1.1 - 0.35 * progress) * (0.85 + rng() * 0.3);
    return muted && !order ? { ...hit, dampAll: true } : hit;
  });
}

/** `B` is the lowest sounding string, `B'` the next one up with a different note. */
function pickedString(
  ref: StringRef,
  frets: GuitarFrets,
  sounding: number[],
  strings: readonly number[],
): number | null {
  const bass = sounding[0];
  if (bass === undefined) {
    return null;
  }
  if (ref === "B") {
    return bass;
  }
  if (ref === "B'") {
    const bassPc = (strings[bass] + (frets[bass] ?? 0)) % 12;
    return (
      sounding.find(
        (index) =>
          index > bass &&
          (strings[index] + (frets[index] ?? 0)) % 12 !== bassPc,
      ) ?? bass
    );
  }
  const index = strings.length - ref;
  return frets[index] === null || frets[index] === undefined ? null : index;
}
