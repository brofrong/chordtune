import type { PartBeat } from "@chordtune/chord-sheet";

/** Bars this alike are the same thing to learn, a slip of the ear or a passing note aside. */
const ALIKE = 0.6;
const STEPS = 16;

/** Bars that sound the same carry the same number; null is a silent bar. */
export function barPatterns(
  beats: readonly PartBeat[],
  bars: number,
): (number | null)[] {
  const marks = Array.from({ length: bars }, () => new Set<string>());
  for (const { beat, start } of beats) {
    const bar = Math.floor(start + 1e-6);
    const step = Math.round((start - bar) * STEPS);
    for (const note of beat.notes) {
      if (!note.tie) {
        marks[bar]?.add(
          `${step}:${note.pitch ?? `${note.string}.${note.fret}`}`,
        );
      }
    }
  }
  return cluster(marks, (a, b) => {
    let common = 0;
    for (const mark of a) {
      common += b.has(mark) ? 1 : 0;
    }
    return common / (a.size + b.size - common) >= ALIKE;
  });
}

/** Numbers sets by the first one each is like, the most frequent first. */
function cluster(
  marks: readonly Set<string>[],
  alike: (a: Set<string>, b: Set<string>) => boolean,
): (number | null)[] {
  const models: { marks: Set<string>; count: number }[] = [];
  const found = marks.map((mark) => {
    if (mark.size === 0) {
      return null;
    }
    const known = models.find((model) => alike(model.marks, mark));
    if (known) {
      known.count++;
      return known;
    }
    const model = { marks: mark, count: 1 };
    models.push(model);
    return model;
  });
  const order = [...models].sort((a, b) => b.count - a.count);
  return found.map((model) => (model ? order.indexOf(model) : null));
}
