import { chordTones, parseChord } from "./chord";
import { NOTE_NAMES } from "./chord-name";

/** Stands for a bar where no chord sounds, like a drum intro. */
export const NO_CHORD = "N.C.";

/** How long each pitch class sounds, C first. */
export type Chroma = number[];

export const emptyChroma = (): Chroma => Array.from({ length: 12 }, () => 0);

const TRIADS = [
  { suffix: "", tones: [0, 4, 7] },
  { suffix: "m", tones: [0, 3, 7] },
  { suffix: "7", tones: [0, 4, 7, 10] },
  { suffix: "m7", tones: [0, 3, 7, 10] },
];
/** A seventh must earn its place: the plain chord is the default. */
const SEVENTH_PENALTY = 0.08;
const OUTSIDE_WEIGHT = 0.6;
const BASS_BONUS = 0.18;
const MIN_FIT = 0.35;
const MIN_POWER_FIT = 0.8;
/** Two chords in a bar must explain it this much better than one. */
const SPLIT_GAIN = 0.2;
/** Notes below E3 are the bass of whoever plays them. */
const LOW_PITCH = 52;

/** What sounds in a stretch of time: every pitch class, and the low ones apart. */
export type Harmony = { chroma: Chroma; lows: Chroma };

export const emptyHarmony = (): Harmony => ({
  chroma: emptyChroma(),
  lows: emptyChroma(),
});

/** Adds a note. The lowest notes tell the root. */
export function addNote(
  { chroma, lows }: Harmony,
  pitch: number,
  weight: number,
  isBass = pitch < LOW_PITCH,
): void {
  const pc = pitch % 12;
  chroma[pc] = (chroma[pc] ?? 0) + weight;
  if (isBass) {
    lows[pc] = (lows[pc] ?? 0) + weight;
  }
}

type Fit = { name: string; score: number };

/** What sounds in all of the stretches together. */
export function joined(parts: readonly Harmony[]): Harmony {
  const add = (pick: (part: Harmony) => Chroma) =>
    emptyChroma().map((_, pc) =>
      parts.reduce((sum, part) => sum + (pick(part)[pc] ?? 0), 0),
    );
  return { chroma: add((part) => part.chroma), lows: add((part) => part.lows) };
}

const sumOf = (chroma: Chroma) =>
  chroma.reduce((sum, weight) => sum + weight, 0);

/** The pitch class that sounds longest among the low notes. */
function bassOf({ lows }: Harmony): number | null {
  const deepest = Math.max(...lows);
  return deepest > 0 ? lows.indexOf(deepest) : null;
}

/** How well a chord explains the notes: 1 when it has all of them and they its root below. */
function scoreOf(
  chroma: Chroma,
  total: number,
  bass: number | null,
  root: number,
  tones: readonly number[],
): number {
  const inside = tones.reduce(
    (sum, tone) => sum + (chroma[(root + tone) % 12] ?? 0),
    0,
  );
  return (
    (inside - OUTSIDE_WEIGHT * (total - inside)) / total +
    (bass === root ? BASS_BONUS : 0) +
    0.1 * Math.min(1, (3 * (chroma[root] ?? 0)) / total) -
    (tones.length > 3 ? SEVENTH_PENALTY : 0)
  );
}

/** How well a chord by name explains the notes; `null` when there are none or it is no chord. */
export function chordScore(harmony: Harmony, raw: string): number | null {
  const chord = parseChord(raw);
  const total = sumOf(harmony.chroma);
  if (!chord || total <= 0) {
    return null;
  }
  const { root, bass, intervals } = chordTones(chord);
  const lowest = bassOf(harmony);
  // A bass other than the root is the chord's own when it is written so.
  return scoreOf(
    harmony.chroma,
    total,
    bass !== null && lowest === bass ? root : lowest,
    root,
    intervals,
  );
}

/** The chord the notes outline and how well (1 is all of them), or `null` for none. */
function fitChord(harmony: Harmony, sevenths: boolean): Fit | null {
  const { chroma } = harmony;
  const total = sumOf(chroma);
  if (total <= 0) {
    return null;
  }
  const bass = bassOf(harmony);
  let best: Fit | null = null;
  for (let root = 0; root < 12; root++) {
    for (const { suffix, tones } of TRIADS) {
      if (!sevenths && tones.length > 3) {
        continue;
      }
      // The third tells major from minor; without the root there is no chord to speak of.
      if (!chroma[root] || !chroma[(root + (tones[1] ?? 0)) % 12]) {
        continue;
      }
      const score = scoreOf(chroma, total, bass, root, tones);
      if (!best || score > best.score + 1e-9) {
        best = { name: `${NOTE_NAMES[root]}${suffix}`, score };
      }
    }
  }
  return best && best.score >= MIN_FIT ? best : powerChord(chroma, total, bass);
}

/** A root and a fifth with hardly anything else, like the chords of a distorted guitar. */
function powerChord(
  chroma: Chroma,
  total: number,
  bass: number | null,
): Fit | null {
  const scores = chroma.map((low, root) => {
    const high = chroma[(root + 7) % 12] ?? 0;
    return low && high
      ? (low + high) / total + (root === bass ? BASS_BONUS : 0)
      : 0;
  });
  const score = Math.max(...scores);
  return score >= MIN_POWER_FIT
    ? { name: `${NOTE_NAMES[scores.indexOf(score)]}5`, score }
    : null;
}

/**
 * The chords a bar outlines, evenly spread over it: one, or one for each of its `parts` when they
 * are clearly different. `null` when it outlines none.
 */
export function chordsOfBar(
  parts: readonly Harmony[],
  { sevenths = true }: { sevenths?: boolean } = {},
): string[] | null {
  const one = fitChord(joined(parts), sevenths);
  const each = parts.map((part) => fitChord(part, sevenths));
  if (parts.length > 1 && each.every((fit) => fit !== null)) {
    const score = each.reduce((sum, fit) => sum + fit.score, 0) / each.length;
    const roots = new Set(each.map((fit) => chordFamily(fit.name)));
    if (roots.size > 1 && score > (one?.score ?? 0) + SPLIT_GAIN) {
      return each.map((fit) => fit.name);
    }
  }
  return one && [one.name];
}

/** Root and third of a chord: `Am7`, `Amadd9` and `Am/C` are all one family. */
export function chordFamily(raw: string): string | null {
  const chord = parseChord(raw);
  if (!chord) {
    return null;
  }
  const { root, intervals } = chordTones(chord);
  return `${root}${intervals.includes(3) && !intervals.includes(4) ? "m" : ""}`;
}
