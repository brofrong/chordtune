import type { TabNote } from "../tab";

/** Notes struck together, the time since the ones before in quarter notes. */
export type Grab = {
  pitches: readonly number[];
  /** Louder notes are kept when not all of them can be reached. */
  weights: readonly number[];
  gap: number;
};

/** Where each pitch is played: `null` when the hand cannot take it. */
type Fingering = {
  places: ({ string: number; fret: number } | null)[];
  /** The fret under the first finger, 0 when only open strings sound. */
  hand: number;
  cost: number;
};

const MAX_FRET = 19;
const MAX_CANDIDATES = 14;
const DROP_COST = 100;
const FINGERS = 4;

/** Frets a hand spans: more up the neck, where they are narrower. */
const reach = (lowest: number) => (lowest >= 7 ? 4 : 3);

/** Fingers a shape takes: notes on its lowest fret share the first one. */
function fingers(frets: readonly number[], lowest: number): number {
  const above = frets.filter((fret) => fret > lowest).length;
  return above + (frets.includes(lowest) ? 1 : 0);
}

/** How hard the shape is on its own; `Infinity` when it cannot be held. */
function shapeCost(places: readonly { string: number; fret: number }[]) {
  const fretted = places.map(({ fret }) => fret).filter((fret) => fret > 0);
  if (fretted.length === 0) {
    return { hand: 0, cost: 0 };
  }
  const lowest = Math.min(...fretted);
  const span = Math.max(...fretted) - lowest;
  if (span > reach(lowest) || fingers(fretted, lowest) > FINGERS) {
    return { hand: lowest, cost: Infinity };
  }
  const open = places.length - fretted.length;
  const strings = places.map(({ string }) => string).sort((a, b) => a - b);
  const skipped =
    (strings.at(-1) ?? 0) - (strings[0] ?? 0) + 1 - strings.length;
  return {
    hand: lowest,
    cost:
      span * 0.5 +
      lowest * 0.12 +
      fingers(fretted, lowest) * 0.15 +
      skipped * 0.1 +
      // An open string rings on under a hand up the neck and cannot be bent or muted by it.
      open * (lowest > 4 ? 0.5 : 0),
  };
}

/** Ways to play the notes together, easiest first. */
function fingerings(
  { pitches, weights }: Pick<Grab, "pitches" | "weights">,
  strings: readonly number[],
  capo: number,
): Fingering[] {
  const count = strings.length;
  const options = pitches.map((pitch) =>
    strings.flatMap((open, i) => {
      const fret = pitch - open - capo;
      return fret >= 0 && fret <= MAX_FRET - capo
        ? [{ string: count - i, fret }]
        : [];
    }),
  );
  const found: Fingering[] = [];
  const walk = (
    index: number,
    places: Fingering["places"],
    dropped: number,
  ) => {
    const taken = places.filter((place) => place !== null);
    // Cheap test on the way: a shape too wide does not get narrower.
    const { hand, cost } = shapeCost(taken);
    if (cost === Infinity) {
      return;
    }
    if (index === pitches.length) {
      if (taken.length > 0) {
        found.push({ places, hand, cost: cost + dropped });
      }
      return;
    }
    for (const place of options[index] ?? []) {
      if (!taken.some(({ string }) => string === place.string)) {
        walk(index + 1, [...places, place], dropped);
      }
    }
    // Only drop a note when the shapes that keep it all are too hard to hold.
    if (dropped < maxDropped) {
      walk(
        index + 1,
        [...places, null],
        dropped + DROP_COST * (0.5 + (weights[index] ?? 1)),
      );
    }
  };
  let maxDropped = 0;
  for (let tries = 0; found.length === 0 && tries <= pitches.length; tries++) {
    walk(0, [], 0);
    maxDropped += DROP_COST * 1.5;
  }
  return found.sort((a, b) => a.cost - b.cost).slice(0, MAX_CANDIDATES);
}

/**
 * Strings and frets for a line of notes on `strings` (open strings as MIDI notes, thickest
 * first): every grab can be held, and the hand moves along the neck as little as it can. Notes
 * out of reach are `null`. `cost` compares tunings and capos.
 */
export function fretGrabs(
  grabs: readonly Grab[],
  strings: readonly number[],
  capo = 0,
): { notes: (TabNote | null)[][]; cost: number } {
  const known = new Map<string, Fingering[]>();
  type Step = {
    options: Fingering[];
    costs: number[];
    from: number[];
    /** Where the hand is: an open string leaves it where it was. */
    hands: number[];
  };
  const steps: Step[] = [];
  let previous: Step | null = null;

  for (const grab of grabs) {
    const key = grab.pitches.join();
    let options = known.get(key);
    if (!options) {
      options = fingerings(grab, strings, capo);
      known.set(key, options);
    }
    const step: Step = { options, costs: [], from: [], hands: [] };
    // After a pause the hand has time to go anywhere.
    const hurry = 1 / (0.5 + Math.min(4, grab.gap));
    for (const option of options) {
      let best = previous ? Infinity : 0;
      let from = -1;
      previous?.options.forEach((_, i) => {
        const cost =
          (previous?.costs[i] ?? 0) +
          moveCost(previous?.hands[i] ?? 0, option.hand) * hurry;
        if (cost < best) {
          best = cost;
          from = i;
        }
      });
      step.costs.push(best + option.cost);
      step.from.push(from);
      step.hands.push(option.hand || (previous?.hands[from] ?? 0));
    }
    if (options.length > 0) {
      previous = step;
    }
    steps.push(step);
  }

  const notes: (TabNote | null)[][] = grabs.map(({ pitches }) =>
    pitches.map(() => null),
  );
  const total = previous ? Math.min(...previous.costs) : 0;
  let pick = previous ? previous.costs.indexOf(total) : -1;
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    const option = step?.options[pick];
    if (!step || step.options.length === 0 || !option) {
      continue;
    }
    notes[i] = option.places.map(
      (place) => place && { ...place, tie: false, effects: {} },
    );
    pick = step.from[pick] ?? -1;
  }
  return { notes, cost: total };
}

function moveCost(from: number, to: number): number {
  if (from === 0 || to === 0) {
    return 0;
  }
  const distance = Math.abs(from - to);
  return distance <= 1 ? distance * 0.3 : distance * 0.6;
}
