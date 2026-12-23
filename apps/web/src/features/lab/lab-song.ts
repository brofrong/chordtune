import { type BandSong, voicingFor } from "@chordtune/audio";
import {
  chordKey,
  parse,
  parsePart,
  type PartBeat,
  partBeats,
  type PartNotation,
  partNotation,
  type Rhythm,
  type Shape,
  type SongPart,
  type SongRecording,
  timeline,
  type TimelineEvent,
  type Voicings,
} from "@chordtune/chord-sheet";

import { chordScore } from "@/features/player/ink";
import { type Sheet, songSheet } from "@/features/player/sheet";
import { DEFAULT_BPM, songSound } from "@/features/rhythm/playback";

import { type ChordSpan, chordSpans } from "./changes";
import {
  chordTouches,
  type Contact,
  type Finger,
  type Hand,
  handOf,
  partContacts,
} from "./fingers";
import { type Lap, lapsOf } from "./laps";
import { songWords, type Word } from "./words";

export type LabSource = {
  id: string;
  title: string;
  artist: string;
  content: string;
  rhythms: Rhythm[];
  parts: SongPart[];
  tempo: number | null;
  capo: number | null;
  tuning: string | null;
  voicings: Voicings | null;
  recording: SongRecording | null;
};

/** A stroke of the strumming hand. */
export type Stroke = {
  at: number;
  down: boolean;
  muted: boolean;
  accent: boolean;
};

/** A note on a string; `finger` is null for an open one. */
export type StringNote = {
  start: number;
  end: number;
  string: number;
  fret: number | "x";
  finger: Finger | null;
  /** The finger is there already: the same fret was played on this string in this bar. */
  again: boolean;
  /** When the string is played next. */
  next: number;
};

export type Voice = {
  part: SongPart;
  notation: PartNotation;
  beats: PartBeat[];
};

export type LabSection = { label: string | null; start: number; end: number };

/** Everything the prototypes draw, worked out once a song. Times are bars. */
export type LabSong = {
  id: string;
  band: BandSong;
  sheet: Sheet;
  bars: number;
  events: TimelineEvent[];
  sections: LabSection[];
  chords: ChordSpan[];
  laps: Lap[];
  words: Word[];
  strokes: Stroke[];
  voices: Voice[];
  shapeOf: (chord: string) => Shape | null;
  /** The chosen guitar part; null plays the chords. */
  part: SongPart | null;
  strings: number;
  notes: StringNote[];
  hand: Hand;
  /** The hand on the chords, whatever part is chosen. */
  chordHand: Hand;
  /** A second in bars at the song's own tempo. */
  second: number;
};

const WHOLE = 1e-6;

const bands = new WeakMap<LabSource, BandSong>();

/** One object a song: with another part on the screen the band plays on. */
function bandOf(source: LabSource, made: BandSong): BandSong {
  const known = bands.get(source) ?? made;
  bands.set(source, known);
  return known;
}

export function labSong(source: LabSource, wantsPart: boolean): LabSong {
  const { doc } = parse(source.content);
  const { rhythms, parts } = source;
  const sound = songSound(source);
  const bpm = source.tempo ?? DEFAULT_BPM;
  const events = timeline(doc, rhythms);
  const sheet = songSheet(doc, rhythms);
  const bars = Math.ceil(sheet.bars - WHOLE);

  const shapeOf = (chord: string): Shape | null => {
    const key = chordKey(chord);
    const own = key ? sound.voicings[key] : undefined;
    const found = own ?? voicingFor(chord, sound.tuning.strings);
    return found && [...found];
  };
  const voices = parts.map((part) => ({
    part,
    notation: partNotation(part),
    beats: partBeats(parsePart(part).block),
  }));
  const guitar = guitarOf(voices, bars);
  const part = wantsPart ? (guitar?.part ?? null) : null;
  const chords = chordSpans(events);
  const sections = sheet.blocks.flatMap(({ label, span }) =>
    span ? [{ label, start: span.start, end: span.end }] : [],
  );
  const singer = voices.find((voice) => voice.part.instrument === "vocals");
  const strum = chordScore(events, rhythms, bpm, sound);
  const strokes: Stroke[] = [];
  for (let bar = 0; bar < bars; bar++) {
    for (const { at, step } of strum?.bar(bar)?.strokes ?? []) {
      strokes.push({
        at: bar + at,
        down: step.stroke === "D" || step.stroke === "d",
        muted: step.stroke !== "D" && step.stroke !== "U",
        accent: step.accent ?? false,
      });
    }
  }

  const onChords = chordContacts(chords, shapeOf);
  const contacts =
    part && guitar ? partContacts(guitar.beats, part.strings.length) : onChords;
  const notes = linked(
    part && guitar
      ? partStringNotes(guitar.beats, contacts)
      : chordStringNotes(chords, shapeOf, (bar) =>
          (strum?.bar(bar)?.frets ?? []).map((mark) => ({
            ...mark,
            at: bar + mark.at,
          })),
        ),
  );
  return {
    id: source.id,
    band: bandOf(source, {
      doc,
      rhythms,
      parts,
      bpm,
      sound,
      recording: source.recording,
    }),
    sheet,
    bars,
    events,
    sections,
    chords,
    laps: lapsOf(chords, sections),
    words: songWords(sheet, singer ? onsets(singer.beats) : []),
    strokes,
    voices,
    shapeOf,
    part,
    strings: part ? part.strings.length : sound.tuning.strings.length,
    notes,
    hand: handOf(contacts),
    chordHand: handOf(onChords),
    second: bpm / 60 / 4,
  };
}

/** A guitar that sounds in fewer of the bars is a fill, not a part to play the song by. */
const PART_SHARE = 1 / 3;

/** The part to learn: the guitar that plays most, if it carries the song. */
function guitarOf(voices: readonly Voice[], bars: number): Voice | null {
  const busy = ({ beats }: Voice) =>
    new Set(
      beats
        .filter(({ beat }) => beat.notes.length > 0)
        .map(({ start }) => Math.floor(start + WHOLE)),
    ).size;
  const guitars = voices
    .filter(
      ({ part }) => part.instrument === "guitar" && part.strings.length > 0,
    )
    .sort((a, b) => busy(b) - busy(a));
  const [best] = guitars;
  return best && busy(best) >= bars * PART_SHARE ? best : null;
}

const onsets = (beats: readonly PartBeat[]) =>
  beats.flatMap(({ beat, start }) =>
    beat.notes.some(({ tie }) => !tie) ? [start] : [],
  );

const chordContacts = (
  spans: readonly ChordSpan[],
  shapeOf: LabSong["shapeOf"],
): Contact[] =>
  spans.flatMap(({ chord, start, end }) =>
    chordTouches(shapeOf(chord) ?? []).map((touch) => ({
      ...touch,
      start,
      end,
    })),
  );

type Unlinked = Omit<StringNote, "again" | "next">;

/** Tells every note about its neighbours on the string. */
function linked(notes: readonly Unlinked[]): StringNote[] {
  const last = new Map<number, StringNote>();
  return notes.map((note) => {
    const before = last.get(note.string);
    if (before) {
      before.next = note.start;
    }
    const again =
      before?.fret === note.fret &&
      Math.floor(before.start + WHOLE) === Math.floor(note.start + WHOLE);
    const made = { ...note, again, next: Infinity };
    last.set(note.string, made);
    return made;
  });
}

type Picked = { at: number; length: number; string: number };

/** Chords as they are struck at once, or note by note where the rhythm picks them. */
function chordStringNotes(
  spans: readonly ChordSpan[],
  shapeOf: LabSong["shapeOf"],
  picked: (bar: number) => Picked[],
): Unlinked[] {
  const notes: Unlinked[] = [];
  for (const { chord, start, end } of spans) {
    const shape = shapeOf(chord) ?? [];
    const touches = chordTouches(shape);
    const noteOn = (string: number, from: number, to: number) => {
      const fret = shape[shape.length - string];
      if (fret === null || fret === undefined) {
        return;
      }
      const touch = touches.find(
        (one) =>
          one.fret === fret && string <= one.string && string >= one.until,
      );
      const finger = touch?.finger ?? null;
      notes.push({ start: from, end: to, string, fret, finger });
    };
    let whole = start;
    const strike = (until: number) => {
      if (until > whole + WHOLE) {
        shape.forEach((_, i) => {
          noteOn(shape.length - i, whole, until);
        });
      }
    };
    for (let bar = Math.floor(start + WHOLE); bar < end - WHOLE; bar++) {
      const marks = picked(bar);
      if (marks.length === 0) {
        continue;
      }
      strike(Math.max(start, bar));
      whole = Math.min(end, bar + 1);
      for (const { at, length, string } of marks) {
        if (at > start - WHOLE && at < end - WHOLE) {
          noteOn(string, at, at + length);
        }
      }
    }
    strike(end);
  }
  return notes;
}

function partStringNotes(
  beats: readonly PartBeat[],
  contacts: readonly Contact[],
): Unlinked[] {
  const notes: Unlinked[] = [];
  const ringing = new Map<number, Unlinked>();
  let from = 0;
  for (const { beat, start, length } of beats) {
    const end = start + length;
    while ((contacts[from]?.start ?? Infinity) < start - 2) {
      from++;
    }
    for (const { string, fret, tie, unreachable } of beat.notes) {
      const held = ringing.get(string);
      if (tie && held) {
        held.end = end;
        continue;
      }
      if (unreachable) {
        continue;
      }
      let finger: Finger | null = null;
      if (typeof fret === "number" && fret > 0) {
        for (let i = from; i < contacts.length; i++) {
          const touch = contacts[i];
          if (!touch || touch.start > start + WHOLE) {
            break;
          }
          if (
            touch.fret === fret &&
            string <= touch.string &&
            string >= touch.until &&
            touch.end > start + WHOLE
          ) {
            finger = touch.finger;
          }
        }
      }
      const note = { start, end, string, fret, finger };
      ringing.set(string, note);
      notes.push(note);
    }
  }
  return notes;
}
