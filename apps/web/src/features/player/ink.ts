import { scheduleChord } from "@chordtune/audio";
import {
  parsePart,
  type PartNotation,
  partNotation,
  type Rhythm,
  type SongPart,
  type Step,
  type TabBar,
  type TabBlock,
  type TabNote,
  type TimelineEvent,
} from "@chordtune/chord-sheet";

import { scheduleOptions, type SongSound } from "@/features/rhythm/playback";

/** A number on a string. `at` and `length` are shares of the bar. */
export type FretMark = {
  at: number;
  length: number;
  /** 1 is the thinnest string. */
  string: number;
  fret: number | "x";
  /** Rings on from before: nothing to play. */
  tie: boolean;
  lost: boolean;
  /** How the hand gets to the next note on the string, and where that is. */
  to: { sign: string; at: number } | null;
  /** `½`, `↑`, `~` after the number. */
  after: string;
};

export type DrumLane = "cymbal" | "tom" | "snare" | "kick";
export type DrumMark = { at: number; lane: DrumLane; sign: string };
export type PitchMark = {
  at: number;
  length: number;
  pitch: number;
  /** Goes on from the bar before. */
  tie: boolean;
};
export type StrokeMark = { at: number; step: NonNullable<Step> };

/** Everything written in one bar, ready to draw at any width. */
export type Ink = {
  frets: FretMark[];
  drums: DrumMark[];
  pitches: PitchMark[];
  strokes: StrokeMark[];
  /** Palm mute, the author's words over a note. */
  notes: { at: number; text: string }[];
  /** Syllables written under the notes. */
  sung: { at: number; text: string }[];
  /** The narrowest a bar may get with nothing running together, in columns of one number. */
  columns: number;
};

export type InkKind = PartNotation | "strum";

export type Score = {
  kind: InkKind;
  /** Lines of the staff. */
  strings: number;
  /** Lowest and highest pitch of a part without strings. */
  range: [number, number];
  /** Something is written over the notes, so the staff keeps room for it. */
  marked: boolean;
  /** Bar N of the song. */
  bar: (index: number) => Ink | null;
};

const MAX_COLUMNS = 24;
const TRIPLET_COLUMNS = 12;

const empty = (): Ink => ({
  frets: [],
  drums: [],
  pitches: [],
  strokes: [],
  notes: [],
  sung: [],
  columns: 4,
});

const DRUM_LANES: Record<number, DrumLane> = {
  35: "kick",
  36: "kick",
  37: "snare",
  38: "snare",
  39: "snare",
  40: "snare",
  41: "tom",
  43: "tom",
  45: "tom",
  47: "tom",
  48: "tom",
  50: "tom",
};

/** Closed hats and cymbals are crosses, an open hat is a ring, drums are dots. */
function drumMark(at: number, pitch: number): DrumMark {
  const lane = DRUM_LANES[pitch] ?? "cymbal";
  return {
    at,
    lane,
    sign:
      lane === "cymbal" ? (pitch === 46 ? "o" : pitch === 49 ? "✱" : "×") : "●",
  };
}

function after(note: TabNote): string {
  const { bend, vibrato } = note.effects;
  const top = bend ? Math.max(...bend) : 0;
  const bent = top === 0 ? "" : top >= 4 ? "↑" : top === 2 ? "½" : "¼";
  return bent + (vibrato ? "~" : "");
}

/** One written bar of a tab. */
export function barInk(bar: TabBar, notation: PartNotation): Ink {
  const ink = empty();
  const total = bar.beats.reduce((sum, beat) => sum + beat.quarters, 0);
  if (total <= 0) {
    return ink;
  }
  let at = 0;
  let shortest = total;
  let muted = false;
  const starts = bar.beats.map((beat) => {
    const start = at;
    at += beat.quarters;
    return start / total;
  });
  bar.beats.forEach((beat, index) => {
    const start = starts[index] ?? 0;
    const length = beat.quarters / total;
    if (beat.notes.length > 0) {
      shortest = Math.min(shortest, beat.quarters);
    }
    if (beat.palmMute && !muted) {
      ink.notes.push({ at: start, text: "P.M." });
    }
    muted = beat.palmMute;
    if (beat.text) {
      ink.notes.push({ at: start, text: beat.text });
    }
    if (beat.syllable) {
      ink.sung.push({ at: start, text: beat.syllable });
    }
    for (const note of beat.notes) {
      if (notation === "drums") {
        ink.drums.push(drumMark(start, note.pitch ?? 0));
      } else if (notation === "pitches") {
        ink.pitches.push({
          at: start,
          length,
          pitch: note.pitch ?? 0,
          tie: note.tie,
        });
      } else {
        const next = bar.beats
          .slice(index + 1)
          .findIndex((other) =>
            other.notes.some(({ string }) => string === note.string),
          );
        const target =
          next < 0
            ? undefined
            : bar.beats[index + 1 + next]?.notes.find(
                ({ string }) => string === note.string,
              );
        const up =
          typeof target?.fret !== "number" ||
          typeof note.fret !== "number" ||
          target.fret > note.fret;
        const sign = note.effects.hammer
          ? up
            ? "h"
            : "p"
          : note.effects.slide
            ? up
              ? "/"
              : "\\"
            : null;
        ink.frets.push({
          at: start,
          length,
          string: note.string,
          fret: note.fret,
          tie: note.tie,
          lost: Boolean(note.unreachable),
          to:
            sign && next >= 0
              ? { sign, at: starts[index + 1 + next] ?? 1 }
              : null,
          after: after(note),
        });
      }
    }
  });
  ink.columns = Math.min(MAX_COLUMNS, Math.max(4, Math.ceil(total / shortest)));
  return ink;
}

/** A part by the bars of the song. */
export function partScore(part: SongPart, block?: TabBlock): Score {
  const tab = block ?? parsePart(part).block;
  const kind = partNotation(part);
  const cache = new Map<number, Ink>();
  let low = 127;
  let high = 0;
  for (const bar of tab.bars) {
    for (const beat of bar.beats) {
      for (const { pitch } of beat.notes) {
        if (pitch !== undefined) {
          low = Math.min(low, pitch);
          high = Math.max(high, pitch);
        }
      }
    }
  }
  return {
    kind,
    strings: part.strings.length || 4,
    range: low <= high ? [low, high] : [60, 60],
    marked: tab.bars.some((bar) =>
      bar.beats.some((beat) => beat.palmMute || beat.text),
    ),
    bar(index) {
      const written = tab.playOrder[index];
      const bar = written === undefined ? undefined : tab.bars[written];
      if (written === undefined || !bar) {
        return null;
      }
      const known = cache.get(written);
      if (known) {
        return known;
      }
      const ink = barInk(bar, kind);
      cache.set(written, ink);
      return ink;
    },
  };
}

const sameStep = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/**
 * What the hand does to the chords of the song: strokes of a strum, or the frets a picking
 * pattern touches. `null` when the song names no rhythm: there is nothing to show then.
 */
export function chordScore(
  events: readonly TimelineEvent[],
  rhythms: readonly Rhythm[],
  bpm: number,
  sound: SongSound,
): Score | null {
  if (rhythms.length === 0) {
    return null;
  }
  const options = scheduleOptions(bpm, sound);
  const strings = sound.tuning.strings.length;
  const bars = new Map<number, Ink>();
  let picked = false;
  let strummed = false;
  for (const event of events) {
    if (event.kind !== "chord") {
      continue;
    }
    const { rhythm, frets, steps } = scheduleChord(event, rhythms, options, 0);
    const count = rhythm.steps.length;
    for (const { bar, index, notes } of steps) {
      const ink = bars.get(bar) ?? empty();
      bars.set(bar, ink);
      ink.columns = Math.max(ink.columns, Math.min(TRIPLET_COLUMNS, count));
      const step = rhythm.steps[index];
      const at = index / count;
      if (rhythm.kind === "strum") {
        strummed = true;
        if (step?.stroke) {
          ink.strokes.push({ at, step });
        }
        continue;
      }
      picked = true;
      for (const { string } of notes) {
        const fret = frets?.[strings - string];
        if (
          typeof fret === "number" &&
          !ink.frets.some((m) => sameStep(m.at, at) && m.string === string)
        ) {
          ink.frets.push({
            at,
            length: 1 / count,
            string,
            fret,
            tie: false,
            lost: false,
            to: null,
            after: "",
          });
        }
      }
    }
  }
  return {
    // A song that mixes both keeps the staff; strokes are drawn on it too.
    kind: picked || !strummed ? "frets" : "strum",
    strings,
    range: [60, 60],
    marked: false,
    bar: (index) => bars.get(index) ?? null,
  };
}
