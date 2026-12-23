import { chordTones, parseChord } from "../chord";
import { NOTE_NAMES } from "../chord-name";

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

/**
 * The chord the notes of a bar outline, or `null` when they outline none. `bass` is the pitch
 * class of its lowest notes: it is most likely the root.
 */
export function chordOfNotes(
  chroma: Chroma,
  bass: number | null,
  { sevenths = true }: { sevenths?: boolean } = {},
): string | null {
  const total = chroma.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) {
    return null;
  }
  let best: { name: string; score: number } | null = null;
  for (let root = 0; root < 12; root++) {
    for (const { suffix, tones } of TRIADS) {
      if (!sevenths && tones.length > 3) {
        continue;
      }
      const weights = tones.map((tone) => chroma[(root + tone) % 12] ?? 0);
      const inside = weights.reduce((sum, weight) => sum + weight, 0);
      // The third tells major from minor; without the root there is no chord to speak of.
      if (!weights[0] || !weights[1]) {
        continue;
      }
      const score =
        (inside - OUTSIDE_WEIGHT * (total - inside)) / total +
        (bass === root ? BASS_BONUS : 0) +
        0.1 * Math.min(1, (3 * weights[0]) / total) -
        (tones.length > 3 ? SEVENTH_PENALTY : 0);
      if (!best || score > best.score + 1e-9) {
        best = { name: `${NOTE_NAMES[root]}${suffix}`, score };
      }
    }
  }
  return best && best.score >= MIN_FIT ? best.name : powerChord(chroma, bass);
}

/** A root and a fifth with hardly anything else, like the chords of a distorted guitar. */
function powerChord(chroma: Chroma, bass: number | null): string | null {
  const total = chroma.reduce((sum, weight) => sum + weight, 0);
  const strength = (root: number) => {
    const [low, high] = [chroma[root] ?? 0, chroma[(root + 7) % 12] ?? 0];
    return low && high ? (low + high) / total + (root === bass ? 0.2 : 0) : 0;
  };
  const roots = chroma.map((_, root) => strength(root));
  const best = Math.max(...roots);
  return best >= 0.8 ? `${NOTE_NAMES[roots.indexOf(best)]}5` : null;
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
