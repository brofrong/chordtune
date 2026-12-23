import {
  type Item,
  joinLine,
  type Line,
  type Mark,
  type Section,
  type SongDoc,
  type SongRecording,
  splitLine,
  type TabBlock,
  tabQuarters,
} from "@chordtune/chord-sheet";

import type { EditPart } from "../parts/part";
import { alignSong, type BarSource } from "./align";
import { isBlank, songMap } from "./song-map";

/** What the editor changes: the words with chords, the parts and the times of the original. */
export type Song = {
  doc: SongDoc;
  parts: EditPart[];
  recording: SongRecording | null;
};

/** Cells of the song before the edit that a cell is made of; `null` is a new bar. */
type Origin =
  null | { cell: number; half?: 0 | 1 } | { cells: [number, number] };

type TreeCell = { text: string; marks: Mark[]; origin: Origin };
type WordsLine = {
  type: "words";
  cells: TreeCell[];
  barred: boolean;
  /** Bar lines at the ends of the line. */
  lead: boolean;
  trail: boolean;
  /** The line as it was, while nothing in it changed. */
  same: Line | null;
};
type TreeLine = WordsLine | { type: "other"; line: Line; origins: Origin[] };
type TreeSection = Omit<Section, "lines"> & {
  lines: TreeLine[];
  same: Section | null;
};
type Tree = TreeSection[];

function readTree(doc: SongDoc): Tree {
  const { lines } = songMap(doc);
  return doc.sections.map((section, s) => ({
    label: section.label,
    rhythm: section.rhythm,
    tempo: section.tempo,
    same: section,
    lines: section.lines.map((line, l): TreeLine => {
      const cells = lines[s]?.[l] ?? [];
      if (line.type !== "line") {
        return {
          type: "other",
          line,
          origins: cells.map((cell) => ({ cell: cell.id })),
        };
      }
      return {
        type: "words",
        cells: cells.map((cell) => ({
          ...splitLine(line.items.slice(cell.from, cell.to)),
          origin: { cell: cell.id },
        })),
        barred: line.items.some((item) => item.type === "bar"),
        lead: line.items[0]?.type === "bar",
        trail: line.items.at(-1)?.type === "bar",
        same: line,
      };
    }),
  }));
}

const chordsOf = (cell: TreeCell) =>
  cell.marks.filter((mark) => mark.item.type === "chord");

const cellItemsOf = (cell: TreeCell) => joinLine(cell.text, cell.marks);

function nearestChord(cells: readonly TreeCell[], from: number): Item | null {
  for (let i = from - 1; i >= 0; i--) {
    const chord = chordsOf(cells[i] as TreeCell).at(-1);
    if (chord) {
      return chord.item;
    }
  }
  for (let i = from + 1; i < cells.length; i++) {
    const [chord] = chordsOf(cells[i] as TreeCell);
    if (chord) {
      return chord.item;
    }
  }
  return null;
}

/**
 * A bar exists in the text only through its chord or words, so a bar left with nothing gets the
 * chord that goes on in it.
 */
function keepBars(tree: Tree, timed: (origin: Origin) => boolean) {
  const all: (TreeCell | "tab")[] = [];
  const owners = new Map<TreeCell, WordsLine>();
  for (const line of tree.flatMap((section) => section.lines)) {
    if (line.type === "other") {
      if (line.origins.length > 0) {
        all.push("tab");
      }
    } else {
      for (const cell of line.cells) {
        all.push(cell);
        owners.set(cell, line);
      }
    }
  }
  const cells = all.filter((cell) => cell !== "tab");
  let previous: "chord" | "none" = "none";
  let index = -1;
  for (const cell of all) {
    if (cell === "tab") {
      previous = "none";
      continue;
    }
    index++;
    if (chordsOf(cell).length > 0) {
      previous = "chord";
      continue;
    }
    const line = owners.get(cell);
    const lone = line?.cells.length === 1 && !line.barred;
    if (!line || !timed(cell.origin) || lone) {
      continue;
    }
    if (isBlank(cellItemsOf(cell)) || previous === "none") {
      const chord = nearestChord(cells, index);
      if (chord) {
        cell.marks = [{ pos: 0, item: chord } as Mark, ...cell.marks];
        cell.text ||= " ";
        line.same = null;
        previous = "chord";
      }
    }
  }
}

function writeLine(line: WordsLine): Line {
  if (line.same) {
    return line.same;
  }
  // Without bar lines every chord is a bar: a bar with more or less chords needs them.
  const barred =
    line.barred ||
    (line.cells.length > 1 &&
      line.cells.some((cell) => chordsOf(cell).length !== 1)) ||
    (line.cells.length === 1 && chordsOf(line.cells[0] as TreeCell).length > 1);
  const items: Item[] = [];
  const bar: Item = { type: "bar" };
  const lead = line.lead || (barred && !line.barred);
  if (barred && lead) {
    items.push(bar);
  }
  line.cells.forEach((cell, i) => {
    if (i > 0 && barred) {
      items.push(bar);
    }
    items.push(...cellItemsOf(cell));
  });
  if (barred && (line.trail || lead)) {
    items.push(bar);
  }
  return { type: "line", items };
}

function writeTree(tree: Tree, meta: SongDoc["meta"]) {
  const origins: Origin[] = [];
  const sections = tree.map((section): Section => {
    let same = section.same !== null;
    const lines = section.lines.flatMap((line): Line[] => {
      if (line.type === "other") {
        origins.push(...line.origins);
        return [line.line];
      }
      line.cells = line.cells.filter(
        (cell) => line.same || !isBlank(cellItemsOf(cell)),
      );
      origins.push(...line.cells.map((cell) => cell.origin));
      same &&= line.same !== null;
      return [writeLine(line)];
    });
    return same &&
      section.same &&
      section.same.lines.length === lines.length &&
      lines.every((line, i) => line === section.same?.lines[i]) &&
      section.label === section.same.label &&
      section.rhythm === section.same.rhythm &&
      section.tempo === section.same.tempo
      ? section.same
      : {
          label: section.label,
          rhythm: section.rhythm,
          tempo: section.tempo,
          lines,
        };
  });
  return { doc: { meta, sections }, origins };
}

/** Runs an edit of the written bars and moves the parts and the recording along. */
function restructure(song: Song, change: (tree: Tree) => boolean | void): Song {
  const before = songMap(song.doc);
  const tree = readTree(song.doc);
  if (change(tree) === false) {
    return song;
  }
  const playsOf = (cell: number) => before.cells[cell]?.plays ?? [];
  keepBars(
    tree,
    (origin) =>
      origin === null ||
      ("cell" in origin
        ? playsOf(origin.cell).length > 0
        : origin.cells.some((cell) => playsOf(cell).length > 0)),
  );
  const { doc, origins } = writeTree(tree, song.doc.meta);
  const after = songMap(doc);
  const sources: BarSource[] = Array.from({ length: after.count }, () => null);
  const play = (cell: number, time: number) =>
    playsOf(cell)[time] ?? playsOf(cell).at(-1);
  after.cells.forEach((cell, i) => {
    const origin = origins[i] ?? null;
    cell.plays.forEach((bar, time) => {
      if (!origin) {
        return;
      }
      if ("cells" in origin) {
        const [a, b] = origin.cells.map((from) => play(from, time));
        sources[bar] =
          a !== undefined && b !== undefined
            ? { bars: [a, b] }
            : (a ?? b) === undefined
              ? null
              : { bar: (a ?? b) as number };
        return;
      }
      const from = play(origin.cell, time);
      sources[bar] =
        from === undefined
          ? null
          : {
              bar: from,
              ...(origin.half !== undefined && { half: origin.half }),
            };
    });
  });
  return alignSong({ ...song, doc }, sources, before.count);
}

type Found = { section: TreeSection; line: WordsLine; at: number; l: number };

/** The line and the place of a written bar; `null` for a bar of a tab. */
function find(tree: Tree, id: number): Found | null {
  for (const section of tree) {
    for (const [l, line] of section.lines.entries()) {
      if (line.type !== "words") {
        continue;
      }
      const at = line.cells.findIndex(
        ({ origin }) => origin && "cell" in origin && origin.cell === id,
      );
      if (at >= 0) {
        return { section, line, at, l };
      }
    }
  }
  return null;
}

const isRepeat = (mark: Mark) => mark.item.type === "repeat";

/** The sign of a repeat stays at the end of what it repeats. */
function takeRepeat(cell: TreeCell): Mark[] {
  const taken = cell.marks.filter(isRepeat);
  cell.marks = cell.marks.filter((mark) => !isRepeat(mark));
  return taken;
}

function giveRepeat(cell: TreeCell | undefined, marks: readonly Mark[]) {
  if (cell && marks.length > 0) {
    cell.marks.push(
      ...marks.map((mark) => ({ ...mark, pos: cell.text.length })),
    );
  }
}

const newCell = (chord: Item | null): TreeCell => ({
  text: " ",
  marks: chord ? [{ pos: 0, item: chord } as Mark] : [],
  origin: null,
});

function treeCells(tree: Tree): TreeCell[] {
  return tree.flatMap((section) =>
    section.lines.flatMap((line) => (line.type === "words" ? line.cells : [])),
  );
}

/** A new bar next to a written one, on the chord that sounds there. */
export function insertBar(
  song: Song,
  cell: number,
  side: "before" | "after",
): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    if (!found) {
      return false;
    }
    const { line, at } = found;
    const own = line.cells[at] as TreeCell;
    const cells = treeCells(tree);
    const chord =
      chordsOf(own).at(side === "after" ? -1 : 0)?.item ??
      nearestChord(cells, cells.indexOf(own));
    const made = newCell(chord ?? { type: "chord", chord: "C" });
    if (side === "after") {
      giveRepeat(made, takeRepeat(own));
      line.cells.splice(at + 1, 0, made);
    } else {
      line.cells.splice(at, 0, made);
    }
    line.same = null;
  });
}

/** Bars at the end of the song, in a line of their own. */
export function appendBars(song: Song, count: number, chord?: string): Song {
  return restructure(song, (tree) => {
    const item =
      nearestChord(treeCells(tree), treeCells(tree).length) ??
      ({ type: "chord", chord: chord ?? "C" } as const);
    const section = tree.at(-1) ?? {
      label: null,
      rhythm: null,
      tempo: null,
      same: null,
      lines: [],
    };
    if (tree.length === 0) {
      tree.push(section);
    }
    section.lines.push(barsLine(count, item));
  });
}

const barsLine = (count: number, chord: Item): WordsLine => ({
  type: "words",
  cells: Array.from({ length: count }, () => newCell(chord)),
  barred: true,
  lead: true,
  trail: true,
  same: null,
});

/** Ids of the written bars from one to another, in the order of the song. */
export const cellRange = (a: number, b: number): number[] =>
  Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => Math.min(a, b) + i);

export function deleteBars(song: Song, cells: readonly number[]): Song {
  return restructure(song, (tree) => {
    let done = false;
    for (const id of cells) {
      const found = find(tree, id);
      if (!found) {
        continue;
      }
      done = true;
      const { section, line, at } = found;
      const [gone] = line.cells.splice(at, 1);
      if (gone && at > 0) {
        giveRepeat(line.cells[at - 1], takeRepeat(gone));
      }
      line.same = null;
      if (line.cells.length === 0) {
        section.lines = section.lines.filter((other) => other !== line);
      }
    }
    // A section that lost its last bar goes too.
    if (done) {
      const left = tree.filter(
        ({ lines, same }) => lines.length > 0 || !same?.lines.length,
      );
      tree.splice(0, tree.length, ...left);
    }
    return done;
  });
}

/** The bars once more right after them. */
export function duplicateBars(song: Song, cells: readonly number[]): Song {
  return restructure(song, (tree) => {
    const last = find(tree, cells.at(-1) ?? -1);
    if (!last) {
      return false;
    }
    const copies = cells.flatMap((id) => {
      const found = find(tree, id);
      const cell = found?.line.cells[found.at];
      return cell
        ? [
            {
              ...cell,
              marks: cell.marks.filter((mark) => !isRepeat(mark)),
            },
          ]
        : [];
    });
    giveRepeat(copies.at(-1), takeRepeat(last.line.cells[last.at] as TreeCell));
    last.line.cells.splice(last.at + 1, 0, ...copies);
    last.line.same = null;
  });
}

/** Makes two bars of one, cut at a letter. The music in the parts is cut in half. */
export function splitBar(song: Song, cell: number, pos: number): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    if (!found) {
      return false;
    }
    const { line, at } = found;
    const { text, marks } = line.cells[at] as TreeCell;
    const cut = Math.min(Math.max(pos, 0), text.length);
    const chords = marks.filter((mark) => mark.item.type === "chord");
    // Chords decide when they stand at one letter: the first half keeps the first one.
    const goes = (mark: Mark) =>
      mark.pos > cut ||
      (mark.pos === cut && (cut > 0 || mark !== chords[0])) ||
      isRepeat(mark);
    const left: TreeCell = {
      text: text.slice(0, cut),
      marks: marks.filter((mark) => !goes(mark)),
      origin: { cell, half: 0 },
    };
    const right: TreeCell = {
      text: text.slice(cut),
      marks: marks
        .filter(goes)
        .map((mark) => ({ ...mark, pos: Math.max(0, mark.pos - cut) })),
      origin: { cell, half: 1 },
    };
    line.cells.splice(at, 1, left, right);
    line.same = null;
  });
}

/** Glues a bar to the one after it. */
export function mergeBar(song: Song, cell: number): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    if (!found) {
      return false;
    }
    const { section, line, at, l } = found;
    let next = line.cells[at + 1];
    let from = line;
    if (!next) {
      const below = section.lines
        .slice(l + 1)
        .find((other) => other.type === "words" && other.cells.length > 0);
      if (below?.type !== "words") {
        return false;
      }
      from = below;
      next = below.cells[0] as TreeCell;
    }
    const own = line.cells[at] as TreeCell;
    takeRepeat(own);
    const gap = own.text.trim() && next.text.trim() && from !== line ? " " : "";
    const last = chordsOf(own).at(-1)?.item;
    const [first] = chordsOf(next);
    const marks = next.marks
      .filter(
        (mark) =>
          mark !== first ||
          !last ||
          JSON.stringify(mark.item) !== JSON.stringify(last),
      )
      .map((mark) => ({
        ...mark,
        pos: mark.pos + own.text.length + gap.length,
      }));
    line.cells[at] = {
      text: own.text + gap + next.text,
      marks: [...own.marks, ...marks],
      origin:
        next.origin && "cell" in next.origin
          ? { cells: [cell, next.origin.cell] }
          : own.origin,
    };
    from.cells.splice(from.cells.indexOf(next), 1);
    line.same = null;
    from.same = null;
    if (from.cells.length === 0) {
      section.lines = section.lines.filter((other) => other !== from);
    }
  });
}

/** Drops a whole line with the bars in it. */
export function deleteLine(song: Song, section: number, line: number): Song {
  return restructure(song, (tree) => {
    if (!tree[section]?.lines[line]) {
      return false;
    }
    tree[section].lines.splice(line, 1);
  });
}

/** Starts a line of the text with this bar. */
export function breakLine(song: Song, cell: number): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    if (!found || found.at === 0) {
      return false;
    }
    const { section, line, at, l } = found;
    const cells = line.cells.splice(at);
    line.same = null;
    section.lines.splice(l + 1, 0, { ...line, cells, same: null });
  });
}

/** Puts the line of this bar after the line above it. */
export function joinLines(song: Song, cell: number): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    const above = found && found.section.lines[found.l - 1];
    if (!found || above?.type !== "words") {
      return false;
    }
    const { section, line } = found;
    if (line.cells.length === 0 || above.cells.length === 0) {
      return false;
    }
    above.barred ||= line.barred;
    above.lead ||= line.lead;
    above.trail = line.trail || above.trail;
    above.cells.push(...line.cells);
    above.same = null;
    section.lines = section.lines.filter((other) => other !== line);
  });
}

/** Moves the bar line at the start of a bar over whole words, `-1` back and `1` forward. */
export function moveBarLine(song: Song, cell: number, by: -1 | 1): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    if (!found || found.at === 0) {
      return false;
    }
    const { line, at } = found;
    const left = line.cells[at - 1] as TreeCell;
    const right = line.cells[at] as TreeCell;
    const text = left.text + right.text;
    const edge = left.text.length;
    const words = [...text.matchAll(/\S+\s*/g)].map(({ index }) => index);
    const target =
      by < 0
        ? words.findLast((index) => index < edge)
        : (words.find((index) => index > edge) ?? text.length);
    if (target === undefined || target === edge) {
      return false;
    }
    setEdge(left, right, target);
    line.same = null;
  });
}

/** Moves the bar line at the start of a bar to a letter of the bar before or of this one. */
export function dragBarLine(
  song: Song,
  cell: number,
  to: { cell: number; pos: number },
): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    if (
      !found ||
      found.at === 0 ||
      (to.cell !== cell && to.cell !== cell - 1)
    ) {
      return false;
    }
    const left = found.line.cells[found.at - 1] as TreeCell;
    const right = found.line.cells[found.at] as TreeCell;
    setEdge(left, right, to.cell === cell ? left.text.length + to.pos : to.pos);
    found.line.same = null;
  });
}

/** Words go over the bar line; a chord goes along only with the letter it stands on. */
function setEdge(left: TreeCell, right: TreeCell, target: number) {
  const edge = left.text.length;
  const text = left.text + right.text;
  const marks = [
    ...left.marks.map((mark) => ({ mark, pos: mark.pos, own: left })),
    ...right.marks.map((mark) => ({ mark, pos: mark.pos + edge, own: right })),
  ];
  const [firstRight] = chordsOf(right);
  const [firstLeft] = chordsOf(left);
  left.text = text.slice(0, target);
  right.text = text.slice(target);
  const goesRight = ({ mark, pos }: (typeof marks)[number]) =>
    // The chord a bar starts with is its harmony: it stays, whatever word is under it.
    mark === firstRight || (mark !== firstLeft && pos >= target);
  left.marks = marks
    .filter((entry) => !goesRight(entry))
    .map(({ mark, pos }) => ({ ...mark, pos: Math.min(pos, target) }));
  right.marks = marks.filter(goesRight).map(({ mark, pos }) => ({
    ...mark,
    // A chord on the bar line stays on it.
    pos: mark === firstRight && pos === edge ? 0 : Math.max(0, pos - target),
  }));
}

/** How many times the line of a bar is played. */
export function setRepeat(song: Song, cell: number, times: number): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    if (!found) {
      return false;
    }
    const { line } = found;
    for (const other of line.cells) {
      takeRepeat(other);
    }
    if (times > 1) {
      giveRepeat(line.cells.at(-1), [
        { pos: 0, item: { type: "repeat", times } },
      ]);
    }
    line.same = null;
  });
}

export function repeatOf(song: Song, cell: number): number {
  const place = songMap(song.doc).cells[cell];
  const line = place && song.doc.sections[place.section]?.lines[place.line];
  const repeat =
    line?.type === "line"
      ? line.items.find((item) => item.type === "repeat")
      : undefined;
  return repeat?.type === "repeat" ? repeat.times : 1;
}

// Sections

export function updateSection(
  song: Song,
  index: number,
  patch: Partial<Pick<Section, "label" | "rhythm" | "tempo">>,
): Song {
  return {
    ...song,
    doc: {
      ...song.doc,
      sections: song.doc.sections.map((section, i) =>
        i === index ? { ...section, ...patch } : section,
      ),
    },
  };
}

export function duplicateSection(song: Song, index: number): Song {
  return restructure(song, (tree) => {
    const section = tree[index];
    if (!section) {
      return false;
    }
    // Every line gets its own cells: an edit of one copy must not reach the other.
    tree.splice(index + 1, 0, {
      ...section,
      lines: section.lines.map((line) =>
        line.type === "words"
          ? { ...line, cells: line.cells.map((cell) => ({ ...cell })) }
          : line,
      ),
    });
  });
}

export function moveSection(song: Song, index: number, to: number): Song {
  return restructure(song, (tree) => {
    if (to < 0 || to >= tree.length || to === index) {
      return false;
    }
    const [section] = tree.splice(index, 1);
    if (section) {
      tree.splice(to, 0, section);
    }
  });
}

export function deleteSection(song: Song, index: number): Song {
  return restructure(song, (tree) => {
    tree.splice(index, 1);
  });
}

export function addSection(song: Song, label: string, bars = 4): Song {
  return restructure(song, (tree) => {
    const cells = treeCells(tree);
    const chord = nearestChord(cells, cells.length) ?? {
      type: "chord",
      chord: "C",
    };
    tree.push({
      label,
      rhythm: null,
      tempo: null,
      same: null,
      lines: [barsLine(bars, chord)],
    });
  });
}

/** Sections written elsewhere, put after one of the song; `-1` puts them at its start. */
export function insertSections(
  song: Song,
  after: number,
  sections: readonly Section[],
): Song {
  return restructure(song, (tree) => {
    const added = readTree({ meta: {}, sections: [...sections] });
    for (const line of added.flatMap((section) => section.lines)) {
      if (line.type === "words") {
        line.cells = line.cells.map((cell) => ({ ...cell, origin: null }));
      } else {
        line.origins = line.origins.map(() => null);
      }
    }
    tree.splice(after + 1, 0, ...added);
  });
}

/** Starts a section with this bar; the lines after it go along. */
export function splitSection(song: Song, cell: number, label: string): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    if (!found) {
      return false;
    }
    const { section, line, at, l } = found;
    const rest = section.lines.splice(l + (at > 0 ? 1 : 0));
    if (at > 0) {
      rest.unshift({ ...line, cells: line.cells.splice(at), same: null });
      line.same = null;
    }
    if (section.lines.length === 0 && !section.label) {
      section.label = label;
      section.lines = rest;
      section.same = null;
      return;
    }
    tree.splice(tree.indexOf(section) + 1, 0, {
      label,
      rhythm: null,
      tempo: null,
      same: null,
      lines: rest,
    });
  });
}

/** Gives the bars of a section to the one before it. */
export function mergeSection(song: Song, index: number): Song {
  return restructure(song, (tree) => {
    const section = tree[index];
    const above = tree[index - 1];
    if (!section || !above) {
      return false;
    }
    above.lines.push(...section.lines);
    above.same = null;
    tree.splice(index, 1);
  });
}

// Chords and words of one bar

export type ChordAt = { cell: number; mark: number };

/** Text of a bar and the signs over it, as the editor shows and points at them. */
export function readCell(song: Song, id: number) {
  const cell = songMap(song.doc).cells[id];
  const line = cell && song.doc.sections[cell.section]?.lines[cell.line];
  return line?.type === "line"
    ? splitLine(line.items.slice(cell?.from, cell?.to))
    : { text: "", marks: [] };
}

/**
 * Puts a chord over a letter. In a song without bar lines and parts every chord is a bar of its
 * own; elsewhere it shares its bar with the chords there, and nothing after it moves.
 */
export function putChord(
  song: Song,
  id: number,
  pos: number,
  chord: string,
): Song {
  const loose = song.parts.length === 0 && !song.recording;
  return restructure(song, (tree) => {
    const found = find(tree, id);
    if (!found) {
      return false;
    }
    const { line, at } = found;
    const cell = line.cells[at] as TreeCell;
    const mark: Mark = { pos, item: { type: "chord", chord } };
    const same = cell.marks.find(
      (other) => other.item.type === "chord" && other.pos === pos,
    );
    line.same = null;
    if (same) {
      cell.marks = cell.marks.map((other) => (other === same ? mark : other));
      return;
    }
    const own = chordsOf(cell);
    if (!line.barred && loose && own.length > 0) {
      const before = pos < (own[0]?.pos ?? 0);
      const edge = before ? (own[0]?.pos ?? 0) : pos;
      const left: TreeCell = {
        text: cell.text.slice(0, edge),
        marks: before ? [mark] : cell.marks.filter((other) => other.pos <= pos),
        origin: before ? null : cell.origin,
      };
      const right: TreeCell = {
        text: cell.text.slice(edge),
        marks: before
          ? cell.marks.map((other) => ({ ...other, pos: other.pos - edge }))
          : [
              { ...mark, pos: 0 },
              ...cell.marks
                .filter((other) => other.pos > pos)
                .map((other) => ({ ...other, pos: other.pos - edge })),
            ],
        origin: before ? cell.origin : null,
      };
      line.cells.splice(at, 1, left, right);
      return;
    }
    cell.marks.push(mark);
  });
}

export function replaceChord(
  song: Song,
  { cell, mark }: ChordAt,
  chord: string,
): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    const own = found?.line.cells[found.at];
    if (!found || !own?.marks[mark]) {
      return false;
    }
    own.marks = own.marks.map((other, i) =>
      i === mark ? { ...other, item: { type: "chord", chord } } : other,
    );
    found.line.same = null;
  });
}

export function removeMark(song: Song, { cell, mark }: ChordAt): Song {
  return restructure(song, (tree) => {
    const found = find(tree, cell);
    const own = found?.line.cells[found.at];
    if (!found || !own?.marks[mark]) {
      return false;
    }
    own.marks = own.marks.filter((_, i) => i !== mark);
    found.line.same = null;
  });
}

/** Moves a chord to another letter, in its bar or in another one. */
export function moveChord(
  song: Song,
  from: ChordAt,
  to: { cell: number; pos: number },
): Song {
  return restructure(song, (tree) => {
    const source = find(tree, from.cell);
    const target = find(tree, to.cell);
    const own = source?.line.cells[source.at];
    const goal = target?.line.cells[target.at];
    const mark = own?.marks[from.mark];
    if (!source || !target || !own || !goal || !mark) {
      return false;
    }
    own.marks = own.marks.filter((other) => other !== mark);
    goal.marks = [...goal.marks, { ...mark, pos: to.pos }].sort(
      (a, b) => a.pos - b.pos,
    );
    source.line.same = null;
    target.line.same = null;
  });
}

/** New words of a bar. The chords stay over the letters that did not change. */
export function setWords(song: Song, id: number, text: string): Song {
  return restructure(song, (tree) => {
    const found = find(tree, id);
    const cell = found?.line.cells[found.at];
    if (!found || !cell || cell.text === text) {
      return false;
    }
    // A bar keeps the space before its bar line, or the words of two bars would stick.
    const spaced =
      /\s$/.test(cell.text) && text !== "" && !/\s$/.test(text)
        ? `${text} `
        : text;
    cell.marks = cell.marks.map((mark) => ({
      ...mark,
      pos: movedPos(cell.text, spaced, mark.pos),
    }));
    cell.text = spaced;
    found.line.same = null;
  });
}

/** Where a letter is after an edit: the changed middle is found by its unchanged ends. */
export function movedPos(before: string, after: string, pos: number): number {
  const limit = Math.min(before.length, after.length);
  let head = 0;
  while (head < limit && before[head] === after[head]) {
    head++;
  }
  let tail = 0;
  while (
    tail < limit - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++;
  }
  if (pos <= head) {
    return pos;
  }
  if (pos >= before.length - tail) {
    return pos + after.length - before.length;
  }
  // Inside of the changed words: the same share of them.
  const share = (pos - head) / (before.length - tail - head);
  const at = head + Math.round(share * (after.length - tail - head));
  // Better at the start of a word than in the middle of it.
  const start = after.lastIndexOf(" ", at) + 1;
  return start > head ? start : at;
}

/** Replaces a tab written in the song itself. A bar more or less in it moves what comes after. */
export function setTab(
  song: Song,
  section: number,
  line: number,
  source: string[],
  block: TabBlock,
): Song {
  return restructure(song, (tree) => {
    const lines = tree[section]?.lines;
    const old = lines?.[line];
    if (!lines || old?.type !== "other") {
      return false;
    }
    lines[line] = {
      type: "other",
      line: { type: "alphatex", source, block },
      origins:
        tabQuarters(block) > 0
          ? block.bars.map((_, bar) => old.origins[bar] ?? null)
          : [],
    };
  });
}
