import { barreOf } from "@chordtune/audio";
import type { PartBeat, Shape } from "@chordtune/chord-sheet";

/** 1 is the index finger, 4 the little one. */
export type Finger = 1 | 2 | 3 | 4;
export const FINGERS: readonly Finger[] = [1, 2, 3, 4];

/** A finger on the neck. String 1 is the thinnest; a barre lies from `string` to `until`. */
export type Touch = {
  finger: Finger;
  string: number;
  until: number;
  fret: number;
};

type Press = { string: number; fret: number };

const byFret = (a: Press, b: Press) => a.fret - b.fret || b.string - a.string;

/** Fingers for notes held together, the way a hand gets them: lower fret, earlier finger. */
function assign(notes: readonly Press[], base: number, first: Finger): Touch[] {
  let next: number = first;
  return [...notes].sort(byFret).map(({ string, fret }, index) => {
    const left = notes.length - index - 1;
    const finger = Math.max(
      first,
      Math.min(4, 4 - left, Math.max(next, fret - base + 1)),
    ) as Finger;
    next = finger + 1;
    return { finger, string, until: string, fret };
  });
}

/** Which finger goes where in a chord. */
export function chordTouches(shape: Shape): Touch[] {
  const count = shape.length;
  const notes = shape.flatMap((fret, index) =>
    fret === null || fret === 0 ? [] : [{ string: count - index, fret }],
  );
  if (notes.length === 0) {
    return [];
  }
  const base = Math.min(...notes.map(({ fret }) => fret));
  const barre = barreOf(shape) ?? smallBarre(shape, base);
  if (barre) {
    const string = count - barre.from;
    const until = count - barre.to;
    const rest = notes.filter(
      (note) =>
        note.fret !== barre.fret || note.string > string || note.string < until,
    );
    return [
      { finger: 1, string, until, fret: barre.fret },
      ...assign(rest, base, 2),
    ];
  }
  // Two notes side by side near the nut (Em, A7) are for the two strong fingers in the middle.
  const pair =
    base === 2 && notes.length === 2 && notes.every(({ fret }) => fret === 2);
  return assign(notes, base, pair ? 2 : 1);
}

/** The index finger lying on the two or three thinnest strings, as in F without the bass. */
function smallBarre(shape: Shape, base: number) {
  const last = shape.length - 1;
  let from = last;
  while (from > 0 && shape[from - 1] === base) {
    from--;
  }
  const higher = shape.some((fret) => fret !== null && fret > base);
  return shape[last] === base && last > from && higher
    ? { fret: base, from, to: last }
    : null;
}

/** Something held from `start` to `end`, in bars. */
export type Contact = Touch & { start: number; end: number };

type Beat = { start: number; end: number; notes: Press[]; pressed: Press[] };

const LAST_POSITION = 20;
/** A shape played note by note is held this long at most. */
const HOLD_BARS = 1;

/** The little finger is the weakest: with a choice the hand stands so that it rests. */
const EFFORT = [0, 0.04, 0.03, 0.12];

const reach = (fret: number, position: number) => {
  const away = fret - position;
  const effort = EFFORT[away];
  if (effort !== undefined) {
    return effort;
  }
  return away === 4 || away === -1 ? 1.2 : 20 + 10 * Math.abs(away);
};

/** Where the index finger stands at every beat, moved as rarely and as little as possible. */
function positions(beats: readonly Beat[]): number[] {
  const back: number[][] = [];
  let costs = Array.from({ length: LAST_POSITION }, (_, i) => i * 0.02);
  beats.forEach((beat, index) => {
    const before = beats[index - 1];
    const free =
      !before || before.pressed.length === 0 || beat.start - before.end > 0.2;
    const from: number[] = [];
    costs = costs.map((_, to) => {
      let best = Infinity;
      costs.forEach((cost, at) => {
        const move =
          at === to ? 0 : (1 + 0.35 * Math.abs(at - to)) * (free ? 0.5 : 1);
        if (cost + move < best) {
          best = cost + move;
          from[to] = at;
        }
      });
      return (
        best +
        to * 0.01 +
        beat.pressed.reduce((sum, { fret }) => sum + reach(fret, to + 1), 0)
      );
    });
    back.push(from);
  });
  let at = costs.indexOf(Math.min(...costs));
  const result: number[] = [];
  for (let i = beats.length - 1; i >= 0; i--) {
    result[i] = at + 1;
    at = back[i]?.[at] ?? at;
  }
  return result;
}

/** Thickest string first, as shapes are written. */
const shapeFrom = (
  frets: ReadonlyMap<number, number>,
  strings: number,
): Shape =>
  Array.from({ length: strings }, (_, i) => frets.get(strings - i) ?? null);

/** How many beats from `from` on can be played without letting go of one shape. */
function heldShape(beats: readonly Beat[], from: number, strings: number) {
  const frets = new Map<number, number>();
  const begin = beats[from]?.start ?? 0;
  let end = from;
  while (end < beats.length) {
    const beat = beats[end];
    if (!beat || beat.end - begin > HOLD_BARS + 1e-6) {
      break;
    }
    const next = new Map(frets);
    const fits = beat.notes.every(({ string, fret }) => {
      const known = next.get(string);
      next.set(string, fret);
      return known === undefined || known === fret;
    });
    const pressed = [...next.values()].filter((fret) => fret > 0);
    if (
      !fits ||
      (pressed.length > 4 && !barreOf(shapeFrom(next, strings))) ||
      Math.max(0, ...pressed) - Math.min(99, ...pressed) > 3
    ) {
      break;
    }
    for (const [string, fret] of next) {
      frets.set(string, fret);
    }
    end++;
  }
  return { end, frets };
}

/**
 * What the fretting hand does in a part. Tabs do not name fingers: broken chords are held as the
 * chord they are, and everything else goes one finger a fret from where the hand stands.
 */
export function partContacts(
  written: readonly PartBeat[],
  strings: number,
): Contact[] {
  const beats: Beat[] = [];
  const ties: { string: number; until: number; from: number }[] = [];
  for (const { beat, start, length } of written) {
    const end = start + length;
    const notes: Press[] = [];
    for (const note of beat.notes) {
      if (note.tie) {
        ties.push({ string: note.string, from: start, until: end });
      } else if (typeof note.fret === "number" && !note.unreachable) {
        notes.push({ string: note.string, fret: note.fret });
      }
    }
    if (notes.length > 0) {
      beats.push({
        start,
        end,
        notes,
        pressed: notes.filter(({ fret }) => fret > 0),
      });
    }
  }
  const stands = positions(beats);
  const contacts: Contact[] = [];
  let index = 0;
  while (index < beats.length) {
    const { end, frets } = heldShape(beats, index, strings);
    const shape = shapeFrom(frets, strings);
    if (end - index >= 4 && frets.size >= 3) {
      const last = beats[end - 1]?.end ?? 0;
      for (const touch of chordTouches(shape)) {
        const first = beats
          .slice(index, end)
          .find(({ notes }) =>
            notes.some(
              ({ string, fret }) =>
                fret === touch.fret &&
                string <= touch.string &&
                string >= touch.until,
            ),
          );
        contacts.push({ ...touch, start: first?.start ?? 0, end: last });
      }
      index = end;
      continue;
    }
    const beat = beats[index];
    if (beat && beat.pressed.length > 0) {
      const stand = stands[index] ?? 1;
      const touches =
        beat.pressed.length > 1
          ? chordTouches(
              shapeFrom(
                new Map(beat.notes.map(({ string, fret }) => [string, fret])),
                strings,
              ),
            )
          : beat.pressed.map(({ string, fret }) => ({
              finger: Math.min(4, Math.max(1, fret - stand + 1)) as Finger,
              string,
              until: string,
              fret,
            }));
      for (const touch of touches) {
        contacts.push({ ...touch, start: beat.start, end: beat.end });
      }
    }
    index++;
  }
  for (const { string, from, until } of ties) {
    const held = contacts.findLast(
      (contact) =>
        contact.string === string && Math.abs(contact.end - from) < 1e-6,
    );
    if (held) {
      held.end = until;
    }
  }
  return contacts.sort((a, b) => a.start - b.start);
}

/** Every finger with what it holds, in time; no two at once. */
export type Hand = Record<Finger, Contact[]>;

export function handOf(contacts: readonly Contact[]): Hand {
  const hand: Hand = { 1: [], 2: [], 3: [], 4: [] };
  for (const contact of [...contacts].sort((a, b) => a.start - b.start)) {
    const mine = hand[contact.finger];
    const before = mine.at(-1);
    if (before && before.end > contact.start) {
      before.end = contact.start;
    }
    if (
      before &&
      before.string === contact.string &&
      before.until === contact.until &&
      before.fret === contact.fret &&
      contact.start - before.end < 0.13
    ) {
      before.end = contact.end;
    } else {
      mine.push({ ...contact });
    }
  }
  return hand;
}

export type Spot = {
  finger: Finger;
  /** Between strings and frets while the finger is on its way. */
  string: number;
  until: number;
  fret: number;
  /** 1 presses the string, 0 is in the air. */
  down: number;
  /** Where it is going, while it is going. */
  to: Contact | null;
};

const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
const mix = (a: number, b: number, x: number) => a + (b - a) * x;

/** A finger with nothing to do for this long is out of the picture. */
const IDLE_BARS = 1.5;

function lastBefore(contacts: readonly Contact[], bar: number): number {
  let lo = 0;
  let hi = contacts.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((contacts[mid]?.start ?? 0) <= bar + 1e-6) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo - 1;
}

/**
 * Where a finger is at `bar`. It leaves early, `lead` bars before it is needed, and stands on the
 * new place when the note comes. With `still` it does not travel, only its goal is shown.
 */
export function fingerAt(
  contacts: readonly Contact[],
  bar: number,
  lead: number,
  still = false,
): Omit<Spot, "finger"> | null {
  const index = lastBefore(contacts, bar);
  const now = contacts[index];
  const next = contacts[index + 1] ?? null;
  if (!now) {
    return next && next.start - bar < IDLE_BARS
      ? { ...place(next), down: 0, to: next.start - bar < lead ? next : null }
      : null;
  }
  const held = now.end - now.start;
  const leave = next
    ? Math.max(next.start - lead, Math.min(now.end, now.start + held * 0.6))
    : Infinity;
  if (next && bar >= leave) {
    if (still) {
      return { ...place(now), down: bar < now.end ? 1 : 0, to: next };
    }
    const x = ease((bar - leave) / Math.max(1e-6, next.start - leave));
    return {
      string: mix(now.string, next.string, x),
      until: mix(now.until, next.until, x),
      fret: mix(now.fret, next.fret, x),
      down: Math.max(0, Math.abs(x * 2 - 1)),
      to: next,
    };
  }
  if (bar < now.end) {
    return { ...place(now), down: 1, to: null };
  }
  const idle = Math.min(bar - now.end, next ? next.start - bar : Infinity);
  return idle < IDLE_BARS || bar - now.end < IDLE_BARS
    ? { ...place(now), down: 0, to: null }
    : null;
}

const place = ({ string, until, fret }: Contact) => ({ string, until, fret });

/** A piece of the neck: the first fret on screen and how many there are. */
export type FretWindow = { from: number; frets: number };
