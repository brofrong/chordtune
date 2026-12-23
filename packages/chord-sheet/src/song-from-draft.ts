import { barChords } from "./draft/bar-chords";
import { draftGrid, type Grid } from "./draft/grid";
import { sungText } from "./draft/lyrics";
import { hitsOfBars } from "./draft/quantise";
import { commonStrum, guessRhythm } from "./draft/rhythm-guess";
import { writeSheet } from "./draft/sheet";
import { lowestPitch, onStrings, partsOfTracks } from "./draft/tracks";
import { capoCosts, easiestCapo } from "./ease";
import { NO_CHORD } from "./harmony";
import { MAX_BARS, type SongPart, type SongRecording } from "./part";
import type { Rhythm } from "./rhythm";
import type { DraftNote, DraftTrack, ScoreDraft } from "./score-draft";
import { serialize } from "./serialize";
import { MAX_TEMPO, MIN_TEMPO } from "./tempo";
import { type Spelling, transposeChord } from "./transpose";
import { GUITAR_TUNINGS, songTuning, type SongTuningId } from "./tuning";

export type SongFromDraftOptions = {
  title?: string;
  artist?: string;
  transcriptionId?: string | null;
  youtubeId?: string | null;
  /**
   * The bars are from a score, not from an ear: every downbeat starts one bar whatever its
   * length, silent bars stay, and the last one ends at the last beat.
   */
  exactBars?: boolean;
  /** Known from a score; guessed from the notes and the chords when missing. */
  tuning?: SongTuningId;
  capo?: number;
};

export type DraftedSong = {
  title: string;
  artist: string;
  content: string;
  rhythms: Rhythm[];
  parts: SongPart[];
  recording: SongRecording;
  /** Quarter notes a minute. */
  tempo: number;
  /** As the song sounds, whatever the capo. */
  key: string | null;
  capo: number;
  tuning: SongTuningId;
  warnings: string[];
};

/** A capo must make the song this much easier to be there on its own. */
const CAPO_GAIN = 1.2;
const RESIDUE_SHARE = 0.08;
const FLAT_KEYS = new Set("F Bb Eb Ab Db Gb Dm Gm Cm Fm Bbm Ebm".split(" "));

/** Seconds are kept to the millisecond, and still grow. */
function barTimes(grid: Grid): number[] {
  const last = grid.bars.at(-1);
  const times = [...grid.bars.map((bar) => bar.start), last?.end ?? 0];
  return times.map((sec) => Math.round(sec * 1000) / 1000);
}

/** Written chords with the bars each is heard for. */
function chordWeights(chords: readonly (readonly string[])[]) {
  const weights = new Map<string, number>();
  for (const names of chords) {
    for (const name of names) {
      if (name !== NO_CHORD) {
        weights.set(name, (weights.get(name) ?? 0) + 1 / names.length);
      }
    }
  }
  return weights;
}

/** Tunings worth a guess, with how much easier than standard each must make the chords. */
const TUNING_GUESSES: readonly { id: SongTuningId; doubt: number }[] = [
  { id: "standard", doubt: 0 },
  { id: "half-step-down", doubt: 1.2 },
  { id: "d-standard", doubt: 1.5 },
  { id: "drop-d", doubt: 0.5 },
  { id: "drop-c", doubt: 2 },
];

/**
 * The tuning that reaches the lowest note of the guitar and makes easy shapes of the chords: a
 * song all in Gm, Eb and Bb is Am, F and C on a guitar a tone down.
 */
function guessTuning(
  notes: readonly DraftNote[],
  chords: ReadonlyMap<string, number>,
): SongTuningId {
  const deep = lowestPitch(notes);
  const reaching = TUNING_GUESSES.filter(
    // A low D alone does not speak for a tuning when nothing goes below E.
    ({ id }) =>
      GUITAR_TUNINGS[id][0] <= deep &&
      (deep < 40 || (id !== "drop-d" && id !== "drop-c")),
  );
  let best = { id: "standard" as SongTuningId, cost: Infinity };
  for (const { id, doubt } of reaching) {
    const { shift } = songTuning(id);
    const cost = (capoCosts(moved(chords, -shift), 0)[0]?.cost ?? 0) + doubt;
    if (cost < best.cost) {
      best = { id, cost };
    }
  }
  return best.id;
}

function moved(
  chords: ReadonlyMap<string, number>,
  semitones: number,
): Map<string, number> {
  return new Map(
    [...chords].map(([chord, weight]) => [
      transposeChord(chord, semitones, SHARP),
      weight,
    ]),
  );
}

const SHARP: Spelling = { accidental: "sharp", germanH: false };

/**
 * Turns what a transcriber heard into a song to read and play: a text with chords on the bars of
 * the recording, parts for the instruments and a strumming pattern. The timeline of `content`,
 * every part and `recording.barStarts` have the same bars.
 */
export function songFromDraft(
  draft: ScoreDraft,
  options: SongFromDraftOptions = {},
): DraftedSong {
  const warnings = [...draft.warnings];
  const tracks = draft.tracks.filter((track) =>
    options.exactBars ? track.notes.length > 0 : !isResidue(track, draft),
  );
  const lines = draft.lyrics;
  const starts = tracks
    .flatMap((track) => track.notes.map((note) => note.startBeat))
    .sort((a, b) => a - b);

  const grid = draftGrid(
    draft,
    (from, to) => {
      const next = starts[lowerBound(starts, from - 0.1)];
      return (
        (next !== undefined && next < to - 0.1) ||
        draft.chords.some(
          (chord) =>
            // A faint chord with no notes to it is the echo of the last one.
            (chord.confidence >= 0.5 || tracks.length === 0) &&
            Math.min(chord.endBeat, to) - Math.max(chord.startBeat, from) > 0.5,
        ) ||
        lines.some(
          (line) =>
            line.start < draftSecond(draft, to) &&
            line.end > draftSecond(draft, from),
        )
      );
    },
    options,
  );
  if (grid.bars.length > MAX_BARS) {
    grid.bars.length = MAX_BARS;
    warnings.push(`Песня длиннее ${MAX_BARS} тактов, конец отрезан`);
  }

  const heard = barChords(grid, draft.chords, tracks, draft.key);
  const weights = chordWeights(heard);
  const guitar = tracks
    .filter((track) => track.instrument === "guitar")
    .sort((a, b) => b.notes.length - a.notes.length)[0];
  const guitarHits = guitar ? hitsOfBars(guitar.notes, grid) : [];
  const tuning =
    options.tuning ??
    (guitar ? guessTuning(guitar.notes, weights) : "standard");
  const { shift } = songTuning(tuning);
  const shapes = moved(weights, -shift);
  const capo =
    options.capo ??
    (guitar ? guessCapo(shapes, guitar.notes, guitarHits, tuning) : 0);

  const spelling: Spelling = {
    accidental: FLAT_KEYS.has(
      draft.key ? transposeChord(draft.key, -shift - capo, SHARP) : "",
    )
      ? "flat"
      : "sharp",
    germanH: false,
  };
  const written = heard.map((names) =>
    names.map((name) =>
      shift + capo === 0 ? name : transposeChord(name, -shift - capo, spelling),
    ),
  );

  const tempo = Math.min(
    MAX_TEMPO,
    Math.max(MIN_TEMPO, Math.round(draft.tempo * grid.beatQuarters)),
  );
  const rhythm =
    guessRhythm(guitarHits, grid.time, tempo) ?? commonStrum(grid.time, tempo);
  const sections = writeSheet({
    grid,
    chords: written,
    sung: sungText(draft, grid),
    sections: draft.sections,
  });

  return {
    title: options.title?.trim() || draft.title?.trim() || "",
    artist: options.artist?.trim() || draft.artist?.trim() || "",
    content: serialize({ meta: {}, sections }),
    rhythms: [rhythm],
    parts: partsOfTracks(grid, tracks, { tuning, capo }),
    recording: {
      transcriptionId: options.transcriptionId ?? null,
      youtubeId: options.youtubeId ?? null,
      barStarts: barTimes(grid),
    },
    tempo,
    key: draft.key,
    capo,
    tuning,
    warnings,
  };
}

/** What leaks from other instruments: a few notes in a few places of a long song. */
function isResidue(track: DraftTrack, draft: ScoreDraft): boolean {
  if (track.notes.length === 0) {
    return true;
  }
  const bars = draft.downbeats.length;
  const busy = new Set(
    track.notes.map((note) => lowerBound(draft.downbeats, note.startBeat)),
  ).size;
  return bars > 24 && busy < RESIDUE_SHARE * bars;
}

/** Index of the first value not below `at`. */
function lowerBound(sorted: readonly number[], at: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((sorted[middle] ?? 0) < at) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

function draftSecond(draft: ScoreDraft, beat: number): number {
  const index = Math.min(draft.beats.length - 1, Math.max(0, Math.round(beat)));
  return draft.beats[index] ?? 0;
}

/** A capo the recording was likely played with: easier chords and an easier tab at once. */
function guessCapo(
  shapes: ReadonlyMap<string, number>,
  notes: readonly DraftNote[],
  hits: ReturnType<typeof hitsOfBars>,
  tuning: SongTuningId,
): number {
  const strings = GUITAR_TUNINGS[tuning];
  const room = Math.max(0, Math.min(7, lowestPitch(notes) - strings[0]));
  const open = capoCosts(shapes, 0)[0]?.cost ?? 0;
  const easy = easiestCapo(shapes, room);
  if (easy.capo === 0 || open - easy.cost < CAPO_GAIN) {
    return 0;
  }
  // The start of the song is enough to tell how the hand feels.
  const sample = hits.slice(0, 64);
  const effort = (capo: number) => onStrings(sample, strings, capo).cost;
  return effort(easy.capo) < effort(0) ? easy.capo : 0;
}
