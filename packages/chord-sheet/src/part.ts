/** What a part is played on. `other` is any pitched sound, picked by its `program`. */
export const PART_INSTRUMENTS = [
  "guitar",
  "bass",
  "drums",
  "piano",
  "vocals",
  "other",
] as const;
export type PartInstrument = (typeof PART_INSTRUMENTS)[number];

/** What a part is called and played with until someone says otherwise. */
export const PART_DEFAULTS: Record<
  PartInstrument,
  { name: string; program: number }
> = {
  guitar: { name: "Гитара", program: 25 },
  bass: { name: "Бас", program: 33 },
  drums: { name: "Ударные", program: 0 },
  piano: { name: "Клавиши", program: 0 },
  vocals: { name: "Вокал", program: 53 },
  other: { name: "Другое", program: 48 },
};

/** How the source of a part reads: frets on strings, note names, or drum names. */
export type PartNotation = "frets" | "pitches" | "drums";

/**
 * One instrument of the band. Its bars line up with the bars of the song's timeline: bar 0 of the
 * source sounds with bar 0 of the song.
 */
export type SongPart = {
  /** `guitar-1`, stable across edits. */
  id: string;
  name: string;
  instrument: PartInstrument;
  /** General MIDI program, 0–127; ignored for drums. */
  program: number;
  /** Open strings as MIDI notes, thickest first; empty for parts without strings. */
  strings: number[];
  capo: number;
  /** 0–1. */
  volume: number;
  /** −1 left, 1 right. */
  pan: number;
  /** Guitar processor preset the part sounds through; `null` is a clean signal. */
  preset: string | null;
  /** alphaTex: `3.2.8` on strings, `c#4.8` for pitches, `bd.8`, `(sn hh).8` for drums. */
  source: string;
};

/** Where the song's bars are in the original recording. */
export type SongRecording = {
  /** The transcription whose stems are the recording; only its owner can hear them. */
  transcriptionId: string | null;
  youtubeId: string | null;
  /** Seconds of the start of every bar of the timeline, plus the end of the last one. */
  barStarts: number[];
};

export const MAX_PARTS = 16;
export const MAX_PART_SOURCE = 200_000;
export const MAX_BARS = 2_000;

export const BASS_STRINGS = [28, 33, 38, 43] as const;

const PART_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const YOUTUBE_ID_RE = /^[\w-]{11}$/;

export function partNotation(
  part: Pick<SongPart, "instrument" | "strings">,
): PartNotation {
  if (part.instrument === "drums") {
    return "drums";
  }
  return part.strings.length > 0 ? "frets" : "pitches";
}

const isInt = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) &&
  (value as number) >= min &&
  (value as number) <= max;
const isBetween = (value: unknown, min: number, max: number) =>
  typeof value === "number" && value >= min && value <= max;

/** Runtime check for parts coming from the client or the database. */
export function isSongPart(value: unknown): value is SongPart {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const part = value as Record<string, unknown>;
  return (
    typeof part.id === "string" &&
    PART_ID_RE.test(part.id) &&
    typeof part.name === "string" &&
    part.name.trim().length > 0 &&
    part.name.length <= 60 &&
    PART_INSTRUMENTS.includes(part.instrument as PartInstrument) &&
    isInt(part.program, 0, 127) &&
    Array.isArray(part.strings) &&
    part.strings.length <= 8 &&
    part.strings.every((midi) => isInt(midi, 12, 96)) &&
    isInt(part.capo, 0, 12) &&
    isBetween(part.volume, 0, 1) &&
    isBetween(part.pan, -1, 1) &&
    (part.preset === null ||
      (typeof part.preset === "string" && part.preset.length <= 64)) &&
    typeof part.source === "string" &&
    part.source.length <= MAX_PART_SOURCE
  );
}

/** Bar times must grow, or the player would jump back. */
export function isSongRecording(value: unknown): value is SongRecording {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { transcriptionId, youtubeId, barStarts } = value as Record<
    string,
    unknown
  >;
  return (
    (transcriptionId === null ||
      (typeof transcriptionId === "string" && transcriptionId.length <= 64)) &&
    (youtubeId === null ||
      (typeof youtubeId === "string" && YOUTUBE_ID_RE.test(youtubeId))) &&
    Array.isArray(barStarts) &&
    barStarts.length <= MAX_BARS + 1 &&
    barStarts.every(
      (sec, i) =>
        isBetween(sec, 0, 86_400) && (i === 0 || sec > barStarts[i - 1]),
    )
  );
}
