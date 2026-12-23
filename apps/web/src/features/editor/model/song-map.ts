import {
  type Item,
  type SongDoc,
  tabQuarters,
  timeline,
} from "@chordtune/chord-sheet";

/** A bar as it is written in the song. A repeated phrase is written once and plays many times. */
export type Cell = {
  id: number;
  section: number;
  line: number;
  /** Items of the line, without the bar lines around them; `from === to` for a bar of a tab. */
  from: number;
  to: number;
  /** Bar of the tab written in the song itself. */
  tabBar: number | null;
  /** Bars of the song where it sounds; none for words nobody plays to. */
  plays: number[];
};

export type SongMap = {
  cells: Cell[];
  /** Cells by section and line. */
  lines: Cell[][][];
  /** Bars of the song, repeats included. */
  count: number;
  /** The written bar that sounds in every bar of the song. */
  cellAt: (number | undefined)[];
};

/** Whether a stretch of a line is something to show: a chord, a sign or a word. */
export const isBlank = (items: readonly Item[]) =>
  items.every((item) => item.type === "text" && !item.text.trim());

/** The stretches of a line that are its bars. Without `|` every chord starts one. */
export function lineStretches(
  items: readonly Item[],
): { from: number; to: number }[] {
  const edges: number[] = [];
  const barred = items.some((item) => item.type === "bar");
  if (barred) {
    let from = 0;
    const result: { from: number; to: number }[] = [];
    [...items, { type: "bar" } as Item].forEach((item, index) => {
      if (item.type === "bar") {
        if (!isBlank(items.slice(from, index))) {
          result.push({ from, to: index });
        }
        from = index + 1;
      }
    });
    return result;
  }
  items.forEach((item, index) => {
    if (item.type === "chord") {
      edges.push(index);
    }
  });
  // Words and signs before the first chord belong to its bar.
  return (edges.length > 0 ? edges : [0]).map((from, i) => ({
    from: i === 0 ? 0 : from,
    to: edges[i + 1] ?? items.length,
  }));
}

const maps = new WeakMap<SongDoc, SongMap>();

const EPSILON = 1e-6;

/** Where every written bar is in the song. Follows `timeline`, which gives bars their time. */
export function songMap(doc: SongDoc): SongMap {
  const known = maps.get(doc);
  if (known) {
    return known;
  }
  const events = timeline(doc, []);
  const starts = new Map<string, number[]>();
  for (const event of events) {
    const key =
      event.kind === "chord"
        ? `${event.section}:${event.line}:${event.item}`
        : `${event.section}:${event.line}`;
    const list = starts.get(key);
    if (list) {
      list.push(event.start);
    } else {
      starts.set(key, [event.start]);
    }
  }
  const last = events.at(-1);
  const count = last ? Math.ceil(last.start + last.length - EPSILON) : 0;

  const cells: Cell[] = [];
  /** The bar before, which a bar with words alone goes on from. */
  let before: Cell | null = null;
  const lines = doc.sections.map((section, sectionIndex) =>
    section.lines.map((line, lineIndex): Cell[] => {
      const place = { section: sectionIndex, line: lineIndex };
      const add = (cell: Omit<Cell, "id" | "section" | "line">): Cell => {
        const made = { ...place, ...cell, id: cells.length };
        cells.push(made);
        return made;
      };
      if (line.type === "tab") {
        return [];
      }
      if (line.type === "alphatex") {
        const start = starts.get(`${sectionIndex}:${lineIndex}`)?.[0];
        if (start === undefined || tabQuarters(line.block) === 0) {
          return [];
        }
        before = null;
        const { bars, playOrder } = line.block;
        return bars.map((_, index) =>
          add({
            from: 0,
            to: 0,
            tabBar: index,
            plays: playOrder.flatMap((bar, i) =>
              bar === index ? [Math.round(start) + i] : [],
            ),
          }),
        );
      }
      const barred = line.items.some((item) => item.type === "bar");
      return lineStretches(line.items).map(({ from, to }) => {
        const items = line.items.slice(from, to);
        const chord = items.findIndex((item) => item.type === "chord");
        let plays: number[] = [];
        if (chord >= 0) {
          plays = (
            starts.get(`${sectionIndex}:${lineIndex}:${from + chord}`) ?? []
          ).map((start) => Math.floor(start + EPSILON));
        } else if (
          barred &&
          before &&
          items.some((item) => item.type === "text" && item.text.trim())
        ) {
          const sameLine =
            before.section === sectionIndex && before.line === lineIndex;
          const repeated = line.items
            .slice(before.from, from)
            .some((item) => item.type === "repeat");
          plays = (
            sameLine && !repeated ? before.plays : before.plays.slice(-1)
          ).map((bar) => bar + 1);
        }
        const cell = add({ from, to, tabBar: null, plays });
        if (plays.length > 0) {
          before = cell;
        }
        return cell;
      });
    }),
  );
  const cellAt: (number | undefined)[] = Array.from({ length: count });
  for (const cell of cells) {
    for (const bar of cell.plays) {
      cellAt[bar] = cell.id;
    }
  }
  const map = { cells, lines, count, cellAt };
  maps.set(doc, map);
  return map;
}

export function cellItems(doc: SongDoc, cell: Cell): Item[] {
  const line = doc.sections[cell.section]?.lines[cell.line];
  return line?.type === "line" ? line.items.slice(cell.from, cell.to) : [];
}

/** Chords of every bar of the song with their place in it, 0–1, for showing above a part. */
export function barChords(doc: SongDoc): { at: number; chord: string }[][] {
  const { count } = songMap(doc);
  const result: { at: number; chord: string }[][] = Array.from(
    { length: count },
    () => [],
  );
  let last = "";
  for (const event of timeline(doc, [])) {
    if (event.kind !== "chord") {
      last = "";
      continue;
    }
    const bar = Math.floor(event.start + EPSILON);
    const list = result[bar];
    if (list && (event.chord !== last || list.length > 0)) {
      list.push({ at: event.start - bar, chord: event.chord });
    }
    last = event.chord;
  }
  return result;
}
