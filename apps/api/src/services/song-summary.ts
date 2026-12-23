import { voicingsFor } from "@chordtune/audio/voicing";
import {
  chordList,
  parse,
  parseChord,
  type PartInstrument,
  type Shape,
  type SongDoc,
  type SongPart,
  songTuning,
  type SongTuningId,
  spellingOf,
  transposeChord,
  type Voicings,
} from "@chordtune/chord-sheet";
import { eq, lt } from "drizzle-orm";

import type { Database } from "../db";
import { arrangement } from "../db/schema";

/** Bump when the rules below change: every song is summarized again on the next start. */
export const SUMMARY_VERSION = 1;

const MAX_CAPO = 7;
const EASY_MAX_FRET = 4;
const EASY_SPREAD = 2;
const MANY_CHORDS = 7;
const TOO_MANY_CHORDS = 11;
const FAST_BPM = 150;

export type SongLevel = 1 | 2 | 3;

/** What a list says about a song, stored next to it so lists never read the song itself. */
export type SongSummary = {
  /** 1 easy, 2 medium, 3 hard; `null` without chords. */
  level: SongLevel | null;
  easy: boolean;
  barre: boolean;
  tabs: boolean;
  instruments: PartInstrument[];
};

type Kind = "easy" | "plain" | "barre";

/** How hard a chord is to take, by the author's shape or else the easiest one we show. */
function chordKind(
  chord: string,
  strings: readonly number[],
  own?: Shape,
): Kind {
  // Two or three fingers that slide along the neck; the search has no shapes for them.
  if (!own && parseChord(chord)?.suffix === "5") {
    return "easy";
  }
  const found = voicingsFor(chord, strings)[0];
  const frets = own ?? found?.frets;
  if (!frets) {
    return "barre";
  }
  const pressed = frets.filter((fret) => fret !== null && fret > 0) as number[];
  const lowest = Math.min(...pressed, EASY_MAX_FRET);
  const highest = Math.max(...pressed, 0);
  const open = frets.includes(0);
  // Four fingers are not enough: some of them must lie across the strings.
  if (own ? pressed.length > 4 && !open : found?.barre) {
    return "barre";
  }
  return (open || pressed.length <= 3) &&
    highest <= EASY_MAX_FRET &&
    highest - lowest <= EASY_SPREAD
    ? "easy"
    : "plain";
}

/** Whether some capo turns every chord into an open one. */
function hasSimpleCapo(
  chords: string[],
  doc: SongDoc,
  capo: number,
  strings: readonly number[],
) {
  const spelling = spellingOf(doc);
  for (let fret = 0; fret <= MAX_CAPO; fret++) {
    if (
      fret !== capo &&
      chords.every(
        (chord) =>
          chordKind(transposeChord(chord, capo - fret, spelling), strings) !==
          "barre",
      )
    ) {
      return true;
    }
  }
  return false;
}

export function summarizeSong(song: {
  doc: SongDoc;
  voicings: Voicings;
  tuning: SongTuningId;
  capo: number | null;
  tempo: number | null;
  parts: readonly Pick<SongPart, "instrument">[];
}): SongSummary {
  const { doc, voicings } = song;
  const { strings } = songTuning(song.tuning);
  const chords = chordList(doc);
  const kinds = chords.map((chord) =>
    chordKind(chord, strings, voicings[chord]),
  );
  const barres = kinds.filter((kind) => kind === "barre").length;
  const easy = chords.length > 0 && kinds.every((kind) => kind === "easy");

  let points = easy ? 0 : Math.max(1, Math.min(barres, 3));
  if (barres > 1 && hasSimpleCapo(chords, doc, song.capo ?? 0, strings)) {
    points -= 1;
  }
  points += chords.length >= MANY_CHORDS ? 1 : 0;
  points += chords.length >= TOO_MANY_CHORDS ? 1 : 0;
  points += (song.tempo ?? 0) >= FAST_BPM ? 1 : 0;

  return {
    level: chords.length === 0 ? null : points === 0 ? 1 : points <= 2 ? 2 : 3,
    easy,
    barre: barres > 0,
    tabs: doc.sections.some((section) =>
      section.lines.some((line) => line.type !== "line"),
    ),
    instruments: [...new Set(song.parts.map((part) => part.instrument))],
  };
}

/**
 * Summarizes songs saved before the current rules existed. Runs on every start and finds nothing
 * to do on most of them.
 */
export async function backfillSummaries(db: Database) {
  const stale = await db
    .select({ id: arrangement.id })
    .from(arrangement)
    .where(lt(arrangement.summaryVersion, SUMMARY_VERSION));
  // One by one: the songs are read whole, and all of them at once may not fit in memory.
  for (const { id } of stale) {
    const [row] = await db
      .select()
      .from(arrangement)
      .where(eq(arrangement.id, id));
    if (!row) {
      continue;
    }
    await db
      .update(arrangement)
      .set({
        ...summarizeSong({ ...row, doc: parse(row.content).doc }),
        summaryVersion: SUMMARY_VERSION,
        updatedAt: row.updatedAt,
      })
      .where(eq(arrangement.id, id));
  }
  return stale.length;
}
