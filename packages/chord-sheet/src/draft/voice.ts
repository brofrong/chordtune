import type { TimeSignature } from "../rhythm";
import type { TabBar, TabBlock, TabNote } from "../tab";
import type { Grid } from "./grid";
import {
  type BarHits,
  type Hit,
  tabBeat,
  TICKS,
  writtenLengths,
} from "./quantise";

const EIGHTH = 6;
/** Less than a half note under the next hit is not worth a tie. */
const HELD = 2 * TICKS;
const SIXTEENTH = 3;
const TRIPLET = 4;

export type VoiceOptions = {
  /** Silence shorter than this, in ticks, is written as a longer note, not as a rest. */
  shortestRest: number;
  /** Drums do not last: a hit is written up to the next beat, the time after it is a rest. */
  short?: boolean;
  /** Notes that sound on under later hits are tied to them, as on a piano. */
  hold?: boolean;
  /** Notes of a hit as the part writes them, in the order of `hit.notes`. */
  write: (hit: Hit) => (TabNote | null)[];
};

type Event = {
  /** Start of its bar. */
  bar: number;
  from: number;
  to: number;
  notes: { note: TabNote; end: number }[];
};

export function timeOf(time: TimeSignature): [number, number] {
  const [n = 4, m = 4] = time.split("/").map(Number);
  return [n, m];
}

/**
 * One voice of a part from its hits: every hit lasts to the next one or to a rest, and what
 * crosses a bar line is tied over it.
 */
export function writeVoice(
  grid: Grid,
  bars: readonly BarHits[],
  { shortestRest, short = false, hold = false, write }: VoiceOptions,
): TabBlock {
  const events: Event[] = [];
  for (const bar of bars) {
    for (const hit of bar.hits) {
      const from = bar.start + hit.at;
      const notes = write(hit).flatMap((note, i) =>
        note ? [{ note, end: from + (hit.notes[i]?.ticks ?? 0) }] : [],
      );
      if (notes.length > 0) {
        events.push({ bar: bar.start, from, to: from, notes });
      }
    }
  }
  const songEnd = (bars.at(-1)?.start ?? 0) + (bars.at(-1)?.ticks ?? 0);
  events.forEach((event, i) => {
    const next = events[i + 1]?.from ?? songEnd;
    if (hold) {
      const struck = new Set(event.notes.map(({ note }) => note.pitch));
      const held = (events[i - 1]?.notes ?? []).filter(
        ({ note, end }) => end - event.from >= HELD && !struck.has(note.pitch),
      );
      event.notes.unshift(
        ...held.map(({ note, end }) => ({ note: { ...note, tie: true }, end })),
      );
    }
    const end = Math.max(...event.notes.map((note) => note.end));
    event.to = next;
    if (short) {
      const beat = Math.floor((event.from - event.bar) / TICKS) + 1;
      event.to = Math.min(next, event.bar + beat * TICKS);
    } else if (next - end >= shortestRest) {
      event.to = Math.min(next, event.from + roundUp(event.from, end));
    }
  });

  let index = 0;
  const block: TabBlock = {
    tempo: null,
    time: timeOf(grid.time),
    bars: [],
    playOrder: bars.map((_, i) => i),
  };
  bars.forEach((bar, i) => {
    const written: TabBar = {
      beats: [],
      repeatOpen: false,
      repeatClose: null,
    };
    if (grid.bars[i]?.beats !== grid.perBar) {
      written.time = [grid.bars[i]?.beats ?? grid.perBar, block.time[1]];
    }
    const add = (from: number, to: number, notes: TabNote[]) => {
      writtenLengths(from - bar.start, to - bar.start, bar.triplets).forEach(
        (length, part) => {
          written.beats.push(
            tabBeat(
              length,
              part === 0
                ? notes
                : notes.map((note) => ({ ...note, tie: true, effects: {} })),
            ),
          );
        },
      );
    };
    const barEnd = bar.start + bar.ticks;
    let at = bar.start;
    while (at < barEnd) {
      while ((events[index]?.to ?? Infinity) <= at) {
        index++;
      }
      const event = events[index];
      if (!event || event.from >= barEnd) {
        add(at, barEnd, []);
        break;
      }
      if (event.from > at) {
        add(at, event.from, []);
        at = event.from;
      }
      const to = Math.min(event.to, barEnd);
      // A scrap of a note over the bar line is silence.
      const scrap =
        event.from < bar.start &&
        event.to - bar.start < EIGHTH &&
        (events[index + 1]?.from ?? Infinity) > event.to;
      const notes = event.notes.map(({ note }) =>
        event.from < at ? { ...note, tie: true, effects: {} } : note,
      );
      add(at, to, scrap ? [] : notes);
      at = to;
    }
    block.bars.push(written);
  });
  return block;

  /** Length from `from` to `end`, ending on an eighth or, in triplets, on a third. */
  function roundUp(from: number, end: number): number {
    const bar = bars.find(({ start, ticks }) => end < start + ticks);
    if (!bar) {
      return end - from;
    }
    const inBar = end - bar.start;
    const quarter = Math.floor(inBar / TICKS);
    const step = bar.triplets[quarter]
      ? TRIPLET
      : inBar % TICKS === SIXTEENTH && end - from <= SIXTEENTH
        ? SIXTEENTH
        : EIGHTH;
    return bar.start + Math.ceil(inBar / step) * step - from;
  }
}
