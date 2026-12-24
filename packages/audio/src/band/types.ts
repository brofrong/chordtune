import type {
  Rhythm,
  SongDoc,
  SongPart,
  SongRecording,
  SongTuning,
  Voicings,
} from "@chordtune/chord-sheet";

import type { Rig } from "../fx/rig";
import type { ScheduledNote } from "../strum-schedule";

export type BandSong = {
  doc: SongDoc;
  rhythms: readonly Rhythm[];
  parts: readonly SongPart[];
  bpm: number;
  sound: { capo: number | null; tuning: SongTuning; voicings: Voicings };
  recording?: SongRecording | null;
  /** Separated instruments of the original by name: `{ bass: "/…/bass.m4a" }`. */
  stems?: Readonly<Record<string, string | Blob>>;
  /** Tones saved by the player, by the id a part names in `preset`; built-in ones are known. */
  rigs?: Readonly<Record<string, Rig>>;
};

/** The strumming from the text of the song, next to the parts. */
export const CHORDS_TRACK = "chords";
export const STEM_PREFIX = "stem:";

/** What a track does with a string or a key; times are seconds of the song at its own tempo. */
export type BandNote = ScheduledNote & {
  /** When it is let go: written length, a new hit on the string or another chord. */
  end: number;
  /** Counts the hits on one pitch, so that no recording is heard twice in a row. */
  take?: number;
  /** How far off the finger is, cents. */
  cents?: number;
};
