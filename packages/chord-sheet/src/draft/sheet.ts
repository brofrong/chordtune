import { joinLine, type Mark } from "../line";
import type { ScoreDraft } from "../score-draft";
import type { Item, Line, Section } from "../types";
import type { Grid } from "./grid";
import type { Sung } from "./lyrics";

const MAX_LINE_BARS = 8;
const INSTRUMENTAL_LINE_BARS = 4;
/** Wider lines wrap on a phone. */
const COMFORTABLE_CHARS = 42;
/** How odd a line of so many bars is. */
const LENGTH_COST = [0, 2.2, 0.5, 1.1, 0, 2, 1.8, 2.5, 1];
const MIN_SECTION_BARS = 2;
/** A chord goes before a syllable sung up to this part of a bar earlier. */
const CHORD_REACH = 0.07;

export type SheetInput = {
  grid: Grid;
  /** Chords of every bar, evenly spread over it. */
  chords: readonly (readonly string[])[];
  sung: readonly Sung[];
  sections: ScoreDraft["sections"];
};

type SectionSpan = { label: string | null; from: number; to: number };

/** Sections on bar lines, from the first bar to the last, without scraps of a bar. */
function sectionSpans(
  grid: Grid,
  sections: ScoreDraft["sections"],
): SectionSpan[] {
  const count = grid.bars.length;
  const spans: SectionSpan[] = [];
  for (const { label, startBeat } of [...sections].sort(
    (a, b) => a.startBeat - b.startBeat,
  )) {
    const from = Math.min(
      count,
      Math.max(0, Math.round(grid.barAt(startBeat))),
    );
    const name = label.replace(/[[\]\n]/g, " ").trim();
    const previous = spans.at(-1);
    if (previous && from - previous.from < MIN_SECTION_BARS) {
      previous.label = name || previous.label;
    } else {
      spans.push({ label: name || null, from, to: count });
    }
  }
  while ((spans.at(-1)?.from ?? 0) > count - 1 && spans.length > 0) {
    spans.pop();
  }
  const [first] = spans;
  if (!first) {
    return [{ label: null, from: 0, to: count }];
  }
  first.from = 0;
  spans.forEach((span, i) => {
    span.to = spans[i + 1]?.from ?? count;
  });
  return spans;
}

type BarText = { sung: Sung[]; chars: number; startsPhrase: boolean };

function textOfBars(count: number, sung: readonly Sung[]): BarText[] {
  const bars = Array.from({ length: count }, (): BarText => ({
    sung: [],
    chars: 0,
    startsPhrase: false,
  }));
  for (const syllable of sung) {
    const bar = bars[syllable.bar];
    if (bar) {
      bar.startsPhrase ||= syllable.phrase && bar.sung.length === 0;
      bar.sung.push(syllable);
      bar.chars += syllable.text.length + (syllable.word ? 1 : 0);
    }
  }
  return bars;
}

/**
 * Where the lines of `[from, to)` start: phrases start lines, lines have an even number of bars
 * and fit the screen. Bars without words after a phrase stay with it when they are few.
 */
function lineBreaks(
  bars: readonly BarText[],
  chords: SheetInput["chords"],
  from: number,
  to: number,
): number[] {
  const best: { cost: number; previous: number }[] = [{ cost: 0, previous: 0 }];
  const count = to - from;
  for (let end = 1; end <= count; end++) {
    let entry = { cost: Infinity, previous: end - 1 };
    for (let start = Math.max(0, end - MAX_LINE_BARS); start < end; start++) {
      const cost =
        (best[start]?.cost ?? Infinity) +
        lineCost(bars, chords, from + start, from + end);
      if (cost < entry.cost) {
        entry = { cost, previous: start };
      }
    }
    best.push(entry);
  }
  const starts: number[] = [];
  for (let end = count; end > 0; end = best[end]?.previous ?? 0) {
    starts.unshift(from + (best[end]?.previous ?? 0));
  }
  return starts;
}

function lineCost(
  bars: readonly BarText[],
  chords: SheetInput["chords"],
  start: number,
  end: number,
): number {
  const line = bars.slice(start, end);
  const sung = line.filter((bar) => bar.sung.length > 0);
  const length = end - start;
  let cost = LENGTH_COST[length] ?? 3;
  const first = line[0];
  // A line had better start with a new chord than in the middle of a held one.
  if (start > 0 && chords[start]?.[0] === chords[start - 1]?.at(-1)) {
    cost += 0.5;
  }
  if (sung.length === 0) {
    return length > INSTRUMENTAL_LINE_BARS ? cost + 4 : cost;
  }
  const chars = line.reduce((sum, bar) => sum + bar.chars, 0);
  cost += Math.max(0, chars - COMFORTABLE_CHARS) * 0.12;
  if (length > 4) {
    cost += chars > COMFORTABLE_CHARS / 2 ? 2 : 0;
  }
  if (first?.sung.length === 0) {
    // An instrumental start: the words had better begin the next line.
    const lead = line.findIndex((bar) => bar.sung.length > 0);
    cost += 1.5 + lead * 0.5;
  } else if (!first?.startsPhrase) {
    const before = first?.sung[0];
    cost += before && !before.word ? 6 : 2.5;
  }
  // Phrases that start inside of the line want one of their own.
  cost += line.slice(1).filter((bar) => bar.startsPhrase).length * 1.2;
  if (length > 1 && line.at(-1)?.startsPhrase) {
    // A phrase cut off after its first bar.
    cost += 1;
  }
  let tail = 0;
  while (line.at(-1 - tail)?.sung.length === 0) {
    tail++;
  }
  return cost + Math.max(0, tail - 1) * 0.6;
}

/** One line of the song: `|${Am}Дождь за |окном ${G}стих|`. */
function writeLine(
  bars: readonly BarText[],
  chords: SheetInput["chords"],
  start: number,
  end: number,
): Item[] {
  let text = "";
  const marks: Mark[] = [{ pos: 0, item: { type: "bar" } }];
  for (let index = start; index < end; index++) {
    const bar = bars[index];
    const names = chords[index] ?? [];
    const before = index > start ? chords[index - 1]?.at(-1) : undefined;
    const held =
      names.length === 1 && names[0] === before && (bar?.sung.length ?? 0) > 0;
    const waiting = held
      ? []
      : names.map((chord, i) => ({ chord, at: i / names.length }));
    const place = () => {
      const next = waiting.shift();
      if (next) {
        marks.push({
          pos: text.length,
          item: { type: "chord", chord: next.chord },
        });
      }
    };
    for (const syllable of bar?.sung ?? []) {
      if (syllable.word && text !== "" && !text.endsWith(" ")) {
        text += " ";
      }
      if (!syllable.pickup) {
        const at = Math.max(0, syllable.at - index);
        while (waiting[0] && waiting[0].at <= at + CHORD_REACH) {
          place();
        }
      }
      text += syllable.text;
    }
    while (waiting.length > 0) {
      const last = marks.at(-1);
      if (
        (last?.item.type === "chord" && last.pos === text.length) ||
        ((bar?.sung.length ?? 0) > 0 && !text.endsWith(" "))
      ) {
        text += " ";
      }
      place();
    }
    // The space goes before the bar line only when the next bar starts a word.
    const next = bars[index + 1]?.sung[0];
    if (
      (!next || next.word) &&
      index + 1 < end &&
      (bar?.sung.length ?? 0) > 0 &&
      !text.endsWith(" ")
    ) {
      text += " ";
    }
    marks.push({ pos: text.length, item: { type: "bar" } });
  }
  return joinLine(text, marks);
}

/** The text of the song: sections of lines whose bars are the bars of the recording. */
export function writeSheet({
  grid,
  chords,
  sung,
  sections,
}: SheetInput): Section[] {
  const bars = textOfBars(grid.bars.length, sung);
  return sectionSpans(grid, sections).map(({ label, from, to }) => {
    const starts = lineBreaks(bars, chords, from, to);
    return {
      label,
      rhythm: null,
      tempo: null,
      lines: starts.map((start, i): Line => ({
        type: "line",
        items: writeLine(bars, chords, start, starts[i + 1] ?? to),
      })),
    };
  });
}
