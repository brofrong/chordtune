import { type DraftTrack, noteName } from "@chordtune/chord-sheet";

/** How well each degree fits a key (Krumhansl and Kessler), the tonic first. */
const MAJOR = [6.4, 2.2, 3.5, 2.3, 4.4, 4.1, 2.5, 5.2, 2.4, 3.7, 2.3, 2.9];
const MINOR = [6.3, 2.7, 3.5, 5.4, 2.6, 3.5, 2.5, 4.8, 4, 2.7, 3.3, 3.2];

function correlation(a: readonly number[], b: readonly number[]): number {
  const mean = (list: readonly number[]) =>
    list.reduce((sum, value) => sum + value, 0) / list.length;
  const [meanA, meanB] = [mean(a), mean(b)];
  let both = 0;
  let onlyA = 0;
  let onlyB = 0;
  a.forEach((value, i) => {
    const x = value - meanA;
    const y = (b[i] ?? 0) - meanB;
    both += x * y;
    onlyA += x * x;
    onlyB += y * y;
  });
  return both / Math.sqrt(onlyA * onlyB || 1);
}

/** `Am`, `F#`: the key whose scale the notes use most like music does; null without notes. */
export function keyOf(tracks: readonly DraftTrack[]): string | null {
  const heard = Array.from({ length: 12 }, () => 0);
  for (const { instrument, notes } of tracks) {
    if (instrument === "drums") {
      continue;
    }
    for (const { pitch, startBeat, endBeat } of notes) {
      // A long note is not worth many short ones.
      heard[pitch % 12] =
        (heard[pitch % 12] ?? 0) + Math.min(2, endBeat - startBeat);
    }
  }
  if (heard.every((weight) => weight === 0)) {
    return null;
  }
  let best = { name: "", fit: -Infinity };
  for (let tonic = 0; tonic < 12; tonic++) {
    const turned = heard.map((_, i) => heard[(i + tonic) % 12] ?? 0);
    for (const [profile, suffix] of [
      [MAJOR, ""],
      [MINOR, "m"],
    ] as const) {
      const fit = correlation(turned, profile);
      if (fit > best.fit) {
        best = { name: noteName(tonic) + suffix, fit };
      }
    }
  }
  return best.name;
}
