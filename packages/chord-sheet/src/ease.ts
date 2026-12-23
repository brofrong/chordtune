import { chordTones, parseChord } from "./chord";
import { chordFamily } from "./draft/harmony";
import { transposeChord } from "./transpose";

export const MAX_EASY_CAPO = 7;
/** The higher the capo, the thinner the guitar: it must be worth it. */
const CAPO_COST = 0.12;
const BARRE_COST = 4;
/** A chord that is not one of these but is close to one: `Am9` is not harder than `Am` by much. */
const COLOUR_COST = 0.6;

/** How hard the open shapes of standard tuning are; every other chord is a barre. */
const OPEN_SHAPES: Record<string, number> = {
  Em: 0.2,
  E: 0.4,
  Am: 0.4,
  A: 0.6,
  D: 0.7,
  C: 0.8,
  G: 0.8,
  Dm: 0.9,
  Em7: 0.1,
  Am7: 0.3,
  E7: 0.4,
  A7: 0.5,
  D7: 0.8,
  Dm7: 0.9,
  G7: 1,
  C7: 1.4,
  B7: 1.5,
  Cmaj7: 0.6,
  Dmaj7: 0.8,
  Amaj7: 0.7,
  Fmaj7: 1.3,
  Asus2: 0.3,
  Asus4: 0.6,
  Dsus2: 0.6,
  Dsus4: 0.8,
  Esus4: 0.5,
  // Everybody learns the small F first.
  F: 3,
};
const SHARPS = { accidental: "sharp", germanH: false } as const;

/** How hard a chord is for a beginner: under 2 it has an open shape. */
export function chordEase(raw: string): number {
  const chord = parseChord(raw);
  if (!chord) {
    return 0;
  }
  const { root, suffix } = parseChord(transposeChord(raw, 0, SHARPS)) ?? chord;
  if (suffix === "5") {
    // Two or three strings: a power chord is played anywhere.
    return 1.5;
  }
  const bass = chord.bass === null ? 0 : COLOUR_COST;
  const known = OPEN_SHAPES[root + suffix];
  if (known !== undefined) {
    return known + bass;
  }
  const minor = chordFamily(raw)?.endsWith("m") ? "m" : "";
  const plain = OPEN_SHAPES[root + minor];
  const strange = chordTones(chord).intervals.includes(7) ? 0 : 1;
  return (plain ?? BARRE_COST) + COLOUR_COST + bass + strange;
}

export type EasyCapo = { capo: number; cost: number };

/**
 * How hard a song is with the capo at 0–7, from the chords as they sound with the weight of
 * each. `cost` is an average per chord.
 */
export function capoCosts(
  chords: ReadonlyMap<string, number>,
  maxCapo = MAX_EASY_CAPO,
): EasyCapo[] {
  const total = [...chords.values()].reduce((sum, weight) => sum + weight, 0);
  return Array.from({ length: maxCapo + 1 }, (_, capo) => {
    let cost = 0;
    for (const [chord, weight] of chords) {
      cost += weight * chordEase(transposeChord(chord, -capo, SHARPS));
    }
    return { capo, cost: cost / (total || 1) + capo * CAPO_COST };
  });
}

/** The capo that makes the chords easiest. */
export function easiestCapo(
  chords: ReadonlyMap<string, number>,
  maxCapo = MAX_EASY_CAPO,
): EasyCapo {
  return capoCosts(chords, maxCapo).reduce((best, entry) =>
    entry.cost < best.cost - 1e-9 ? entry : best,
  );
}
