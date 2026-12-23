import {
  barBeats,
  barQuarters,
  type Item,
  type Rhythm,
  type SongDoc,
  type TabBar,
  type TabBlock,
  tabQuarters,
  timeline,
  type TimelineEvent,
} from "@chordtune/chord-sheet";

/** A stretch of song time, in bars from its start. */
export type Span = { start: number; end: number };

/** Words with the chord that lands on their first letter, if any. */
export type Piece = { chord: string | null; text: string };

/**
 * One bar of the song on the page. A repeated phrase is written once and played several times,
 * so a cell can have several spans; words before the first chord of a line have none.
 */
export type Cell = {
  id: number;
  spans: Span[];
  pieces: Piece[];
  /** The bar of the tab written in the song itself. */
  tab: { block: TabBlock; bar: TabBar } | null;
  /** «×2» after the last bar of a repeated phrase. */
  times: number | null;
  /** Its last word goes on in the next bar: a row must not end between them. */
  glued: boolean;
};

export type Row =
  /** Lyrics with chords, by bars. */
  | { kind: "bars"; cells: Cell[] }
  /** Bars without a word: an intro or a solo. */
  | { kind: "chords"; cells: Cell[] }
  | { kind: "tab"; cells: Cell[] }
  /** Words nobody plays a chord to; they take no time. */
  | { kind: "words"; text: string }
  | { kind: "ascii"; lines: string[] };

export type Block = {
  /** Index in the document. */
  section: number;
  label: string | null;
  rhythm: string | null;
  tempo: number | null;
  rows: Row[];
  /** What the section takes in the song; `null` when nothing in it is played. */
  span: Span | null;
};

export type Sheet = {
  blocks: Block[];
  cells: Cell[];
  bars: number;
};

const EPS = 1e-6;

type Group = { item: Item; index: number }[];

function groupsOf(items: readonly Item[]): Group[] {
  const groups: Group[] = [[]];
  items.forEach((item, index) => {
    if (item.type === "bar") {
      groups.push([]);
    } else {
      groups.at(-1)?.push({ item, index });
    }
  });
  return groups;
}

/**
 * A chord inside a word takes the whole word with it, so a line never breaks a word. Where a
 * chord stands over the head of the word too, both bars stay as they are and are glued.
 */
function keepWords(cells: { pieces: Piece[]; glued: boolean }[]) {
  for (let i = cells.length - 2; i >= 0; i--) {
    const from = cells[i]?.pieces.findLast(({ text }) => text !== "");
    // A bar in the middle of a long word may have given its letters away already.
    const next = cells.findIndex(
      ({ pieces }, at) => at > i && pieces.some(({ text }) => text !== ""),
    );
    const to = cells[next]?.pieces;
    if (
      !from ||
      !to ||
      !/\S$/.test(from.text) ||
      !/^\S/.test(to.find(({ text }) => text !== "")?.text ?? "")
    ) {
      continue;
    }
    const at = from.text.search(/\S+$/);
    const crossed = [
      ...(cells[i]?.pieces.slice(cells[i].pieces.indexOf(from) + 1) ?? []),
      ...cells.slice(i + 1, next).flatMap(({ pieces }) => pieces),
    ].some(({ chord }) => chord);
    // A line that has only this word before the chord keeps its first chord over it.
    if ((at === 0 && from.chord) || crossed) {
      for (const cell of cells.slice(i, next)) {
        cell.glued = true;
      }
      continue;
    }
    const head = from.text.slice(at);
    from.text = from.text.slice(0, at);
    to.unshift({ chord: null, text: head });
  }
}

/** Bars that go to the next row only together. */
export function gluedGroups<T>(
  cells: readonly T[],
  isGlued: (cell: T) => boolean,
): T[][] {
  const groups: T[][] = [];
  let open = false;
  for (const cell of cells) {
    if (open) {
      groups.at(-1)?.push(cell);
    } else {
      groups.push([cell]);
    }
    open = isGlued(cell);
  }
  return groups;
}

type Place = { events: Map<string, Span[]> };

function placeOf(events: readonly TimelineEvent[]): Place {
  const places = new Map<string, Span[]>();
  for (const event of events) {
    const key =
      event.kind === "chord"
        ? `${event.section}:${event.line}:${event.item}`
        : `${event.section}:${event.line}`;
    const span = { start: event.start, end: event.start + event.length };
    const list = places.get(key);
    if (list) {
      list.push(span);
    } else {
      places.set(key, [span]);
    }
  }
  return { events: places };
}

/** The song laid out for reading and playing: every bar knows when it sounds. */
export function songSheet(doc: SongDoc, rhythms: readonly Rhythm[]): Sheet {
  const events = timeline(doc, rhythms);
  const { events: places } = placeOf(events);
  const cells: Cell[] = [];
  const add = (cell: Omit<Cell, "id">): Cell => {
    const made = { ...cell, id: cells.length };
    cells.push(made);
    return made;
  };

  const blocks = doc.sections.map((section, sectionIndex): Block => {
    const rows: Row[] = [];
    section.lines.forEach((line, lineIndex) => {
      if (line.type === "tab") {
        rows.push({ kind: "ascii", lines: line.lines });
        return;
      }
      if (line.type === "alphatex") {
        const at = places.get(`${sectionIndex}:${lineIndex}`)?.[0]?.start;
        if (at !== undefined) {
          rows.push({ kind: "tab", cells: tabCells(line.block, at).map(add) });
        }
        return;
      }
      const row = lineRow(line.items, (item) =>
        places.get(`${sectionIndex}:${lineIndex}:${item}`),
      );
      if (row) {
        rows.push("cells" in row ? { ...row, cells: row.cells.map(add) } : row);
      }
    });
    const mine = events.filter((event) => event.section === sectionIndex);
    const first = mine[0];
    const last = mine.at(-1);
    return {
      section: sectionIndex,
      label: section.label,
      rhythm: section.rhythm,
      tempo: section.tempo,
      rows,
      span:
        first && last
          ? { start: first.start, end: last.start + last.length }
          : null,
    };
  });

  const last = events.at(-1);
  return {
    blocks: blocks.filter((block) => block.rows.length > 0 || block.label),
    cells,
    bars: last ? last.start + last.length : 0,
  };
}

function tabCells(block: TabBlock, start: number): Omit<Cell, "id">[] {
  const length = barQuarters(block.time);
  const spans = new Map<number, Span[]>();
  let at = start;
  for (const index of block.playOrder) {
    const bar = block.bars[index];
    const quarters = bar?.beats.reduce((sum, beat) => sum + beat.quarters, 0);
    const end = at + (quarters ?? 0) / length;
    spans.set(index, [...(spans.get(index) ?? []), { start: at, end }]);
    at = end;
  }
  return block.bars.map((bar, index) => ({
    spans: spans.get(index) ?? [],
    pieces: [],
    tab: { block, bar },
    times: bar.repeatClose,
    glued: false,
  }));
}

type Draft = Omit<Cell, "id">;

function lineRow(
  items: readonly Item[],
  spansOf: (item: number) => Span[] | undefined,
):
  | { kind: "bars" | "chords"; cells: Draft[] }
  | Extract<Row, { kind: "words" }>
  | null {
  const words = items.some((item) => item.type === "text" && item.text.trim());
  const drafts: Draft[] = [];
  const barred = items.some((item) => item.type === "bar");

  const open = (spans: Span[] = []): Draft => {
    const draft: Draft = {
      spans,
      pieces: [],
      tab: null,
      times: null,
      glued: false,
    };
    drafts.push(draft);
    return draft;
  };
  for (const group of groupsOf(items)) {
    let cell: Draft | null = null;
    const chords = group.filter(({ item }) => item.type === "chord");
    if (barred) {
      const text = group.some(
        ({ item }) => item.type === "text" && item.text.trim(),
      );
      if (chords.length > 0) {
        const first = spansOf(chords[0]?.index ?? -1) ?? [];
        const last = spansOf(chords.at(-1)?.index ?? -1) ?? [];
        cell = open(
          first.map(({ start }, pass) => ({
            start,
            // A chord held over the next bars belongs to this one only for its own length.
            end: start + Math.min(1, (last[pass]?.end ?? start) - start),
          })),
        );
      } else if (text) {
        // Only words: the chord of the bar before rings on.
        cell = open(
          drafts.at(-1)?.spans.map(({ end }) => ({ start: end, end: end + 1 })),
        );
      }
    }
    for (const { item, index } of group) {
      if (item.type === "chord") {
        if (!barred) {
          cell = open(spansOf(index));
        }
        cell?.pieces.push({ chord: item.chord, text: "" });
      } else if (item.type === "text") {
        cell ??= item.text.trim() || !words ? open() : null;
        const piece = cell?.pieces.at(-1);
        if (piece) {
          piece.text += item.text;
        } else if (item.text.trim() || !barred) {
          cell?.pieces.push({ chord: null, text: item.text.trimStart() });
        }
      } else if (item.type === "repeat") {
        const target = cell ?? drafts.at(-1);
        if (target) {
          target.times = item.times;
        }
      }
    }
  }

  const cells = drafts.filter(
    (draft) =>
      draft.spans.length > 0 || draft.pieces.some(({ text }) => text.trim()),
  );
  if (!cells.some((cell) => cell.pieces.some((piece) => piece.chord))) {
    const text = cells
      .flatMap((cell) => cell.pieces.map((piece) => piece.text))
      .join("")
      .trim();
    // Held bars of a line without a single chord still take their time.
    return cells.some((cell) => cell.spans.length > 0)
      ? { kind: "bars", cells }
      : text
        ? { kind: "words", text }
        : null;
  }
  if (!words) {
    for (const cell of cells) {
      for (const piece of cell.pieces) {
        piece.text = "";
      }
    }
    return { kind: "chords", cells };
  }
  keepWords(cells);
  return { kind: "bars", cells };
}

/** The cell that sounds at `bar`, and how far into it the song is. */
export type Spot = { cell: number; part: number; span: Span };

export type SpotFinder = (bar: number) => Spot | null;

export function spotFinder(sheet: Sheet): SpotFinder {
  const spots = sheet.cells
    .flatMap((cell) => cell.spans.map((span) => ({ cell: cell.id, span })))
    .sort((a, b) => a.span.start - b.span.start);
  return (bar) => {
    let lo = 0;
    let hi = spots.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((spots[mid]?.span.start ?? 0) <= bar + EPS) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    const spot = spots[lo - 1];
    if (!spot) {
      return null;
    }
    const { start, end } = spot.span;
    return {
      ...spot,
      part: Math.min(
        1,
        Math.max(0, (bar - start) / Math.max(EPS, end - start)),
      ),
    };
  };
}

/** Where a tap on a cell leads: the pass nearest to the present place. */
export function nearestStart(cell: Cell, bar: number): number | null {
  let best: number | null = null;
  for (const { start } of cell.spans) {
    if (best === null || Math.abs(start - bar) < Math.abs(best - bar)) {
      best = start;
    }
  }
  return best;
}

/** Points where song bars and another measure of time meet; straight lines between them. */
export type Scale = { bars: number[]; values: number[] };

/** Song bars against quarter notes, the way the follower counts. */
export function beatScale(
  events: readonly TimelineEvent[],
  rhythms: readonly Rhythm[],
): Scale {
  const bars = [0];
  const values = [0];
  let beat = 0;
  for (const event of events) {
    const rhythm =
      event.kind === "chord"
        ? rhythms.find(({ key }) => key === event.rhythm)
        : null;
    beat +=
      event.kind === "tab"
        ? tabQuarters(event.block)
        : event.length * (rhythm ? barBeats(rhythm.time) : 4);
    bars.push(event.start + event.length);
    values.push(beat);
  }
  return { bars, values };
}

function interpolate(from: number[], to: number[], value: number): number {
  let i = 1;
  while (i < from.length - 1 && (from[i] ?? 0) <= value) {
    i++;
  }
  const a = from[i - 1] ?? 0;
  const b = from[i] ?? a;
  const x = to[i - 1] ?? 0;
  const y = to[i] ?? x;
  return b > a
    ? x + Math.min(1, Math.max(0, (value - a) / (b - a))) * (y - x)
    : x;
}

export const toBars = (scale: Scale, value: number) =>
  interpolate(scale.values, scale.bars, value);
export const fromBars = (scale: Scale, bar: number) =>
  interpolate(scale.bars, scale.values, bar);
