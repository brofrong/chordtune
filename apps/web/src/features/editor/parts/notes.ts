import {
  barQuarters,
  type NoteEffects,
  type TabBar,
  type TabBeat,
  type TabDuration,
  type TabNote,
} from "@chordtune/chord-sheet";

/**
 * A bar as notes on a grid of ticks. Every edit reads a bar into this form, changes the notes and
 * writes the beats anew, so a bar always has its full length and rests appear by themselves.
 */
export const QUARTER = 480;

/** What is written on the beat a note starts with. */
export type BeatProps = {
  text: string | null;
  syllable: string | null;
  palmMute: boolean;
  letRing: boolean;
};

export type GridNote = {
  /** Ticks from the start of the bar. */
  start: number;
  end: number;
  /** Goes on from the bar before, without an attack. */
  tie: boolean;
  string: number;
  fret: number | "x";
  pitch?: number;
  effects: NoteEffects;
  props: BeatProps;
};

export type BarNotes = {
  ticks: number;
  notes: GridNote[];
  /** Words written over rests. */
  marks: { at: number; text: string }[];
  /** Drums: a hit cannot be held, so a long one is followed by rests. */
  hits?: boolean;
};

export const NO_PROPS: BeatProps = {
  text: null,
  syllable: null,
  palmMute: false,
  letRing: false,
};

export const barTicks = (time: [number, number]) =>
  Math.round(barQuarters(time) * QUARTER);

/** What a note takes: its string, or its pitch in parts without strings. */
export const voiceOf = (note: { string: number; pitch?: number }) =>
  note.pitch === undefined ? -note.string : note.pitch;

type Length = { ticks: number; duration: TabDuration; dotted: boolean };

const STRAIGHT: readonly Length[] = [
  { ticks: 2880, duration: 1, dotted: true },
  { ticks: 1920, duration: 1, dotted: false },
  { ticks: 1440, duration: 2, dotted: true },
  { ticks: 960, duration: 2, dotted: false },
  { ticks: 720, duration: 4, dotted: true },
  { ticks: 480, duration: 4, dotted: false },
  { ticks: 360, duration: 8, dotted: true },
  { ticks: 240, duration: 8, dotted: false },
  { ticks: 180, duration: 16, dotted: true },
  { ticks: 120, duration: 16, dotted: false },
  { ticks: 90, duration: 32, dotted: true },
  { ticks: 60, duration: 32, dotted: false },
];
const TUPLETS: readonly { ticks: number; duration: TabDuration; n: number }[] =
  ([1, 2, 4, 8, 16, 32] as const).flatMap((duration) => [
    { ticks: 1536 / duration, duration, n: 5 },
    { ticks: 1280 / duration, duration, n: 3 },
  ]);
/** The finest grid straight lengths need. */
const STRAIGHT_STEP = 30;

export type Tool = {
  duration: TabDuration;
  dotted: boolean;
  triplet: boolean;
};

export function toolTicks({ duration, dotted, triplet }: Tool): number {
  const plain = (4 / duration) * QUARTER;
  return Math.round(triplet ? (plain * 2) / 3 : dotted ? plain * 1.5 : plain);
}

/** The tool that writes a note of so many ticks, if one note can. */
export function toolOf(ticks: number): Tool | null {
  const straight = STRAIGHT.find((length) => length.ticks === ticks);
  if (straight) {
    return {
      duration: straight.duration,
      dotted: straight.dotted,
      triplet: false,
    };
  }
  const tuplet = TUPLETS.find((t) => t.ticks === ticks && t.n === 3);
  return tuplet
    ? { duration: tuplet.duration, dotted: false, triplet: true }
    : null;
}

type Piece = {
  at: number;
  ticks: number;
  duration: TabDuration;
  dotted: boolean;
  tuplet: number | null;
};

const onStraightGrid = (ticks: number) => ticks % STRAIGHT_STEP === 0;

/** Splits a stretch of a bar into lengths that can be written, on the beats where possible. */
export function pieces(from: number, to: number, rest = false): Piece[] {
  const result: Piece[] = [];
  let at = from;
  const push = (length: Length, tuplet: number | null = null) => {
    result.push({
      at,
      ticks: length.ticks,
      duration: length.duration,
      dotted: length.dotted,
      tuplet,
    });
    at += length.ticks;
  };
  const straight = (end: number) => {
    while (at < end) {
      const left = end - at;
      const exact = STRAIGHT.find(
        ({ ticks, dotted }) =>
          ticks === left &&
          (!rest || at % (dotted ? (ticks * 2) / 3 : ticks) === 0),
      );
      const aligned = STRAIGHT.find(
        ({ ticks, dotted }) => !dotted && ticks <= left && at % ticks === 0,
      );
      const length = exact ?? aligned;
      if (!length) {
        // Thinner than a 32nd: nothing to write it with.
        at = end;
        return;
      }
      push(length);
    }
  };
  while (at < to) {
    const left = to - at;
    if (onStraightGrid(at) && onStraightGrid(left)) {
      straight(to);
      break;
    }
    const exact = TUPLETS.find(({ ticks }) => ticks === left);
    if (exact) {
      push({ ...exact, dotted: false }, exact.n);
      break;
    }
    if (at % QUARTER === 0 && left >= QUARTER) {
      straight(at + Math.floor(left / QUARTER) * QUARTER);
      continue;
    }
    const beat = (Math.floor(at / QUARTER) + 1) * QUARTER;
    const room = Math.min(beat, to) - at;
    const n = at % 48 === 0 && room % 48 === 0 && room % 40 !== 0 ? 5 : 3;
    const tuplet =
      TUPLETS.find((t) => t.n === n && t.ticks <= room) ??
      TUPLETS.find((t) => t.ticks <= room);
    if (tuplet) {
      push({ ...tuplet, dotted: false }, tuplet.n);
    } else {
      at += room;
    }
  }
  return result;
}

const beatTicks = (beat: TabBeat) => Math.round(beat.quarters * QUARTER);

export function readBar(bar: TabBar, ticks: number): BarNotes {
  const notes: GridNote[] = [];
  const marks: BarNotes["marks"] = [];
  const sounding = new Map<number, GridNote>();
  let at = 0;
  for (const beat of bar.beats) {
    const start = at;
    at = Math.min(ticks, at + beatTicks(beat));
    if (start >= ticks) {
      break;
    }
    if (beat.notes.length === 0 && beat.text) {
      marks.push({ at: start, text: beat.text });
    }
    for (const { string, fret, tie, effects, pitch } of beat.notes) {
      const voice = voiceOf({ string, pitch });
      const before = sounding.get(voice);
      if (tie && before?.end === start) {
        before.end = at;
        before.effects = { ...before.effects, ...effects };
        continue;
      }
      const note: GridNote = {
        start,
        end: at,
        // Only the first note of a bar can go on from the bar before.
        tie: tie && start === 0,
        string,
        fret,
        ...(pitch !== undefined && { pitch }),
        effects,
        props: {
          text: beat.text,
          syllable: beat.syllable,
          palmMute: beat.palmMute,
          letRing: beat.letRing,
        },
      };
      notes.push(note);
      sounding.set(voice, note);
    }
  }
  return { ticks, notes, marks };
}

/** One string sounds one note at a time: the next one ends the one before. */
function withoutOverlaps(notes: readonly GridNote[], ticks: number) {
  const sorted = notes
    .filter((note) => note.start < ticks && note.end > note.start)
    .map((note) => ({ ...note, end: Math.min(note.end, ticks) }))
    .sort((a, b) => a.start - b.start || voiceOf(a) - voiceOf(b));
  const last = new Map<number, GridNote>();
  const result: GridNote[] = [];
  for (const note of sorted) {
    const voice = voiceOf(note);
    const before = last.get(voice);
    if (before && before.start === note.start) {
      // The later written note wins.
      Object.assign(before, note);
      continue;
    }
    if (before && before.end > note.start) {
      before.end = note.start;
    }
    last.set(voice, note);
    result.push(note);
  }
  return result;
}

function written(
  note: GridNote,
  tie: boolean,
  first: boolean,
  last: boolean,
): TabNote {
  const { hammer, slide, bend, vibrato } = note.effects;
  return {
    string: note.string,
    fret: note.fret,
    tie,
    effects: {
      // A hammer or a slide leads to the next note, so it is written on the last tied piece.
      ...(last && hammer && { hammer }),
      ...(last && slide && { slide }),
      ...(first && bend && { bend }),
      ...(first && vibrato && { vibrato }),
    },
    ...(note.pitch !== undefined && { pitch: note.pitch }),
  };
}

/** Beats of a full bar for the notes. `base` keeps the time and the repeat signs. */
export function writeBar(
  { ticks, notes, marks, hits = false }: BarNotes,
  base: Partial<TabBar> = {},
): TabBar {
  const clean = withoutOverlaps(notes, ticks);
  const edges = new Set([0, ticks]);
  for (const note of clean) {
    edges.add(note.start).add(note.end);
  }
  for (const { at } of marks) {
    if (at < ticks) {
      edges.add(at);
    }
  }
  const sorted = [...edges].sort((a, b) => a - b);
  const beats: TabBeat[] = [];
  sorted.slice(0, -1).forEach((from, i) => {
    const to = sorted[i + 1] ?? ticks;
    const sounding = clean.filter(
      (note) => note.start <= from && note.end > from,
    );
    const starting = sounding.filter((note) => note.start === from);
    const props = starting.length > 0 ? starting : sounding;
    const mark = marks.find(({ at }) => at === from)?.text ?? null;
    pieces(from, to, sounding.length === 0).forEach((piece, index) => {
      const onset = index === 0;
      beats.push({
        quarters:
          (4 / piece.duration) *
          (piece.dotted ? 1.5 : 1) *
          (piece.tuplet === 5 ? 4 / 5 : piece.tuplet ? 2 / 3 : 1),
        duration: piece.duration,
        dotted: piece.dotted,
        tuplet: piece.tuplet,
        notes: (hits
          ? sounding.filter((note) => note.start === piece.at)
          : sounding
        ).map((note) =>
          written(
            note,
            note.tie || piece.at > note.start,
            piece.at === note.start,
            piece.at + piece.ticks >= note.end,
          ),
        ),
        text: onset
          ? (starting.find((note) => note.props.text)?.props.text ??
            (sounding.length === 0 ? mark : null))
          : null,
        syllable: onset
          ? (starting.find((note) => note.props.syllable)?.props.syllable ??
            null)
          : null,
        palmMute: props.some((note) => note.props.palmMute),
        letRing: props.some((note) => note.props.letRing),
      });
    });
  });
  return {
    beats,
    repeatOpen: base.repeatOpen ?? false,
    repeatClose: base.repeatClose ?? null,
    ...(base.time && { time: base.time }),
  };
}

export function emptyBar(
  time: [number, number],
  own?: [number, number],
): TabBar {
  return writeBar(
    { ticks: barTicks(own ?? time), notes: [], marks: [] },
    own ? { time: own } : {},
  );
}
