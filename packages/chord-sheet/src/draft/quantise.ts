import type { DraftNote } from "../score-draft";
import type { TabBeat, TabDuration } from "../tab";
import type { Grid, GridBar } from "./grid";

/** Ticks of a quarter note: both sixteenths (3) and eighth triplets (4) are whole. */
export const TICKS = 12;
const SIXTEENTH = 3;
const TRIPLET = 4;
/** Share of the quarters with notes off the beat that must be in triplets. */
const TRIPLET_SHARE = 0.12;

export type HitNote = {
  pitch: number;
  velocity: number;
  /** Length in ticks, which may reach bars ahead. */
  ticks: number;
};

/** Notes that start together, `at` ticks from the start of their bar. */
export type Hit = { at: number; notes: HitNote[] };

/** Hits of one bar, and which of its quarters are played in triplets. */
export type BarHits = {
  /** Ticks from the start of the song. */
  start: number;
  ticks: number;
  hits: Hit[];
  triplets: boolean[];
};

/**
 * Puts notes on the bars: starts snap to sixteenths, or to triplets in the quarters where they
 * fit those clearly better. Notes that start together make one hit.
 */
export function hitsOfBars(notes: readonly DraftNote[], grid: Grid): BarHits[] {
  const perBeat = TICKS * grid.beatQuarters;
  let songTicks = 0;
  const bars = grid.bars.map((bar): BarHits => {
    const ticks = bar.beats * perBeat;
    const start = songTicks;
    songTicks += ticks;
    return {
      start,
      ticks,
      hits: [],
      triplets: Array.from({ length: Math.ceil(ticks / TICKS) }, () => false),
    };
  });
  const placed: { bar: number; at: number; note: DraftNote }[] = [];
  let index = 0;
  for (const note of [...notes].sort((a, b) => a.startBeat - b.startBeat)) {
    while (index + 1 < grid.bars.length && startsIn(grid, index + 1, note)) {
      index++;
    }
    const bar = grid.bars[index] as GridBar;
    const at = (note.startBeat - bar.from) * perBeat;
    if (at < -SIXTEENTH / 2 || at >= bar.beats * perBeat) {
      continue;
    }
    placed.push({ bar: index, at: Math.max(0, at), note });
  }

  if (grid.time !== "6/8") {
    findTriplets(placed, bars);
  }
  for (const { bar, at, note } of placed) {
    const target = bars[bar] as BarHits;
    const quarter = Math.min(
      target.triplets.length - 1,
      Math.floor((at + SIXTEENTH / 2) / TICKS),
    );
    const step = target.triplets[quarter] ? TRIPLET : SIXTEENTH;
    const start = Math.min(Math.round(at / step) * step, target.ticks - step);
    const length = (note.endBeat - note.startBeat) * perBeat;
    const { pitch, velocity } = note;
    const ticks = Math.max(step, Math.round(length / step) * step);
    const hit = target.hits.find((other) => other.at === start);
    if (hit) {
      // The same pitch twice at once is one note heard twice.
      const same = hit.notes.findIndex((other) => other.pitch === note.pitch);
      if (same === -1) {
        hit.notes.push({ pitch, velocity, ticks });
      } else if ((hit.notes[same]?.velocity ?? 0) < velocity) {
        hit.notes[same] = { pitch, velocity, ticks };
      }
    } else {
      target.hits.push({ at: start, notes: [{ pitch, velocity, ticks }] });
    }
  }
  for (const bar of bars) {
    bar.hits.sort((a, b) => a.at - b.at);
  }
  return bars;
}

function startsIn(grid: Grid, index: number, note: DraftNote): boolean {
  // Half a sixteenth early is still the downbeat.
  const from = grid.bars[index]?.from ?? Infinity;
  return note.startBeat >= from - 0.125 / grid.beatQuarters;
}

/**
 * Marks the quarters whose notes sit on thirds. A song has triplets or it has not: when few of
 * its quarters look like them, those are sixteenths played or heard loosely.
 */
function findTriplets(
  placed: readonly { bar: number; at: number }[],
  bars: BarHits[],
): void {
  const cells = new Map<
    string,
    { bar: number; quarter: number; at: number[] }
  >();
  for (const { bar, at } of placed) {
    const quarter = Math.floor((at + SIXTEENTH / 2) / TICKS);
    const key = `${bar}.${quarter}`;
    const cell = cells.get(key) ?? { bar, quarter, at: [] };
    cell.at.push(at - quarter * TICKS);
    cells.set(key, cell);
  }
  // Only notes off the beat tell one from the other.
  const telling = [...cells.values()].filter(
    ({ bar, quarter, at }) =>
      (quarter + 1) * TICKS <= (bars[bar]?.ticks ?? 0) &&
      at.some((value) => value > 2 && value < TICKS - 2),
  );
  const found = telling.filter(({ at }) => {
    const miss = (step: number) =>
      at.reduce(
        (sum, value) => sum + Math.abs(value - Math.round(value / step) * step),
        0,
      ) / at.length;
    return miss(TRIPLET) < 0.4 * miss(SIXTEENTH) && miss(TRIPLET) < 0.6;
  });
  if (found.length < TRIPLET_SHARE * telling.length) {
    return;
  }
  for (const { bar, quarter } of found) {
    const target = bars[bar];
    if (target) {
      target.triplets[quarter] = true;
    }
  }
}

type Length = { duration: TabDuration; dotted: boolean; tuplet: number | null };

/** Written lengths in ticks, longest first, and where in the bar each may start. */
const LENGTHS: readonly (Length & { ticks: number; every: number })[] = [
  { ticks: 72, duration: 1, dotted: true, tuplet: null, every: 48 },
  { ticks: 48, duration: 1, dotted: false, tuplet: null, every: 48 },
  { ticks: 36, duration: 2, dotted: true, tuplet: null, every: 12 },
  { ticks: 24, duration: 2, dotted: false, tuplet: null, every: 12 },
  { ticks: 18, duration: 4, dotted: true, tuplet: null, every: 6 },
  { ticks: 12, duration: 4, dotted: false, tuplet: null, every: 6 },
  { ticks: 9, duration: 8, dotted: true, tuplet: null, every: 3 },
  { ticks: 6, duration: 8, dotted: false, tuplet: null, every: 3 },
  { ticks: 3, duration: 16, dotted: false, tuplet: null, every: 3 },
];
const TRIPLET_LENGTHS: readonly (Length & { ticks: number })[] = [
  { ticks: 8, duration: 4, dotted: false, tuplet: 3 },
  { ticks: 4, duration: 8, dotted: false, tuplet: 3 },
];

/** Length of `ticks` in quarter notes, exactly as the parser of alphaTex counts it. */
const quartersOf = ({ duration, dotted, tuplet }: Length) =>
  (4 / duration) * (dotted ? 1.5 : 1) * (tuplet ? 2 / 3 : 1);

/** Splits `[from, to)` of a bar into lengths that can be written, for ties or rests. */
export function writtenLengths(
  from: number,
  to: number,
  triplets: readonly boolean[],
): Length[] {
  const result: Length[] = [];
  let at = from;
  while (at < to) {
    const quarter = Math.floor(at / TICKS);
    const inBeat = at % TICKS;
    if (triplets[quarter] && (inBeat !== 0 || to < (quarter + 1) * TICKS)) {
      const left = Math.min(to, (quarter + 1) * TICKS) - at;
      const length = TRIPLET_LENGTHS.find(({ ticks }) => ticks <= left);
      if (length) {
        result.push(length);
        at += length.ticks;
        continue;
      }
    }
    // A triplet ahead must be entered on its beat.
    let limit = to;
    for (let next = quarter + 1; next * TICKS < to; next++) {
      if (triplets[next] && to < (next + 1) * TICKS) {
        limit = next * TICKS;
      }
    }
    const length = LENGTHS.find(
      ({ ticks, every }) =>
        ticks <= limit - at &&
        at % every === 0 &&
        // Off the eighths nothing crosses the beat: it would be hard to count.
        (inBeat % 6 === 0 || inBeat + ticks <= TICKS),
    );
    if (!length) {
      break;
    }
    result.push(length);
    at += length.ticks;
  }
  return result;
}

export function tabBeat(length: Length, notes: TabBeat["notes"]): TabBeat {
  const { duration, dotted, tuplet } = length;
  return {
    quarters: quartersOf(length),
    duration,
    dotted,
    tuplet,
    notes,
    text: null,
    syllable: null,
    palmMute: false,
    letRing: false,
  };
}
