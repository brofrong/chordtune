import { PART_INSTRUMENTS, type PartInstrument } from "./part";
import type { TimeSignature } from "./rhythm";

type Span = {
  /** Seconds in the recording. */
  start: number;
  end: number;
};
type BeatSpan = Span & {
  /** Index into `beats`, fractional between two of them. */
  startBeat: number;
  endBeat: number;
};

export type DraftChord = BeatSpan & { chord: string; confidence: number };

export type DraftSection = BeatSpan & {
  label: string;
  /** The label without a language: `verse`, `chorus`, … */
  kind?: string | null;
};

export type DraftWord = Span & { text: string };
export type DraftLyricLine = Span & { text: string; words: DraftWord[] };

export type DraftNote = BeatSpan & {
  /** MIDI note, or General MIDI drum. */
  pitch: number;
  /** 0–1. */
  velocity: number;
};

export type DraftTrack = {
  id: string;
  name: string;
  instrument: PartInstrument;
  program: number;
  notes: DraftNote[];
};

/**
 * What `apps/transcriber` hears in a recording. `beats` has an entry per denominator unit of the
 * meter: per quarter note in 4/4 and 3/4, per eighth note in 6/8.
 */
export type ScoreDraft = {
  version: 1;
  title: string | null;
  artist: string | null;
  /** Seconds. */
  duration: number;
  /** `beats` a minute. */
  tempo: number;
  timeSignature: TimeSignature;
  /** `C`, `F#m`. */
  key: string | null;
  beats: number[];
  /** Indices into `beats` where a bar starts. */
  downbeats: number[];
  chords: DraftChord[];
  sections: DraftSection[];
  lyrics: DraftLyricLine[];
  language: string | null;
  tracks: DraftTrack[];
  /** Stem name → its file. */
  stems: Record<string, string>;
  warnings: string[];
};

const TIMES: readonly unknown[] = ["4/4", "3/4", "6/8"];

type Unknown = Record<string, unknown>;
const isObject = (value: unknown): value is Unknown =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isTextOrNull = (value: unknown) =>
  value === null || value === undefined || isText(value);

function isListOf(value: unknown, check: (item: Unknown) => boolean): boolean {
  return (
    Array.isArray(value) && value.every((item) => isObject(item) && check(item))
  );
}

const isSpan = (item: Unknown) =>
  isNumber(item.start) && isNumber(item.end) && item.end >= item.start;
const isBeatSpan = (item: Unknown) =>
  isSpan(item) && isNumber(item.startBeat) && isNumber(item.endBeat);
const isDraftNote = (item: Unknown) =>
  isBeatSpan(item) &&
  Number.isInteger(item.pitch) &&
  (item.pitch as number) >= 0 &&
  (item.pitch as number) <= 127 &&
  isNumber(item.velocity);

/** Runtime check for the answer of the transcriber; fields it adds later do not matter. */
export function isScoreDraft(value: unknown): value is ScoreDraft {
  if (!isObject(value) || value.version !== 1) {
    return false;
  }
  const { beats, downbeats } = value;
  return (
    isTextOrNull(value.title) &&
    isTextOrNull(value.artist) &&
    isTextOrNull(value.key) &&
    isTextOrNull(value.language) &&
    isNumber(value.duration) &&
    isNumber(value.tempo) &&
    TIMES.includes(value.timeSignature) &&
    Array.isArray(beats) &&
    beats.every(
      (sec, i) => isNumber(sec) && (i === 0 || sec >= (beats[i - 1] as number)),
    ) &&
    Array.isArray(downbeats) &&
    downbeats.every(
      (beat, i) =>
        Number.isInteger(beat) &&
        beat >= 0 &&
        beat < beats.length &&
        (i === 0 || beat > (downbeats[i - 1] as number)),
    ) &&
    isListOf(
      value.chords,
      (chord) =>
        isBeatSpan(chord) && isText(chord.chord) && isNumber(chord.confidence),
    ) &&
    isListOf(
      value.sections,
      (section) => isBeatSpan(section) && isText(section.label),
    ) &&
    isListOf(
      value.lyrics,
      (line) =>
        isSpan(line) &&
        isText(line.text) &&
        isListOf(line.words, (word) => isSpan(word) && isText(word.text)),
    ) &&
    isListOf(
      value.tracks,
      (track) =>
        isText(track.id) &&
        isText(track.name) &&
        PART_INSTRUMENTS.includes(track.instrument as PartInstrument) &&
        Number.isInteger(track.program) &&
        isListOf(track.notes, isDraftNote),
    ) &&
    isObject(value.stems) &&
    Object.values(value.stems).every(isText) &&
    Array.isArray(value.warnings) &&
    value.warnings.every(isText)
  );
}
