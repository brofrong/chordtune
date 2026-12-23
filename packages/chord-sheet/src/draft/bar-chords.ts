import { isChord } from "../chord";
import type { DraftChord, DraftTrack } from "../score-draft";
import type { Grid } from "./grid";
import {
  chordFamily,
  chordOfNotes,
  type Chroma,
  emptyChroma,
  NO_CHORD,
} from "./harmony";

/** What a change of chord inside a bar costs, in beats of surely heard chords it must explain. */
const SPLIT_COST: Record<number, number> = { 1: 0, 2: 0.8, 3: 1.8, 4: 2.2 };
/** A variant (`Am7` among `Am`) heard for less than this share of its family is noise. */
const VARIANT_SHARE = 0.25;
const UNSURE = 0.65;
const RARE_SPLITS = 0.12;

type BeatChord = { chord: string; weight: number } | null;

/** Which numbers of evenly spread chords a bar can have. */
function divisions(beats: number): number[] {
  if (beats % 4 === 0) {
    return [1, 2, 4];
  }
  return beats % 3 === 0 && beats <= 3 ? [1, 2, 3] : [1, 2];
}

/** Rare and unsure variants of a chord give way to the family's usual one. */
function steadyChords(chords: readonly DraftChord[]): DraftChord[] {
  const families = new Map<string, Map<string, number>>();
  for (const { chord, startBeat, endBeat, confidence } of chords) {
    const family = chordFamily(chord);
    if (family === null) {
      continue;
    }
    const variants = families.get(family) ?? new Map<string, number>();
    variants.set(
      chord,
      (variants.get(chord) ?? 0) + (endBeat - startBeat) * confidence,
    );
    families.set(family, variants);
  }
  return chords.map((entry) => {
    const variants = families.get(chordFamily(entry.chord) ?? "");
    if (!variants) {
      return entry;
    }
    const total = [...variants.values()].reduce((sum, value) => sum + value, 0);
    const [usual] = [...variants].sort((a, b) => b[1] - a[1]);
    const share = (variants.get(entry.chord) ?? 0) / total;
    return usual && (share < VARIANT_SHARE || entry.confidence < UNSURE)
      ? { ...entry, chord: usual[0] }
      : entry;
  });
}

/** Weight of the pitch classes and the lowest note between two beats. */
function notesBetween(
  tracks: readonly DraftTrack[],
  from: number,
  to: number,
): { chroma: Chroma; bass: number | null } {
  const chroma = emptyChroma();
  const lows = emptyChroma();
  for (const track of tracks) {
    if (track.instrument === "drums" || track.instrument === "vocals") {
      continue;
    }
    for (const note of track.notes) {
      const length =
        Math.min(note.endBeat, to) - Math.max(note.startBeat, from);
      if (length > 0) {
        const pc = note.pitch % 12;
        chroma[pc] = (chroma[pc] ?? 0) + length * note.velocity;
        if (track.instrument === "bass" || note.pitch < 48) {
          lows[pc] = (lows[pc] ?? 0) + length * note.velocity;
        }
      }
    }
  }
  const loudest = Math.max(...lows);
  return { chroma, bass: loudest > 0 ? lows.indexOf(loudest) : null };
}

/**
 * Chords of every bar, evenly spread over it: one, two, or one a beat when they really change
 * that often. What the transcriber heard is snapped to that; a hole in it is filled with the
 * chord before, with what the notes outline, or with `NO_CHORD`.
 */
export function barChords(
  grid: Grid,
  heard: readonly DraftChord[],
  tracks: readonly DraftTrack[],
): string[][] {
  const chords = steadyChords(heard.filter(({ chord }) => isChord(chord)));
  let cursor = 0;

  const chordAt = (from: number, to: number): BeatChord => {
    while ((chords[cursor]?.endBeat ?? Infinity) <= from) {
      cursor++;
    }
    let best: BeatChord = null;
    let longest = 0;
    for (let i = cursor; i < chords.length; i++) {
      const entry = chords[i] as DraftChord;
      if (entry.startBeat >= to) {
        break;
      }
      const length =
        Math.min(entry.endBeat, to) - Math.max(entry.startBeat, from);
      if (length > longest) {
        longest = length;
        best = { chord: entry.chord, weight: 0.3 + 0.7 * entry.confidence };
      }
    }
    return longest >= (to - from) / 2 ? best : null;
  };

  const heardBeats = grid.bars.map((bar) =>
    Array.from({ length: bar.beats }, (_, i) =>
      chordAt(bar.from + i, bar.from + i + 1),
    ),
  );
  // A song that changes chords inside of bars does it often; once or twice is a slip of the ear.
  const split = heardBeats.filter(
    (beats) => spread(beats, divisions(beats.length)).length > 1,
  ).length;
  const strictness = split < RARE_SPLITS * heardBeats.length ? 2 : 1;

  const result: string[][] = [];
  let previous: string | null = null;
  for (const [index, bar] of grid.bars.entries()) {
    const beats = heardBeats[index] ?? [];
    const silent = beats.filter((beat) => beat === null).length;
    let chosen: string[];
    if (silent > beats.length / 2) {
      const { chroma, bass } = notesBetween(
        tracks,
        bar.from,
        bar.from + bar.beats,
      );
      const outlined = chordOfNotes(chroma, bass);
      const isEmpty = chroma.every((weight) => weight === 0);
      const near = beats.find((beat) => beat !== null)?.chord;
      // A lone unclear bar goes on with the chord it stands in.
      chosen = [
        near ?? outlined ?? (isEmpty ? NO_CHORD : (previous ?? NO_CHORD)),
      ];
    } else {
      chosen = spread(beats, divisions(bar.beats), strictness);
    }
    result.push(chosen);
    previous = chosen.at(-1) ?? previous;
  }
  return result;
}

/** The number of evenly spread chords, and the chords, that explain the beats best. */
function spread(
  beats: readonly BeatChord[],
  counts: number[],
  strictness = 1,
): string[] {
  let best: { chords: string[]; cost: number } | null = null;
  for (const count of counts) {
    const size = beats.length / count;
    const chords: string[] = [];
    let cost = (SPLIT_COST[count] ?? 0) * strictness;
    for (let part = 0; part < count; part++) {
      const weights = new Map<string, number>();
      let total = 0;
      beats.forEach((beat, i) => {
        // A beat may lie in two parts: three beats split in two.
        const share =
          Math.min(i + 1, (part + 1) * size) - Math.max(i, part * size);
        if (beat && share > 0) {
          const weight = beat.weight * share;
          weights.set(beat.chord, (weights.get(beat.chord) ?? 0) + weight);
          total += weight;
        }
      });
      const [top] = [...weights].sort((a, b) => b[1] - a[1]);
      chords.push(top?.[0] ?? chords.at(-1) ?? "");
      cost += total - (top?.[1] ?? 0);
    }
    if (chords.includes("")) {
      continue;
    }
    if (!best || cost < best.cost - 1e-9) {
      best = { chords, cost };
    }
  }
  const chords = best?.chords ?? [NO_CHORD];
  return chords.every((chord) => chord === chords[0])
    ? chords.slice(0, 1)
    : chords;
}
