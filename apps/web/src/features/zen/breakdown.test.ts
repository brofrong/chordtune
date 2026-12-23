/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { scheduleTab } from "@chordtune/audio";
import {
  parse,
  parseAlphaTex,
  type Rhythm,
  withCapo,
} from "@chordtune/chord-sheet";

import { songPlayback, songSound } from "@/features/rhythm/playback";

import {
  attacks,
  type Cell,
  displayFor,
  locate,
  type Measure,
  prepareScore,
  scoreAt,
  stepLabels,
  writtenTime,
} from "./breakdown";
import {
  barWidth,
  layoutRows,
  layoutSlot,
  slotWords,
  upcomingRows,
} from "./breakdown-rows";
import { pageRows } from "./breakdown-view";
import { chordWords } from "./chord-words";
import { notesBetween } from "./use-zen-clock";

const doc = (source: string) => parse(source).doc;
const standard = songSound({ capo: null });

const pick: Rhythm = {
  key: "A",
  name: "Перебор",
  kind: "pick",
  time: "4/4",
  steps: (["B", 3, 2, 3, 1, 3, 2, 3] as const).map((ref) => ({
    strings: [ref],
  })),
};
const strum: Rhythm = {
  key: "B",
  name: "Бой",
  kind: "strum",
  time: "4/4",
  steps: [{ stroke: "D" }, null, { stroke: "D" }, { stroke: "U" }],
};
const tab = (source: string) =>
  `{start_of_alphatex}\n${source}\n{end_of_alphatex}`;

/** 60 BPM: a quarter note is a second, a 4/4 bar is four. */
const score = (source: string, rhythms: Rhythm[] = [pick, strum]) =>
  prepareScore(doc(source), rhythms, 60, standard);

const played = (cell?: Cell) =>
  cell && attacks(cell).map((note) => `${note.string}/${note.fret}`);
const labels = (bar: Measure) => bar.grid.map((tick) => tick.label).join(" ");

describe("picking", () => {
  test("the check bar: strings, frets, pitches and count of Am", () => {
    const { bars, available } = score("[Интро] @A\n|${Am}|${C}|");
    const [bar] = bars;
    expect(available).toBe(true);
    expect(bar?.cells.flatMap(played)).toEqual([
      "5/0",
      "3/2",
      "2/1",
      "3/2",
      "1/0",
      "3/2",
      "2/1",
      "3/2",
    ]);
    expect(bar?.cells.map((cell) => cell.notes[0]!.midi! % 12)).toEqual([
      9, 9, 0, 9, 4, 9, 0, 9,
    ]);
    expect(bar?.cells.map((cell) => cell.start)).toEqual([
      0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5,
    ]);
    expect(labels(bar!)).toBe("1 & 2 & 3 & 4 &");
    // The next bar starts from its own bass.
    expect(played(bars[1]?.cells[0])).toEqual(["5/3"]);
  });

  test("what sounds is what is shown, at the same moments", () => {
    const source = "[Интро] @A\n|${Am}|${C} ${G}|";
    const shown = score(source);
    const { notes } = songPlayback(doc(source), [pick, strum], {
      bpm: 60,
      ...standard,
    });
    expect(shown.audio).toEqual(notes);
    expect(
      shown.cells.flatMap((cell) =>
        attacks(cell).map((note) => [cell.start, note.string, note.midi]),
      ),
    ).toEqual(notes.map((note) => [note.time, note.string, note.midi]));
  });

  test("a chord change inside the bar changes the shape mid-bar", () => {
    const { bars } = score("[Интро] @A\n|${Am} ${C}|");
    expect(bars).toHaveLength(1);
    expect(bars[0]?.cells.map((cell) => cell.chord)).toEqual([
      ...Array(4).fill("Am"),
      ...Array(4).fill("C"),
    ]);
  });

  test("frets stay relative to the capo, pitches are what is heard", () => {
    const { cells } = prepareScore(
      doc("[Интро] @A\n${Am}"),
      [pick],
      60,
      songSound({ capo: 2, tuning: "half-step-down" }),
    );
    expect(played(cells[0])).toEqual(["5/0"]);
    // A2 + 2 − 1
    expect(cells[0]?.notes[0]?.midi).toBe(46);
  });

  test("a pattern step without strings is a rest, and next looks past it", () => {
    const gaps: Rhythm = {
      ...pick,
      steps: [{ strings: ["B"] }, null, { strings: [1, 2] }, null],
    };
    const song = score("[Интро] @A\n${Am}", [gaps]);
    const at = scoreAt(song, 1.2, false);
    expect(at.current.notes).toEqual([]);
    expect(played(at.next)).toEqual(["1/0", "2/1"]);
    expect(at.count).toBe(1);
  });

  test("a strum never becomes a melody", () => {
    const song = score("[Куплет] @B\n${Am}la");
    expect(song.available).toBe(false);
    expect(song.cells.every((cell) => cell.notes.length === 0)).toBe(true);
    expect(displayFor("breakdown", song.cells[0]!)).toBe("chords");
  });
});

describe("tabs", () => {
  test("two passes of a repeat are different places", () => {
    const song = score(tab("\\ro 0.6 1.6 2.6 3.6 | 5.6 6.6 7.6 \\rc 2 8.6"));
    expect(song.bars.map((bar) => bar.start)).toEqual([0, 4, 8, 12]);
    expect(song.parts[0]).toMatchObject({ first: 0, count: 4 });
    const end = scoreAt(song, 7, false);
    expect(end.current.written).toEqual({ bar: 1, beat: 3 });
    expect(played(end.next)).toEqual(["6/0"]);
    expect(end.next?.start).toBe(8);
    // Same written beat, second pass: what follows is the end of the song.
    const last = scoreAt(song, 15, false);
    expect(last.current.written).toEqual({ bar: 1, beat: 3 });
    expect(last.next).toBeUndefined();
  });

  test("a tap on a written beat stays in the pass being played", () => {
    const song = score(tab("\\ro 0.6 1.6 2.6 3.6 | 5.6 6.6 7.6 \\rc 2 8.6"));
    const place = { section: 0, line: 0, bar: 1, beat: 0 };
    expect(writtenTime(song, place, 1)).toBe(4);
    expect(writtenTime(song, place, 9)).toBe(12);
    expect(writtenTime(song, { ...place, line: 3 }, 0)).toBeNull();
  });

  test("a chord is one column, ties hold, dead notes have no pitch", () => {
    const { cells } = score(tab("(0.6 2.5 2.4) -.6 r x.3"));
    expect(played(cells[0])).toEqual(["6/0", "5/2", "4/2"]);
    expect(cells[1]?.notes).toMatchObject([{ string: 6, tie: true }]);
    expect(played(cells[1])).toEqual([]);
    expect(cells[2]?.notes).toEqual([]);
    expect(cells[3]?.notes).toMatchObject([{ fret: "x", midi: null }]);
  });

  test("next waits through a hold and a rest for the real attack", () => {
    const song = score(tab("0.6 -.6 r 3.1"));
    for (const time of [0, 1, 2]) {
      expect(played(scoreAt(song, time, false).next)).toEqual(["1/3"]);
    }
  });

  test("the count goes on under a long note, and follows triplets and the meter", () => {
    const { bars } = score(
      tab("0.6.1 | :8 1.6{tu 3} 2.6{tu 3} 3.6{tu 3} 0.6.2{d}"),
    );
    expect(labels(bars[0]!)).toBe("1 2 3 4");
    expect(scoreAt(score(tab("0.6.1")), 2.5, false).count).toBe(2);
    expect(labels(bars[1]!)).toBe("1 & a 2 3 4");
    const six = score(tab("\\ts 6 8 :8 0.6 1.6 2.6 3.6 4.6 5.6")).bars[0]!;
    expect(six.meter).toBe("6/8");
    expect(labels(six)).toBe("1 2 3 4 5 6");
  });

  test("a note the capo made unreachable is neither struck nor turned into fret 0", () => {
    const source = doc(tab("0.6 5.6 0.1 1.1"));
    const moved = withCapo(source, standard.tuning.strings, 0, 5).doc;
    const song = prepareScore(moved, [], 60, songSound({ capo: 5 }));
    const [first] = song.cells;
    expect(first?.notes[0]?.unreachable).toBe(true);
    expect(first?.notes[0]?.fret).not.toBe(0);
    expect(first?.notes[0]?.midi).toBeNull();
    expect(song.bars[0]?.lost).toBeGreaterThan(0);
    expect(song.audio.some((note) => note.time === 0)).toBe(false);
    expect(song.cues[0]?.start).toBeGreaterThan(0);
  });

  test("columns are as wide as their notes last", () => {
    const bar = score(tab("0.6.2 1.6 :8 2.6 3.6")).bars[0]!;
    const { columns, labels } = layoutSlot({
      bar,
      from: bar.start,
      to: bar.end,
      share: 1,
    });
    expect(columns.map((column) => column.width)).toEqual([
      "50%",
      "25%",
      "12.5%",
      "12.5%",
    ]);
    // Numbers sit half an eighth into their column, right above their count.
    expect(columns.map((column) => column.center)).toEqual([
      "12.5%",
      "25%",
      "50%",
      "50%",
    ]);
    expect(labels[0]?.left).toBe("6.25%");
    expect(barWidth(bar, 31)).toBe(248);
  });
});

describe("picking → strumming → tab", () => {
  const song = score(
    `[Интро] @A\n\${Am}\n\n[Куплет] @B\n\${C}la\n\n[Соло]\n${tab("0.6 1.6 2.6 3.6")}`,
  );

  test("the breakdown gives way to chords and comes back by itself", () => {
    const shown = [0, 3.9, 4, 7.9, 8, 11.9].map((time) =>
      displayFor("breakdown", scoreAt(song, time, false).current),
    );
    expect(shown).toEqual([
      "breakdown",
      "breakdown",
      "chords",
      "chords",
      "breakdown",
      "breakdown",
    ]);
  });

  test("the chosen chords or text view stays through every part", () => {
    for (const time of [0, 4, 8]) {
      const { current } = scoreAt(song, time, false);
      expect(displayFor("text", current)).toBe("text");
      expect(displayFor("chords", current)).toBe(time === 8 ? "tab" : "chords");
    }
  });

  test("before the strum, next is its chord; before the tab, its first note", () => {
    expect(scoreAt(song, 3.5, false).next).toMatchObject({
      chord: "C",
      detail: false,
    });
    expect(played(scoreAt(song, 7, false).next)).toEqual(["6/0"]);
  });
});

describe("repeating a part", () => {
  const song = score("[Интро] @A\n|${Am}|${C}|\n\n[Куплет] @A\n|${G}|");

  test("next and bars go round; without the repeat they go on", () => {
    const loop = scoreAt(song, 7.5, true);
    expect(loop.next?.start).toBe(0);
    expect(loop.change?.start).toBe(0);
    expect(loop.nextBar?.start).toBe(0);
    const on = scoreAt(song, 7.5, false);
    expect(on.next?.start).toBe(8);
    expect(on.nextBar?.start).toBe(8);
    expect(scoreAt(song, 0, true).previousBar?.start).toBe(4);
    expect(scoreAt(song, 0, false).previousBar).toBeUndefined();
  });

  test("the loop's sound is the part's notes from zero, at the chosen speed", () => {
    const notes = notesBetween(song, 4, 8, 0.5);
    expect(notes).toHaveLength(8);
    expect(notes.map((note) => note.time)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  test("a slower slide still arrives together with its note", () => {
    const [from, to] = notesBetween(
      {
        audio: scheduleTab(parseAlphaTex(["7.2{sl} 9.2"]).block, { bpm: 60 }),
      },
      0,
      2,
      0.5,
    );
    expect(to?.time).toBe(2);
    expect(from?.bend?.at(-1)?.time).toBe(2);
  });
});

describe("position", () => {
  test("a step holds until the next one starts, rounding aside", () => {
    const song = score("[Интро] @A\n${Am}");
    expect(locate(song, 0.499)).toEqual({ cell: 0, count: 0 });
    expect(locate(song, 0.5 - 1e-10)).toEqual({ cell: 1, count: 1 });
    expect(locate(song, 99)).toEqual({ cell: 7, count: 7 });
  });

  test("bars are numbered inside the part", () => {
    const song = score("[Интро] @A\n${Am}\n\n[Куплет] @A\n|${G}|${C}|");
    expect(scoreAt(song, 8.1, false)).toMatchObject({
      number: 2,
      bar: { part: { section: 1, count: 2 } },
    });
  });

  test("a chord held over bars fills them all", () => {
    const { bars } = score("[Интро] @A\n|${Am} la|la la|");
    expect(bars).toHaveLength(2);
    expect(bars[1]?.cells.map((cell) => cell.chord)).toEqual(
      Array(8).fill("Am"),
    );
  });
});

describe("stepLabels", () => {
  const steps = (time: Rhythm["time"], count: number) =>
    stepLabels({ ...strum, time, steps: Array(count).fill(null) }).join("|");

  test("beats get numbers, the rest what fits the subdivision", () => {
    expect(steps("4/4", 8)).toBe("1|&|2|&|3|&|4|&");
    expect(steps("4/4", 4)).toBe("1|2|3|4");
    expect(steps("4/4", 16)).toBe("1||&||2||&||3||&||4||&|");
    expect(steps("4/4", 12)).toBe("1|&|a|2|&|a|3|&|a|4|&|a");
    expect(steps("6/8", 6)).toBe("1|2|3|4|5|6");
  });
});

describe("the page of rows", () => {
  const eighths = ":8 0.6 1.6 2.6 3.6 0.6 1.6 2.6 3.6";
  const four = `[Интро]\n${tab(Array(4).fill(eighths).join(" | "))}`;
  const song = score(`${four}\n\n[Куплет] @B\n\${C}раз \${G}два\n\n${four}`);
  const starts = (width: number) =>
    layoutRows(song, width).map((row) => row.slots.map(({ from }) => from));
  const upcoming = (time: number, size: number, loop = false) => {
    const { rows, handoff } = upcomingRows(
      song,
      layoutRows(song, 358),
      scoreAt(song, time, loop),
      size,
      loop,
    );
    return {
      rows: rows.map((row) => row.start),
      handoff: handoff && handoff.map((bar) => bar.start),
    };
  };

  test("as many bars on a row as the width takes, strumming on none", () => {
    expect(starts(358)).toEqual([[0], [4], [8], [12], [24], [28], [32], [36]]);
    expect(starts(800)).toEqual([
      [0, 4],
      [8, 12],
      [24, 28],
      [32, 36],
    ]);
    expect(starts(1500)).toEqual([
      [0, 4, 8, 12],
      [24, 28, 32, 36],
    ]);
  });

  test("a bar too dense for the width goes on over even rows, nothing lost", () => {
    const dense: Rhythm = { ...pick, steps: [...pick.steps, ...pick.steps] };
    const long = score("[К] @A\n${Am}раз два три четыре", [dense]);
    const rows = layoutRows(long, 330);
    expect(rows.map((row) => row.start)).toEqual([0, 2]);
    const cells = rows.flatMap(({ slots }) =>
      slots.flatMap((slot) => layoutSlot(slot).columns.map((c) => c.cell)),
    );
    expect(cells).toEqual(long.bars[0]!.cells);
    const words = rows.flatMap(({ slots }) => slots.flatMap(slotWords));
    expect(words.map(({ text }) => text)).toEqual(["раз два", "три четыре"]);
  });

  test("the played row is first; the page stops where strumming starts", () => {
    expect(upcoming(0, 3)).toEqual({ rows: [0, 4, 8], handoff: null });
    expect(upcoming(5, 3)).toEqual({ rows: [4, 8, 12], handoff: null });
    expect(upcoming(9, 3)).toEqual({ rows: [8, 12], handoff: [16, 20] });
    expect(upcoming(36, 3)).toEqual({ rows: [36], handoff: [] });
  });

  test("a repeated part goes round", () => {
    expect(upcoming(9, 3, true)).toEqual({ rows: [8, 12, 0], handoff: null });
  });
});

describe("rows on a page", () => {
  test("three on a phone, two on the smallest one, never none", () => {
    expect(pageRows(358, 510, true).size).toBe(3);
    expect(pageRows(288, 280, true).size).toBe(2);
    expect(pageRows(780, 230, true).size).toBe(1);
    expect(pageRows(358, 40, true).size).toBe(1);
  });

  test("they use the whole height", () => {
    const { size, top, count, words, gap } = pageRows(1376, 590, true);
    const used = size * (top + count + words + 5 * gap) + (size - 1) * 8;
    expect(used).toBeLessThanOrEqual(590);
    expect(used).toBeGreaterThan(560);
  });
});

describe("words over chords", () => {
  const words = (source: string) => [...chordWords(doc(source)).values()];

  test("run on through the line break, with a hyphen in a cut word", () => {
    expect(
      words("[К]\n${Am}Зачем крич${G}ать, когда\nО чём мы говори${Dm}м."),
    ).toEqual([["Зачем крич-"], ["ать, когда О чём мы говори-"], ["м."]]);
  });

  test("a pickup belongs to the first chord, held bars have their own words", () => {
    expect(words("[К]\nИ ${Am}раз|два|${C}три")).toEqual([
      ["И раз", "два"],
      ["три"],
    ]);
  });
});
