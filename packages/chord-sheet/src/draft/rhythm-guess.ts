import {
  type Rhythm,
  rhythmFromPreset,
  type RhythmKind,
  type TimeSignature,
} from "../rhythm";
import { RHYTHM_PRESETS, type RhythmPreset } from "../rhythm-presets";
import { type BarHits, TICKS } from "./quantise";

/** Below this the guitar plays something else than any pattern we know. */
const MIN_LIKENESS = 0.35;
/** Doubled patterns are for slow songs: they must fit clearly better. */
const DOUBLE_PENALTY = 0.08;
/** A guitar heard in fewer of the bars says nothing about the song. */
const MIN_PLAYED = 0.25;
const SIXTEENTH = TICKS / 4;
/** A bar slower than this, in quarters a minute, has room for the pattern twice. */
const SLOW_TEMPO = 76;
const FAST_TEMPO = 165;

function preset(id: string): RhythmPreset {
  return RHYTHM_PRESETS.find(
    (candidate) => candidate.id === id,
  ) as RhythmPreset;
}

/** The pattern played twice a bar. */
function doubled(rhythm: RhythmPreset): RhythmPreset {
  return { ...rhythm, steps: [...rhythm.steps, ...rhythm.steps] };
}

/** The one strumming pattern everyone knows for a song of this time and tempo. */
export function commonStrum(
  time: TimeSignature,
  tempo: number,
  key = "A",
): Rhythm {
  if (time === "3/4") {
    return rhythmFromPreset(preset("waltz"), key);
  }
  if (time === "6/8") {
    return rhythmFromPreset(preset("six-eight"), key);
  }
  if (tempo >= FAST_TEMPO) {
    return rhythmFromPreset(preset("down-4"), key);
  }
  const six = preset("six");
  return rhythmFromPreset(tempo < SLOW_TEMPO ? doubled(six) : six, key);
}

/** How alike two profiles are: 1 the same places of the bar, 0 nothing in common. */
function likeness(a: readonly number[], b: readonly number[]): number {
  const mean = (list: readonly number[]) =>
    list.reduce((sum, value) => sum + value, 0) / list.length;
  const [meanA, meanB] = [mean(a), mean(b)];
  let dot = 0;
  let squareA = 0;
  let squareB = 0;
  a.forEach((value, i) => {
    const x = value - meanA;
    const y = (b[i] ?? 0) - meanB;
    dot += x * y;
    squareA += x * x;
    squareB += y * y;
  });
  return dot / (Math.sqrt(squareA * squareB) || 1);
}

/**
 * The preset whose strokes fall where the guitar does, `null` when none is close. Many notes at
 * once are strums, single notes are picking.
 */
export function guessRhythm(
  bars: readonly BarHits[],
  time: TimeSignature,
  tempo: number,
  key = "A",
): Rhythm | null {
  const quarters = time === "4/4" ? 4 : 3;
  const slots = quarters * 4;
  const profile = Array.from({ length: slots }, () => 0);
  let hits = 0;
  let strums = 0;
  let played = 0;
  for (const bar of bars) {
    if (bar.ticks !== quarters * TICKS || bar.hits.length === 0) {
      continue;
    }
    played++;
    for (const hit of bar.hits) {
      const slot = Math.min(slots - 1, Math.round(hit.at / SIXTEENTH));
      profile[slot] = (profile[slot] ?? 0) + 1;
      hits++;
      strums += hit.notes.length >= 3 ? 1 : 0;
    }
  }
  if (played < Math.max(4, MIN_PLAYED * bars.length)) {
    return null;
  }
  const kind: RhythmKind = strums / hits > 0.35 ? "strum" : "pick";
  let best: { rhythm: RhythmPreset; score: number } | null = null;
  for (const candidate of RHYTHM_PRESETS) {
    if (candidate.time !== time || candidate.kind !== kind) {
      continue;
    }
    for (const rhythm of time === "4/4"
      ? [candidate, doubled(candidate)]
      : [candidate]) {
      const step = slots / rhythm.steps.length;
      if (step < 1) {
        continue;
      }
      const shape = profile.map((_, slot) =>
        slot % step === 0 && rhythm.steps[slot / step] ? 1 : 0,
      );
      const score =
        likeness(profile, shape) -
        (rhythm === candidate ? 0 : DOUBLE_PENALTY) -
        (rhythm !== candidate && tempo > 110 ? 0.3 : 0);
      if (!best || score > best.score + 1e-9) {
        best = { rhythm, score };
      }
    }
  }
  return best && best.score >= MIN_LIKENESS
    ? rhythmFromPreset(best.rhythm, key)
    : null;
}
