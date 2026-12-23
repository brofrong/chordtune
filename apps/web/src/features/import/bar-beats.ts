import type { TabBeat, TabDuration, TabNote } from "@chordtune/chord-sheet";

/** Ticks of a quarter note; every duration a part can write is a whole number of them. */
export const QUARTER = 960;

type Shape = {
  ticks: number;
  duration: TabDuration;
  dotted: boolean;
  tuplet: number | null;
};

const DURATIONS: readonly TabDuration[] = [1, 2, 4, 8, 16, 32];
const TUPLETS = [
  { tuplet: null, ratio: 1 },
  { tuplet: 3, ratio: 2 / 3 },
  { tuplet: 5, ratio: 4 / 5 },
] as const;

/** Every length a part can write, plain ones before tuplets, longest first. */
const SHAPES: readonly Shape[] = TUPLETS.flatMap(({ tuplet, ratio }) =>
  DURATIONS.flatMap((duration) =>
    (tuplet === null ? [true, false] : [false]).map((dotted) => ({
      ticks: ((QUARTER * 4) / duration) * (dotted ? 1.5 : 1) * ratio,
      duration,
      dotted,
      tuplet,
    })),
  ),
);
const STRAIGHT = SHAPES.filter((shape) => shape.tuplet === null);
const TRIPLETS = SHAPES.filter((shape) => shape.tuplet !== 5).sort(
  (a, b) => b.ticks - a.ticks,
);

/** The finest steps that notes without an exact place are moved to. */
const STRAIGHT_STEP = QUARTER / 8;
const TRIPLET_STEP = QUARTER / 12;

/** Notes that start together, in ticks from the start of the bar. */
export type Onset = {
  start: number;
  end: number;
  notes: TabNote[];
  text?: string | null;
  syllable?: string | null;
  palmMute?: boolean;
  letRing?: boolean;
};

export const shapeOf = (ticks: number): Shape | undefined =>
  SHAPES.find((shape) => Math.abs(shape.ticks - ticks) < 0.5);

const beat = (shape: Shape, from?: Partial<TabBeat>): TabBeat => ({
  quarters: shape.ticks / QUARTER,
  duration: shape.duration,
  dotted: shape.dotted,
  tuplet: shape.tuplet,
  notes: [],
  text: null,
  syllable: null,
  palmMute: false,
  letRing: false,
  ...from,
});

/** Where an onset may stand in its quarter: on 32nds or on triplets, whichever is nearer. */
function snapped(onsets: readonly Onset[], barTicks: number): Set<number> {
  const quarters = new Map<number, number[]>();
  for (const at of onsets.flatMap(({ start, end }) => [start, end])) {
    const index = Math.floor(at / QUARTER + 1e-6);
    quarters.set(index, [...(quarters.get(index) ?? []), at]);
  }
  const points = new Set([0, barTicks]);
  for (const list of quarters.values()) {
    const nearest = (step: number) =>
      list.map((at) => Math.round(at / step) * step);
    const error = (moved: number[]) =>
      moved.reduce((sum, at, i) => sum + Math.abs(at - (list[i] ?? 0)), 0);
    const [straight, triplet] = [nearest(STRAIGHT_STEP), nearest(TRIPLET_STEP)];
    for (const at of error(triplet) < error(straight) - 1
      ? triplet
      : straight) {
      points.add(Math.min(barTicks, at));
    }
  }
  return points;
}

const closest = (points: readonly number[], at: number) =>
  points.reduce((best, point) =>
    Math.abs(point - at) < Math.abs(best - at) ? point : best,
  );

/** Lengths that can be written and together fill `from`…`to`. */
function shapesBetween(from: number, to: number): Shape[] {
  const whole = shapeOf(to - from);
  if (whole) {
    return [whole];
  }
  const border = (Math.floor(from / QUARTER + 1e-6) + 1) * QUARTER;
  const inStraight = (at: number) => at % STRAIGHT_STEP === 0;
  if (to > border && !(inStraight(from) && inStraight(to))) {
    return [...shapesBetween(from, border), ...shapesBetween(border, to)];
  }
  const shapes: Shape[] = [];
  const candidates = inStraight(from) && inStraight(to) ? STRAIGHT : TRIPLETS;
  let left = to - from;
  while (left > 0.5) {
    const next = candidates.find((shape) => shape.ticks <= left + 0.5);
    if (!next) {
      break;
    }
    shapes.push(next);
    left -= next.ticks;
  }
  return shapes;
}

/**
 * One line of beats that fills the bar exactly, whatever the voices do: notes of several voices
 * meet in one beat, a note that sounds on under others is tied, and a rhythm that a part cannot
 * write (64ths, septuplets) moves to the nearest place it can.
 */
export function fillBar(onsets: readonly Onset[], barTicks: number): TabBeat[] {
  const inside = onsets
    .filter((onset) => onset.start < barTicks - 0.5 && onset.notes.length > 0)
    .map((onset) => ({ ...onset, end: Math.min(onset.end, barTicks) }))
    .sort((a, b) => a.start - b.start);
  const points = [...snapped(inside, barTicks)].sort((a, b) => a - b);
  const placed = inside.map((onset) => {
    const start = closest(points, onset.start);
    return { ...onset, start, end: closest(points, onset.end) };
  });
  // Bar ends and note starts cut the bar; a note's end does only when silence follows.
  const cuts = [
    ...new Set([
      0,
      barTicks,
      ...placed.map((onset) => onset.start),
      ...placed
        .map((onset) => onset.end)
        .filter(
          (end) =>
            !placed.some((other) => other.start <= end && other.end > end),
        ),
    ]),
  ].sort((a, b) => a - b);

  const beats: TabBeat[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const from = cuts[i] ?? 0;
    const to = cuts[i + 1] ?? barTicks;
    const here = placed.filter(
      (onset) => onset.start === from && from < barTicks,
    );
    const key = (note: TabNote) => note.pitch ?? `s${note.string}`;
    const notes = new Map<string | number, TabNote>();
    for (const note of here.flatMap((onset) => onset.notes)) {
      if (!notes.has(key(note))) {
        notes.set(key(note), note);
      }
    }
    for (const onset of placed) {
      if (onset.start < from && onset.end > from) {
        for (const note of onset.notes) {
          const newer = placed.some(
            (other) =>
              other.start > onset.start &&
              other.start <= from &&
              other.notes.some((later) => key(later) === key(note)),
          );
          if (!newer && note.fret !== "x") {
            notes.set(key(note), { ...note, tie: true, effects: {} });
          }
        }
      }
    }
    shapesBetween(from, to).forEach((shape, part) => {
      beats.push(
        beat(shape, {
          notes: [...notes.values()].map((note) =>
            part === 0 ? note : { ...note, tie: true, effects: {} },
          ),
          palmMute: here.some((onset) => onset.palmMute),
          letRing: here.some((onset) => onset.letRing),
          ...(part === 0 && {
            text: here.find((onset) => onset.text)?.text ?? null,
            syllable: here.find((onset) => onset.syllable)?.syllable ?? null,
          }),
        }),
      );
    });
  }
  return beats;
}
