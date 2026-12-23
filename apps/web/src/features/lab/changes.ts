import type { ChordEvent, Shape, TimelineEvent } from "@chordtune/chord-sheet";

import { chordTouches, type Finger, FINGERS, type Touch } from "./fingers";

/** A chord for as long as it is held, however many times it is written. */
export type ChordSpan = { chord: string; start: number; end: number };

export function chordSpans(events: readonly TimelineEvent[]): ChordSpan[] {
  const spans: ChordSpan[] = [];
  const chords = events.filter(
    (event): event is ChordEvent => event.kind === "chord",
  );
  for (const { chord, start, length } of chords) {
    const last = spans.at(-1);
    if (last?.chord === chord && Math.abs(last.end - start) < 1e-6) {
      last.end = start + length;
    } else {
      spans.push({ chord, start, end: start + length });
    }
  }
  return spans;
}

/** What one finger does between two chords. */
export type Move = {
  finger: Finger;
  kind: "stay" | "slide" | "move" | "land" | "lift";
  from: Touch | null;
  to: Touch | null;
};

export function movesOf(from: Shape, to: Shape): Move[] {
  const before = chordTouches(from);
  const after = chordTouches(to);
  return FINGERS.flatMap((finger): Move[] => {
    const a = before.find((touch) => touch.finger === finger) ?? null;
    const b = after.find((touch) => touch.finger === finger) ?? null;
    if (!a && !b) {
      return [];
    }
    const kind =
      a && b
        ? a.string === b.string && a.until === b.until
          ? a.fret === b.fret
            ? "stay"
            : "slide"
          : "move"
        : b
          ? "land"
          : "lift";
    return [{ finger, kind, from: a, to: b }];
  });
}

const COST: Record<Move["kind"], number> = {
  stay: -0.5,
  slide: 0.6,
  move: 1,
  land: 0.8,
  lift: 0.1,
};

/** How hard the hand has to work, about 0 for one finger and 6 for a jump into a barre. */
export function moveCost(moves: readonly Move[]): number {
  return moves.reduce((sum, { kind, from, to }) => {
    const way =
      from && to
        ? Math.abs(from.fret - to.fret) * 0.3 +
          Math.abs(from.string - to.string) * 0.2
        : 0;
    const barre = to && to.string - to.until > 1 && kind !== "stay" ? 1.6 : 0;
    return sum + COST[kind] + way + barre;
  }, 0);
}

export type HardChange = {
  from: string;
  to: string;
  /** Where the second chord comes in, the first time. */
  at: number;
  /** Bars to play over and over: up to one before the change and one after. */
  loop: { from: number; to: number };
  times: number;
  moves: Move[];
  cost: number;
};

/** The changes of the song worth practising, hardest first. Often played ones weigh more. */
export function hardChanges(
  spans: readonly ChordSpan[],
  shapeOf: (chord: string) => Shape | null,
  limit = 4,
): HardChange[] {
  const found = new Map<string, HardChange>();
  spans.forEach((to, index) => {
    const from = spans[index - 1];
    const a = from && shapeOf(from.chord);
    const b = shapeOf(to.chord);
    if (!from || !a || !b || Math.abs(from.end - to.start) > 1e-6) {
      return;
    }
    const key = `${from.chord} ${to.chord}`;
    const known = found.get(key);
    if (known) {
      known.times++;
      return;
    }
    const moves = movesOf(a, b);
    found.set(key, {
      from: from.chord,
      to: to.chord,
      at: to.start,
      loop: {
        from: Math.max(from.start, to.start - 1),
        to: Math.min(to.end, to.start + 1),
      },
      times: 1,
      moves,
      cost: moveCost(moves),
    });
  });
  return [...found.values()]
    .filter(({ cost }) => cost > 0)
    .sort(
      (a, b) =>
        b.cost + Math.log2(b.times) * 0.3 - (a.cost + Math.log2(a.times) * 0.3),
    )
    .slice(0, limit);
}
