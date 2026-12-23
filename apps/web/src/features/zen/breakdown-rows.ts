import type { Cell, Measure, Part, Score, ScorePosition } from "./breakdown";

/** Room for a note: two-digit frets stay apart on a phone, and breathe on a wide screen. */
const NARROW_COLUMN = 31;
const WIDE_COLUMN = 44;
export const WIDE = 560;
const BARS_PER_ROW = [4, 2, 1];
const EPS = 1e-8;

/** A bar on a row, or a piece of one that is too dense for the width. Seconds of the song. */
export type Slot = { bar: Measure; from: number; to: number; share: number };
export type StaffRow = { part: Part; start: number; slots: Slot[] };

/** The shortest step of a bar, by its notes and by its count. */
function unitOf(bar: Measure) {
  const shortest = (steps: { start: number }[]) =>
    steps.map((step, i) => (steps[i + 1]?.start ?? bar.end) - step.start);
  return Math.min(...shortest(bar.cells), ...shortest(bar.grid));
}

/** The narrowest a bar can be drawn with every step at least `column` wide. */
export function barWidth(bar: Measure, column: number) {
  return Math.ceil((column * (bar.end - bar.start)) / unitOf(bar) - 1e-6);
}

/** The biggest even piece of a bar, in counts, that fits the width. */
function countsPerRow(bars: Measure[], width: number, column: number) {
  const counts = Math.max(
    ...bars.map((bar) => Math.ceil((bar.end - bar.start) / bar.pulse - EPS)),
  );
  for (let size = counts; size > 1; size--) {
    if (
      counts % size === 0 &&
      bars.every((bar) => (column * size * bar.pulse) / unitOf(bar) <= width)
    ) {
      return size;
    }
  }
  return 1;
}

/**
 * The bars with known strings as rows of a page `width` pixels wide. It does not depend on the
 * place in the song, so rows keep their bars while it plays. Strummed bars are on no row.
 */
export function layoutRows(score: Score, width: number): StaffRow[] {
  const column = width < WIDE ? NARROW_COLUMN : WIDE_COLUMN;
  const rows: StaffRow[] = [];
  for (const part of score.parts) {
    const bars = score.bars.slice(part.first, part.first + part.count);
    const detailed = bars.filter(isDetailed);
    if (detailed.length === 0) continue;
    const fit = width / Math.max(...detailed.map((b) => barWidth(b, column)));
    if (fit < 1) {
      const counts = countsPerRow(detailed, width, column);
      for (const bar of detailed) {
        const step = counts * bar.pulse;
        for (let from = bar.start; from < bar.end - EPS; from += step) {
          const to = Math.min(bar.end, from + step);
          const share = (to - from) / step;
          rows.push({ part, start: from, slots: [{ bar, from, to, share }] });
        }
      }
      continue;
    }
    const perRow =
      detailed.length <= Math.min(fit, BARS_PER_ROW[0]!)
        ? detailed.length
        : BARS_PER_ROW.find((n) => n <= fit)!;
    let row: StaffRow | undefined;
    let previous: Measure | undefined;
    for (const bar of detailed) {
      // Bars that do not follow each other (strumming in between) do not share a row.
      if (!row || row.slots.length === perRow || previous?.end !== bar.start) {
        row = { part, start: bar.start, slots: [] };
        rows.push(row);
      }
      row.slots.push({ bar, from: bar.start, to: bar.end, share: 1 / perRow });
      previous = bar;
    }
  }
  return rows;
}

const isDetailed = (bar: Measure) => bar.cells.some((cell) => cell.detail);

/**
 * The row being played and what follows it, `count` rows at most. With `loop` the part goes
 * round. Rows stop where strumming starts: `handoff` has those bars; it is empty at the song's end
 * and `null` when the page is full before either.
 */
export function upcomingRows(
  score: Score,
  rows: StaffRow[],
  { current, bar, count }: ScorePosition,
  size: number,
  loop: boolean,
): { rows: StaffRow[]; handoff: Measure[] | null } {
  const time = Math.max(current.start, bar.grid[count]?.start ?? 0);
  let index = rows.findLastIndex(({ slots }) =>
    slots.some((slot) => slot.bar === bar && slot.from <= time + EPS),
  );
  const shown: StaffRow[] = [];
  const { part } = bar;
  while (index >= 0 && shown.length < size) {
    const row = rows[index]!;
    shown.push(row);
    const last = row.slots.at(-1)!;
    if (last.to < last.bar.end - EPS) {
      index++;
      continue;
    }
    let after = score.bars.indexOf(last.bar) + 1;
    if (loop && after === part.first + part.count) after = part.first;
    const next = score.bars[after];
    if (!next || !isDetailed(next)) {
      if (shown.length === size) break;
      const end = loop ? part.first + part.count : score.bars.length;
      const handoff: Measure[] = [];
      for (let i = after; i < end && !isDetailed(score.bars[i]!); i++) {
        handoff.push(score.bars[i]!);
      }
      return { rows: shown, handoff };
    }
    index = rows.findIndex(({ slots }) => slots[0]?.bar === next);
  }
  return { rows: shown, handoff: null };
}

const percent = (share: number) => `${Number((share * 100).toFixed(4))}%`;

/**
 * Where a slot's notes and count go, in percent of its width. A number sits where its note
 * starts: half the bar's shortest step in, right above its count, however long it lasts.
 */
export function layoutSlot({ bar, from, to }: Slot) {
  const half = unitOf(bar) / 2;
  const inside = ({ start }: { start: number }) =>
    start >= from - EPS && start < to - EPS;
  const at = (time: number) => percent((time - from) / (to - from));
  return {
    columns: bar.cells.flatMap((cell, i) => {
      if (!inside(cell)) return [];
      const end = Math.min(to, bar.cells[i + 1]?.start ?? bar.end);
      return [
        {
          cell,
          index: i,
          left: at(cell.start),
          width: percent((end - cell.start) / (to - from)),
          center: percent(half / (end - cell.start)),
        },
      ];
    }),
    labels: bar.grid.flatMap((tick, index) =>
      inside(tick)
        ? [{ index, label: tick.label, left: at(tick.start + half) }]
        : [],
    ),
  };
}

export type SlotWords = { left: string; width: string; text: string };

/** The words sung over a slot: a bar split over several rows shares its words between them. */
export function slotWords({ bar, from, to }: Slot): SlotWords[] {
  const sung = bar.cells.filter((cell) => cell.words !== undefined);
  return sung.flatMap((cell, i) => {
    const end = sung[i + 1]?.start ?? bar.end;
    const start = Math.max(from, cell.start);
    const stop = Math.min(to, end);
    if (stop <= start + EPS) return [];
    const share = (time: number) => (time - cell.start) / (end - cell.start);
    const text = cutWords(cell.words ?? "", share(start), share(stop));
    if (!text) return [];
    return [
      {
        left: percent((start - from) / (to - from)),
        width: percent((stop - start) / (to - from)),
        text,
      },
    ];
  });
}

/** Whole words between two shares (0–1) of a text; every word is in exactly one piece. */
function cutWords(text: string, from: number, to: number) {
  let at = 0;
  return text
    .split(" ")
    .filter((word) => {
      const middle = (at + word.length / 2) / text.length;
      at += word.length + 1;
      return middle >= from && middle < to;
    })
    .join(" ");
}

/** Chords of bars to come, with their words: a preview of the strumming after the notes. */
export function chordsOf(bars: Measure[]): Cell[] {
  return bars.flatMap((bar) =>
    bar.cells.filter((cell) => cell.chord && cell.words !== undefined),
  );
}
