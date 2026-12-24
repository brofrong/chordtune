import { mulberry32 } from "../random";
import type { SoundId } from "./sounds";
import type { BandNote } from "./types";

/** Hits closer than this are one stroke of the hand. */
const STROKE_SEC = 0.02;
/** Hits closer than this are picked down and up in turn, farther ones always down. */
const ALTERNATE_SEC = 0.27;
const UP_GAIN = 0.84;
/** From string to string. */
const DOWN_SEC = 0.008;
const UP_SEC = 0.0055;
/** Fingers and thumb of one hand land almost together. */
const PINCH_SEC = 0.003;
/** A stroke takes no more than this, nor than this share of the time to the next. */
const LONGEST_STROKE_SEC = 0.042;
const STROKE_SHARE = 0.25;
/**
 * The hand is behind the click by a little that wanders. It is never ahead: a loop from a bar line
 * would lose the first note.
 */
const LATE_SEC = 0.005;
const MOST_LATE_SEC = 0.013;
const LATE_SHARE = 0.09;
const WANDER = 0.65;
const FORCE_WANDER = 0.05;
const FORCE_JITTER = 0.09;
const CENTS = 2.5;
/** How long the last note rings on when the hand goes to another string. */
const OVERLAP_SEC = 0.03;
const EPSILON = 1e-4;

const STRUNG = new Set<SoundId>([
  "guitar",
  "electric",
  "bass",
  "bass-pick",
  "contrabass",
]);

/**
 * Written notes as a hand plays them: a pick that goes down and up and crosses the strings of a
 * chord one by one, a pulse that breathes, no two hits alike. The same song always comes out the
 * same. Only strings are touched.
 */
export function perform(
  written: readonly BandNote[],
  sound: SoundId,
): BandNote[] {
  if (!STRUNG.has(sound)) {
    return [...written];
  }
  const rng = mulberry32(written.length + 101);
  const around = () => rng() + rng() - 1;
  const strokes = strokesOf(written);
  const takes = new Map<string, number>();
  const played: BandNote[] = [];
  /** The last note of each string with the end it was written with. */
  const last = new Map<number, { note: BandNote; end: number }>();
  let late = 0;
  let force = 0;
  let up = false;

  strokes.forEach((stroke, i) => {
    const { time } = stroke[0];
    const before = time - (strokes[i - 1]?.[0].time ?? -Infinity);
    const after = (strokes[i + 1]?.[0].time ?? Infinity) - time;
    up = before < ALTERNATE_SEC && !up;
    late = late * WANDER + around() * (1 - WANDER);
    force = force * WANDER + around() * (1 - WANDER);
    const shift = Math.min(
      Math.max(0, LATE_SEC * (1 + 2.5 * late)),
      MOST_LATE_SEC,
      after * LATE_SHARE,
    );
    // Strums from the text already know their direction and spread.
    const spread = stroke.at(-1)!.time - time > EPSILON;
    const picked = stroke.some(({ legato }) => !legato);
    const lean =
      (up && !spread && picked ? UP_GAIN : 1) * (1 + force * FORCE_WANDER * 2);
    const offsets = spread ? null : crossing(stroke, up, after, rng);

    for (const [k, one] of stroke.entries()) {
      const at = one.time + shift + (offsets?.[k] ?? 0);
      const note: BandNote = {
        ...one,
        time: at,
        end: Math.max(at, one.end),
        gain: one.gain * lean * (1 + around() * FORCE_JITTER),
        cents: around() * CENTS,
      };
      const key = `${note.midi}:${note.muted}:${!!note.legato}`;
      note.take = takes.get(key) ?? Math.floor(rng() * 4);
      takes.set(key, note.take + 1);

      const previous = last.get(one.string);
      if (previous && previous.end >= one.time - EPSILON) {
        previous.note.end = Math.min(
          at,
          Math.max(previous.note.end, previous.note.time),
        );
        // It was held to this very hit: the string sounds until it is hit.
        if (previous.end <= one.time + EPSILON) {
          previous.note.end = at;
        }
      }
      if (!note.muted) {
        note.end += OVERLAP_SEC * (0.5 + rng());
      }
      last.set(one.string, { note, end: one.end });
      played.push(note);
    }
  });
  return played.sort((a, b) => a.time - b.time);
}

function strokesOf(notes: readonly BandNote[]): BandNote[][] {
  const strokes: BandNote[][] = [];
  let previous = -Infinity;
  for (const note of notes) {
    if (note.time - previous > STROKE_SEC) {
      strokes.push([]);
    }
    strokes.at(-1)!.push(note);
    previous = note.time;
  }
  return strokes;
}

/** When the pick reaches each string of a chord that is written as one moment. */
function crossing(
  stroke: readonly BandNote[],
  up: boolean,
  after: number,
  rng: () => number,
): number[] | null {
  if (stroke.length < 2) {
    return null;
  }
  // String 1 is the thinnest and the last on the way down.
  const order = stroke
    .map((_, k) => k)
    .sort((a, b) => (stroke[b].string - stroke[a].string) * (up ? -1 : 1));
  const reach =
    Math.abs(stroke[order[0]].string - stroke[order[order.length - 1]].string) +
    1;
  const strummed = reach === stroke.length;
  const step = strummed ? (up ? UP_SEC : DOWN_SEC) : PINCH_SEC;
  const most = Math.min(LONGEST_STROKE_SEC, after * STROKE_SHARE);
  const pace = Math.min(step, most / (stroke.length - 1)) * (0.8 + rng() * 0.4);
  const offsets = stroke.map(() => 0);
  let at = 0;
  for (const k of order) {
    offsets[k] = at;
    at += pace * (0.8 + rng() * 0.4);
  }
  return offsets;
}
