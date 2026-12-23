import type { TabBar } from "@chordtune/chord-sheet";

import { QUARTER } from "./notes";
import { type EditPart, ticksOf } from "./part";

export type BeatBox = { tick: number; ticks: number; x: number; width: number };
export type BarBox = {
  bar: number;
  /** From the left edge of the row. */
  x: number;
  width: number;
  ticks: number;
  /** Beats from the left edge of the bar. */
  beats: BeatBox[];
};
export type RowBox = {
  bars: BarBox[];
  /** From the top of the grid. */
  y: number;
  height: number;
};

export type LayoutOptions = {
  width: number;
  /** Of a quarter note and of the shortest beat. */
  quarterWidth: number;
  minBeat: number;
  maxBars: number;
  /** Space after the bar line. */
  pad: number;
  /** Beats are drawn on an even grid, whatever is in them. */
  even?: boolean;
  rowHeight: (first: number, last: number) => number;
};

type Measured = { width: number; ticks: number; beats: BeatBox[] };

function measure(
  bar: TabBar | undefined,
  ticks: number,
  { quarterWidth, minBeat, pad, even }: LayoutOptions,
): Measured {
  const beats: BeatBox[] = [];
  let x = pad;
  let tick = 0;
  const add = (length: number) => {
    const width = Math.max(
      even ? 0 : minBeat,
      (length / QUARTER) * quarterWidth,
    );
    beats.push({ tick, ticks: length, x, width });
    x += width;
    tick += length;
  };
  if (!even) {
    for (const beat of bar?.beats ?? []) {
      const length = Math.round(beat.quarters * QUARTER);
      if (tick < ticks) {
        add(Math.min(length, ticks - tick));
      }
    }
  }
  if (tick < ticks) {
    add(ticks - tick);
  }
  return { width: x, ticks, beats };
}

function stretch({ width, ticks, beats }: Measured, to: number, pad: number) {
  const scale = (to - pad) / (width - pad);
  return {
    width: to,
    ticks,
    beats: beats.map((beat) => ({
      ...beat,
      x: pad + (beat.x - pad) * scale,
      width: beat.width * scale,
    })),
  };
}

/** Bars in rows as wide as the screen. A bar is as wide as its notes need, then all grow alike. */
export function layoutRows(
  part: Pick<EditPart, "time" | "bars">,
  count: number,
  options: LayoutOptions,
): RowBox[] {
  const { width, maxBars, pad, rowHeight } = options;
  const rows: RowBox[] = [];
  let measured: Measured[] = [];
  let first = 0;
  let total = 0;
  let y = 0;
  const flush = (last: boolean) => {
    if (measured.length === 0) {
      return;
    }
    // A short last row is not blown up to the full width.
    const scale =
      last && measured.length < maxBars
        ? Math.min(width / total, 1.35)
        : width / total;
    let x = 0;
    const bars = measured.map((bar, i): BarBox => {
      const own = bar.width * scale;
      const box = { bar: first + i, x, ...stretch(bar, own, pad) };
      x += own;
      return box;
    });
    const height = rowHeight(first, first + measured.length - 1);
    rows.push({ bars, y, height });
    y += height;
    first += measured.length;
    measured = [];
    total = 0;
  };
  for (let bar = 0; bar < count; bar++) {
    const own = measure(part.bars[bar], ticksOf(part, part.bars[bar]), options);
    if (
      measured.length > 0 &&
      (total + own.width > width || measured.length >= maxBars)
    ) {
      flush(false);
    }
    measured.push(own);
    total += own.width;
  }
  flush(true);
  return rows;
}

export const rowsHeight = (rows: readonly RowBox[]) => {
  const last = rows.at(-1);
  return last ? last.y + last.height : 0;
};

/** Where a tick is in a bar, from its left edge. */
export function xOfTick(bar: BarBox, tick: number): number {
  const beat =
    bar.beats.findLast((other) => other.tick <= tick) ?? bar.beats[0];
  return beat
    ? beat.x +
        (Math.min(tick - beat.tick, beat.ticks) / beat.ticks) * beat.width
    : 0;
}

export function tickOfX(bar: BarBox, x: number): number {
  const beat = bar.beats.findLast((other) => other.x <= x) ?? bar.beats[0];
  if (!beat) {
    return 0;
  }
  const share = Math.min(Math.max((x - beat.x) / beat.width, 0), 0.999);
  return Math.floor(beat.tick + share * beat.ticks);
}

export function rowAt(rows: readonly RowBox[], y: number): number {
  let low = 0;
  let high = Math.max(0, rows.length - 1);
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((rows[middle]?.y ?? 0) <= y) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

export const barAt = (row: RowBox, x: number): BarBox | undefined =>
  row.bars.findLast((bar) => bar.x <= x) ?? row.bars[0];

/** The row and the box of a bar of the song. */
export function findBar(rows: readonly RowBox[], bar: number) {
  let low = 0;
  let high = rows.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((rows[middle]?.bars[0]?.bar ?? 0) <= bar) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  const row = rows[low];
  const box = row?.bars.find((other) => other.bar === bar);
  return row && box ? { index: low, row, box } : null;
}
