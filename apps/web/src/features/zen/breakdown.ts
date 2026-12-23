import {
  eventSeconds,
  type GuitarFrets,
  scheduleChord,
  type ScheduledNote,
  scheduleTab,
} from "@chordtune/audio";
import {
  countUnreachable,
  type Rhythm,
  type SongDoc,
  type TabBeat,
  tabBeats,
  type TabNote,
  timeline,
  type TimelineEvent,
} from "@chordtune/chord-sheet";

import {
  type ActiveBeat,
  scheduleOptions,
  type SongSound,
} from "@/features/rhythm/playback";

import { chordWords, wordsKey } from "./chord-words";

export type PlayerView = "breakdown" | "chords" | "text";
/** `midi` is the pitch heard (tuning and capo applied); `null` for dead and unreachable notes. */
export type PositionNote = TabNote & { midi: number | null };

/** One column of the score: a tab beat, or a step of a rhythm pattern under a chord. */
export type Cell = {
  start: number;
  /** Index of its bar in the score. */
  bar: number;
  source: TimelineEvent;
  chord: string | null;
  /** On the first column of a chord and of each bar it is held: what is sung over it. */
  words?: string;
  shape: GuitarFrets | null;
  rhythm: Rhythm | null;
  /** The pattern step this column belongs to, or the beat's index in its bar. */
  step: number;
  tab?: TabBeat;
  /** Where the beat is written; two passes of a repeat share it, their cells do not. */
  written?: ActiveBeat;
  notes: PositionNote[];
  /** Strings and frets are known, so the breakdown can show it. */
  detail: boolean;
};

export type CountTick = { start: number; label: string };

/** A section as it is played: sections that take no time have no part. */
export type Part = {
  section: number;
  start: number;
  end: number;
  /** Index of its first bar in the score, and how many bars it has. */
  first: number;
  count: number;
};

export type Measure = {
  part: Part;
  start: number;
  end: number;
  tempo: number;
  meter: string;
  /** Seconds of one count of the meter. */
  pulse: number;
  cells: Cell[];
  grid: CountTick[];
  /** Notes of its tab block that this capo leaves without a fret. */
  lost: number;
};

const EPS = 1e-8;

/** The strings actually struck: ties ring on, unreachable notes are skipped. */
export function attacks(cell: Cell) {
  return cell.notes.filter((note) => !note.tie && !note.unreachable);
}

/** Song seconds at 1×. Every visit to a written bar owns its own cells and seek points. */
export function prepareScore(
  doc: SongDoc,
  rhythms: Rhythm[],
  bpm: number,
  sound: SongSound,
) {
  const events = timeline(doc, rhythms);
  const spans = eventSeconds(events, rhythms, bpm);
  const options = scheduleOptions(bpm, sound);
  const words = chordWords(doc);
  const bars: Measure[] = [];
  const parts: Part[] = [];
  const audio: ScheduledNote[] = [];
  const cells: Cell[] = [];
  const cues: Cell[] = [];
  const changes: Cell[] = [];

  events.forEach((source, i) => {
    const { start, end } = spans[i];
    const tempo = source.tempo ?? bpm;
    let part = parts.at(-1);
    if (!part || part.section !== source.section) {
      part = {
        section: source.section,
        start,
        end,
        first: bars.length,
        count: 0,
      };
      parts.push(part);
    }
    part.end = end;
    const addBar = (at: number, meter: string, lost = 0) => {
      const pulse = (60 / tempo) * (4 / Number(meter.split("/")[1]));
      const bar: Measure = {
        part,
        start: at,
        end,
        tempo,
        meter,
        pulse,
        cells: [],
        grid: [],
        lost,
      };
      part.count++;
      bars.push(bar);
      return bar;
    };
    if (source.kind === "tab") {
      const { block } = source;
      const lost = countUnreachable(block);
      const quarter = 60 / tempo;
      for (const note of scheduleTab(block, {
        ...options,
        bpm: tempo,
        skipUnreachable: true,
      })) {
        audio.push({ ...note, time: start + note.time });
      }
      for (const beat of tabBeats(block)) {
        const tab = block.bars[beat.bar].beats[beat.beat];
        const at = start + beat.start * quarter;
        // beat 0 also starts a fresh bar when playOrder repeats the same index.
        const bar =
          beat.beat === 0
            ? addBar(at, block.time.join("/"), lost)
            : bars[bars.length - 1];
        bar.end = at + beat.quarters * quarter;
        bar.cells.push({
          start: at,
          bar: bars.length - 1,
          source,
          tab,
          step: beat.beat,
          written: { bar: beat.bar, beat: beat.beat },
          chord: null,
          shape: null,
          rhythm: null,
          detail: true,
          notes: tab.notes.map((note) => ({
            ...note,
            midi:
              note.fret === "x" || note.unreachable
                ? null
                : options.strings[6 - note.string] + note.fret + options.capo,
          })),
        });
      }
      return;
    }

    const { rhythm, frets, steps, barSec } = scheduleChord(
      source,
      rhythms,
      options,
      start,
    );
    const picking = rhythm.kind === "pick";
    const sung = words.get(wordsKey(source.section, source.line, source.item));
    // A chord can start between pattern steps, or be held over several bars.
    let cursor = 0;
    for (let n = source.bar; n < source.start + source.length - EPS; n++) {
      const at = start + Math.max(0, n - source.start) * barSec;
      let bar = bars.at(-1);
      if (
        !bar ||
        bar.part !== part ||
        n >= source.start - EPS ||
        !bar.cells[0].rhythm
      ) {
        bar = addBar(at, rhythm.time);
      }
      bar.end = Math.min(end, start + (n + 1 - source.start) * barSec);
      const opening = bar.cells.length;
      const base = {
        bar: bars.length - 1,
        source,
        chord: source.chord,
        shape: frets,
        rhythm,
        detail: picking && !!frets,
      };
      if (steps[cursor]?.bar !== n || steps[cursor].time > at + EPS) {
        const into = Math.max(0, source.start - n) * rhythm.steps.length;
        bar.cells.push({
          ...base,
          start: at,
          step: Math.floor(into + EPS),
          notes: [],
        });
      }
      while (steps[cursor]?.bar === n) {
        const step = steps[cursor++];
        audio.push(...step.notes);
        const notes: PositionNote[] = [];
        if (picking && frets) {
          for (const { string, midi } of step.notes) {
            const fret = frets[6 - string];
            if (fret != null && !notes.some((note) => note.string === string)) {
              notes.push({ string, midi, fret, tie: false, effects: {} });
            }
          }
        }
        bar.cells.push({ ...base, start: step.time, step: step.index, notes });
      }
      const first = bar.cells[opening];
      if (first) first.words = sung?.[n - source.bar] ?? "";
    }
  });

  for (const bar of bars) {
    bar.grid = countGrid(bar);
    for (const cell of bar.cells) {
      const first =
        cell === bar.cells[0] || cells.at(-1)?.source !== cell.source;
      if (first) changes.push(cell);
      if (cell.detail ? attacks(cell).length : first) cues.push(cell);
      cells.push(cell);
    }
  }
  audio.sort((a, b) => a.time - b.time);
  return {
    bars,
    parts,
    cells,
    cues,
    changes,
    audio,
    total: spans.at(-1)?.end ?? 0,
    available: cells.some(
      (cell) => cell.tab || (cell.detail && cell.notes.length),
    ),
  };
}

export type Score = ReturnType<typeof prepareScore>;

/** Index of the first row that starts after `time`. */
function upperBound(rows: { start: number }[], time: number) {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].start <= time + EPS) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Which cell and which count of its bar sound at `time`: they change only on a step. */
export function locate(score: Score, time: number) {
  const cell = Math.max(0, upperBound(score.cells, time) - 1);
  const { grid } = score.bars[score.cells[cell].bar];
  return { cell, count: Math.max(0, upperBound(grid, time) - 1) };
}

/**
 * Everything the player shows at a cell. With `loop` the part repeats, so what comes next and
 * the neighbouring bars and notes go round inside it.
 */
export function positionAt(
  score: Score,
  { cell, count }: ReturnType<typeof locate>,
  loop: boolean,
) {
  const current = score.cells[cell];
  const bar = score.bars[current.bar];
  const { part } = bar;
  const following = (list: Cell[]): Cell | undefined => {
    const next = list[upperBound(list, current.start)];
    if (!loop || (next && next.bar < part.first + part.count)) {
      return next;
    }
    const first = list.find((item) => item.bar >= part.first);
    return first && first.bar < part.first + part.count ? first : undefined;
  };
  const adjacentBar = (step: number): Measure | undefined =>
    score.bars[
      loop
        ? part.first +
          ((current.bar - part.first + step + part.count) % part.count)
        : current.bar + step
    ];
  return {
    current,
    bar,
    /** Bar number inside the part, from 1. */
    number: current.bar - part.first + 1,
    count,
    /** The next attack (or strummed chord), skipping rests, ties and unreachable notes. */
    next: following(score.cues),
    /** The next bar or chord change. */
    change: following(score.changes),
    previousBar: adjacentBar(-1),
    nextBar: adjacentBar(1),
  };
}

export function scoreAt(score: Score, time: number, loop: boolean) {
  return positionAt(score, locate(score, time), loop);
}

export type ScorePosition = ReturnType<typeof positionAt>;

/** What the area between the view switch and the controls shows at this moment. */
export function displayFor(view: PlayerView, cell: Cell) {
  if (view === "text") return "text";
  if (view === "breakdown" && cell.detail) return "breakdown";
  return cell.tab ? "tab" : "chords";
}

/** Place count labels independently of attacks, so the count continues during a long note. */
function countGrid(bar: Measure) {
  const length = bar.end - bar.start;
  const grid: CountTick[] = [];
  for (let i = 0; i * bar.pulse < length - EPS; i++) {
    const start = bar.start + i * bar.pulse;
    const inside = bar.cells.filter(
      (cell) =>
        cell.start >= start - EPS && cell.start < start + bar.pulse - EPS,
    );
    const triple =
      inside.some((cell) => cell.tab?.tuplet === 3) ||
      inside.some(
        (cell) => Math.abs((cell.start - start) / bar.pulse - 1 / 3) < EPS,
      );
    const divisions = triple
      ? 3
      : inside.some((cell) => cell.start > start + EPS)
        ? 2
        : 1;
    for (let j = 0; j < divisions; j++) {
      const at = start + (j * bar.pulse) / divisions;
      if (at < bar.end - EPS) {
        grid.push({
          start: at,
          label: j === 0 ? String(i + 1) : j === 1 ? "&" : "a",
        });
      }
    }
  }
  return grid;
}

/**
 * When a written tab beat plays. A repeated bar plays several times: the pass closest to `now`
 * wins, so a tap inside the current pass stays in it.
 */
export function writtenTime(
  score: Score,
  place: { section: number; line: number } & ActiveBeat,
  now: number,
): number | null {
  let best: number | null = null;
  for (const { source, written, start } of score.cells) {
    if (
      source.section === place.section &&
      source.line === place.line &&
      written?.bar === place.bar &&
      written.beat === place.beat &&
      (best === null || Math.abs(start - now) < Math.abs(best - now))
    ) {
      best = start;
    }
  }
  return best;
}

/** Count labels for a pattern's evenly spread steps: `1 & 2 &`, or `1 & a` for three to a beat. */
export function stepLabels(rhythm: Rhythm): string[] {
  const beats = Number(rhythm.time.split("/")[0]);
  const perBeat = rhythm.steps.length / beats;
  const triple = Number.isInteger(perBeat / 3);
  return rhythm.steps.map((_, step) => {
    const at = step / perBeat;
    const is = (part: number) => Math.abs(at - Math.floor(at) - part) < EPS;
    if (Number.isInteger(at)) return String(at + 1);
    if (triple) return is(1 / 3) ? "&" : is(2 / 3) ? "a" : "";
    return is(1 / 2) ? "&" : "";
  });
}
