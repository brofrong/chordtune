import type { TimeSignature } from "../rhythm";
import type { ScoreDraft } from "../score-draft";

/** A bar of the song on the beats of the recording. */
export type GridBar = {
  /** Beat index where the bar starts; below 0 when it starts before the first beat heard. */
  from: number;
  /** Beats in it: other than the meter's where the song (or the beat tracker) stumbles. */
  beats: number;
  start: number;
  end: number;
};

export type Grid = {
  bars: GridBar[];
  time: TimeSignature;
  /** Beats of a full bar: 4, 3 or 6. */
  perBar: number;
  /** Quarter notes in a beat: ½ in 6/8. */
  beatQuarters: number;
  beatAt: (sec: number) => number;
  secAt: (beat: number) => number;
  /** Bar index with the fraction of the bar; outside of the song it goes on past both ends. */
  barAt: (beat: number) => number;
};

const FALLBACK_BEAT_SEC = 0.5;

/** Index of the last value not above `at`, 0 when there is none. */
function segmentAt(sorted: readonly number[], at: number): number {
  let low = 0;
  let high = sorted.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((sorted[middle] ?? 0) <= at) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

/** Lengths of the bars between two downbeats: a long gap is full bars and the odd rest. */
function splitGap(gap: number, perBar: number): number[] {
  const lengths: number[] = [];
  let left = gap;
  // One beat over stays with its bar: a bar of 5/4 reads better than a bar of 1/4.
  while (left > perBar + 1) {
    lengths.push(perBar);
    left -= perBar;
  }
  return [...lengths, left];
}

type Span = Pick<GridBar, "from" | "beats">;

/** Bars from the downbeats a tracker heard: it may miss some, or hear one too many. */
function heardBars(
  downbeats: readonly number[],
  last: number,
  perBar: number,
): Span[] {
  const first = downbeats[0] ?? 0;
  const spans: Span[] = [];
  // Beats before the first downbeat end a full bar that began before them.
  if (first > 0) {
    const [pickup = 0, ...rest] = splitGap(first, perBar).reverse();
    let from = 0;
    if (pickup < perBar) {
      spans.push({ from: pickup - perBar, beats: perBar });
    } else {
      spans.push({ from: 0, beats: pickup });
    }
    from += pickup;
    for (const length of rest) {
      spans.push({ from, beats: length });
      from += length;
    }
  }
  downbeats.forEach((from, i) => {
    const next = downbeats[i + 1];
    let start = from;
    const gap = next === undefined ? last - from : next - from;
    if (next === undefined) {
      for (; start < Math.max(last, from + 1); start += perBar) {
        spans.push({ from: start, beats: perBar });
      }
      return;
    }
    const previous = spans.at(-1);
    if (gap === 1 && previous) {
      previous.beats += 1;
      return;
    }
    for (const length of splitGap(gap, perBar)) {
      spans.push({ from: start, beats: length });
      start += length;
    }
  });
  return spans;
}

/**
 * Bars of a draft that have something in them: silence before and after the song is left out.
 * `isBusy` tells if anything sounds between two beats. With `exactBars` the downbeats are from a
 * score, not from an ear: each starts one bar whatever its length, silent ones stay, and the last
 * bar ends at the last beat.
 */
export function draftGrid(
  draft: Pick<
    ScoreDraft,
    "beats" | "downbeats" | "timeSignature" | "tempo" | "duration"
  >,
  isBusy: (fromBeat: number, toBeat: number) => boolean,
  { exactBars = false }: { exactBars?: boolean } = {},
): Grid {
  const perBar = Number(draft.timeSignature.split("/")[0]);
  const beatSec = 60 / draft.tempo || FALLBACK_BEAT_SEC;
  const beats =
    draft.beats.length > 1
      ? draft.beats
      : Array.from(
          { length: Math.ceil(draft.duration / beatSec) + 1 },
          (_, i) => i * beatSec,
        );
  const last = beats.length - 1;
  const at = (index: number) => beats[index] ?? 0;
  const lead = at(1) - at(0) || beatSec;
  const tail = at(last) - at(last - 1) || beatSec;

  const secAt = (beat: number) => {
    if (beat < 0) {
      return at(0) + beat * lead;
    }
    if (beat >= last) {
      return at(last) + (beat - last) * tail;
    }
    const i = Math.floor(beat);
    return at(i) + (beat - i) * (at(i + 1) - at(i));
  };
  const beatAt = (sec: number) => {
    if (sec < at(0)) {
      return (sec - at(0)) / lead;
    }
    if (sec >= at(last)) {
      return last + (sec - at(last)) / tail;
    }
    const i = segmentAt(beats, sec);
    return i + (sec - at(i)) / (at(i + 1) - at(i) || 1);
  };

  const downbeats = draft.downbeats.length > 0 ? draft.downbeats : [0];
  const spans = exactBars
    ? downbeats.map((from, i) => ({
        from,
        beats: Math.max(1, (downbeats[i + 1] ?? last) - from),
      }))
    : heardBars(downbeats, last, perBar);
  const busy = spans.map((bar) => isBusy(bar.from, bar.from + bar.beats));
  const begin = exactBars ? 0 : Math.max(0, busy.indexOf(true));
  const end = exactBars
    ? spans.length
    : Math.max(begin, busy.lastIndexOf(true)) + 1;
  const bars: GridBar[] = [];
  for (const { from, beats: length } of spans.slice(begin, end)) {
    const start = Math.max(0, bars.at(-1)?.end ?? secAt(from));
    bars.push({
      from,
      beats: length,
      start,
      // Bar times must grow whatever the tracker says.
      end: Math.max(start + 0.05, secAt(from + length)),
    });
  }

  const starts = bars.map((bar) => bar.from);
  return {
    bars,
    time: draft.timeSignature,
    perBar,
    beatQuarters: draft.timeSignature === "6/8" ? 0.5 : 1,
    beatAt,
    secAt,
    barAt: (beat) => {
      const i = segmentAt(starts, beat);
      return i + (beat - (starts[i] ?? 0)) / (bars[i]?.beats ?? perBar);
    },
  };
}
