import type { ChordSpan } from "./changes";

/** A stretch of the song that goes round and round over the same chords. */
export type Lap = {
  start: number;
  end: number;
  /** Bars in one round. */
  length: number;
  rounds: number;
  /** The chords of one round; places are bars from its start. */
  chords: ChordSpan[];
  label: string | null;
};

/** A circle with more bars than this is a list again. */
const MAX_LAP = 8;
const LENGTHS = [1, 2, 3, 4, 6, 8];

type Stretch = { label: string | null; start: number; end: number };

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** The chords between two bars, cut at the edges, from bar 0. */
function cut(spans: readonly ChordSpan[], from: number, to: number) {
  return spans.flatMap(({ chord, start, end }) => {
    const a = Math.max(start, from);
    const b = Math.min(end, to);
    return b - a > 1e-6 ? [{ chord, start: a - from, end: b - from }] : [];
  });
}

const same = (a: readonly ChordSpan[], b: readonly ChordSpan[]) =>
  a.length === b.length &&
  a.every((span, i) => {
    const other = b[i];
    return (
      other &&
      span.chord === other.chord &&
      near(span.start, other.start) &&
      near(span.end, other.end)
    );
  });

/**
 * Folds every section into its shortest repeating round. A section that never repeats is cut into
 * circles of up to eight bars; the same circle next door goes on instead of starting again.
 */
export function lapsOf(
  spans: readonly ChordSpan[],
  sections: readonly Stretch[],
): Lap[] {
  const laps: Lap[] = [];
  const push = (
    start: number,
    end: number,
    length: number,
    label: string | null,
  ) => {
    const chords = cut(spans, start, Math.min(end, start + length));
    if (chords.length > 0) {
      laps.push({
        start,
        end,
        length,
        rounds: Math.ceil((end - start) / length - 1e-6),
        chords,
        label,
      });
    }
  };
  for (const { label, start, end } of sections) {
    let at = start;
    while (at < end - 1e-6) {
      const left = end - at;
      const found = LENGTHS.map((length) => {
        const round = cut(spans, at, at + length);
        let rounds = 1;
        while (
          at + (rounds + 1) * length <= end + 1e-6 &&
          same(
            round,
            cut(spans, at + rounds * length, at + (rounds + 1) * length),
          )
        ) {
          rounds++;
        }
        return {
          length,
          rounds,
          moving: new Set(round.map((s) => s.chord)).size > 1,
        };
      }).find(
        ({ rounds, moving, length }) =>
          rounds > 1 && (moving || near(rounds * length, left)),
      );
      const length = found?.length ?? Math.min(MAX_LAP, left);
      const until = found ? at + found.rounds * found.length : at + length;
      push(at, until, length, label);
      at = until;
    }
  }
  return laps;
}

export function lapAt(laps: readonly Lap[], bar: number): number {
  return Math.max(
    0,
    laps.findLastIndex(({ start }) => start <= bar + 1e-6),
  );
}
