import { isChord, parseChord, pitchClass } from "../chord";
import {
  addNote,
  chordFamily,
  chordScore,
  chordsOfBar,
  type Chroma,
  emptyChroma,
  emptyHarmony,
  type Harmony,
  joined,
  NO_CHORD,
} from "../harmony";
import type { DraftChord, DraftTrack } from "../score-draft";
import type { Grid } from "./grid";

/** What a change of chord inside a bar costs, in beats of surely heard chords it must explain. */
const SPLIT_COST: Record<number, number> = { 1: 0, 2: 0.8, 3: 1.8, 4: 2.2 };
/** A variant (`Am7` among `Am`) heard for less than this share of its family is noise. */
const VARIANT_SHARE = 0.25;
const UNSURE = 0.65;
const RARE_SPLITS = 0.12;
const INERTIA = 0.6;
/** A chord sounding for less of the song than this is not one to correct others with. */
const COMMON_SHARE = 0.04;
/** How much better another chord must fit the notes to win over the one heard. */
const OVERRULE = 0.25;
/** The same for half a bar, where a passing note weighs more. */
const OVERRULE_HALF = 0.35;
/** A third this much weaker than its root is a guess. */
const FAINT_THIRD = 0.3;

type BeatChord = { chord: string; weight: number } | null;

/** Which numbers of evenly spread chords a bar can have. */
function divisions(beats: number): number[] {
  if (beats % 4 === 0) {
    return [1, 2, 4];
  }
  return beats % 3 === 0 && beats <= 3 ? [1, 2, 3] : [1, 2];
}

/** Rare and unsure variants of a chord give way to the family's usual one. */
function steadyChords(chords: readonly DraftChord[]): DraftChord[] {
  const families = new Map<string, Map<string, number>>();
  for (const { chord, startBeat, endBeat, confidence } of chords) {
    const family = chordFamily(chord);
    if (family === null) {
      continue;
    }
    const variants = families.get(family) ?? new Map<string, number>();
    variants.set(
      chord,
      (variants.get(chord) ?? 0) + (endBeat - startBeat) * confidence,
    );
    families.set(family, variants);
  }
  return chords.map((entry) => {
    const variants = families.get(chordFamily(entry.chord) ?? "");
    if (!variants) {
      return entry;
    }
    const total = [...variants.values()].reduce((sum, value) => sum + value, 0);
    const [usual] = [...variants].sort((a, b) => b[1] - a[1]);
    const share = (variants.get(entry.chord) ?? 0) / total;
    return usual && (share < VARIANT_SHARE || entry.confidence < UNSURE)
      ? { ...entry, chord: usual[0] }
      : entry;
  });
}

/**
 * A chord whose third hardly sounds (a riff on the root and the fifth) takes the third of the
 * key: in G minor it is Cm, not C.
 */
function inKey(
  chords: readonly DraftChord[],
  listen: Listen,
  key: string | null,
): DraftChord[] {
  const home = key === null ? null : parseChord(key);
  if (!home) {
    return [...chords];
  }
  // Notes of a minor key are those of the major three semitones up.
  const tonic = pitchClass(home.root) + (home.suffix.startsWith("m") ? 3 : 0);
  const isIn = (pc: number) =>
    [0, 2, 4, 5, 7, 9, 11].includes((((pc - tonic) % 12) + 12) % 12);

  const sums = new Map<string, Chroma>();
  for (const { chord, startBeat, endBeat } of chords) {
    const sum = sums.get(chord) ?? emptyChroma();
    listen(startBeat, endBeat).chroma.forEach((weight, pc) => {
      sum[pc] = (sum[pc] ?? 0) + weight;
    });
    sums.set(chord, sum);
  }
  const flipped = new Map<string, string>();
  for (const [name, chroma] of sums) {
    const chord = parseChord(name);
    const minor = chord?.suffix.startsWith("m") ?? false;
    if (!chord || !["", "m", "7", "m7"].includes(chord.suffix)) {
      continue;
    }
    const root = pitchClass(chord.root);
    const third = (root + (minor ? 3 : 4)) % 12;
    const other = (root + (minor ? 4 : 3)) % 12;
    const at = (pc: number) => chroma[pc] ?? 0;
    if (
      !isIn(third) &&
      isIn(other) &&
      at(root) > 0 &&
      at(third) < FAINT_THIRD * at(root) &&
      at(third) < 2 * at(other)
    ) {
      const suffix = minor ? chord.suffix.slice(1) : `m${chord.suffix}`;
      flipped.set(
        name,
        `${chord.root}${suffix}${chord.bass ? `/${chord.bass}` : ""}`,
      );
    }
  }
  return chords.map((entry) => ({
    ...entry,
    chord: flipped.get(entry.chord) ?? entry.chord,
  }));
}

type Listen = (fromBeat: number, toBeat: number) => Harmony;

/** What the band but the singer and the drummer plays between two beats. */
function listener(tracks: readonly DraftTrack[]): Listen {
  const notes = tracks
    .filter(({ instrument }) => !["drums", "vocals"].includes(instrument))
    .flatMap(({ instrument, notes: played }) =>
      played.map((note) => ({
        ...note,
        isBass: instrument === "bass" || undefined,
      })),
    )
    .sort((a, b) => a.startBeat - b.startBeat);
  const longest = notes.reduce(
    (most, note) => Math.max(most, note.endBeat - note.startBeat),
    0,
  );
  return (from, to) => {
    const harmony = emptyHarmony();
    let low = 0;
    let high = notes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((notes[middle]?.startBeat ?? 0) < from - longest) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    for (let i = low; i < notes.length; i++) {
      const note = notes[i];
      if (!note || note.startBeat >= to) {
        break;
      }
      const length =
        Math.min(note.endBeat, to) - Math.max(note.startBeat, from);
      if (length > 0) {
        addNote(harmony, note.pitch, length * note.velocity, note.isBass);
      }
    }
    return harmony;
  };
}

/**
 * Chords of every bar, evenly spread over it: one, two, or one a beat when they really change
 * that often. What the transcriber heard is snapped to that; a hole in it is filled with the
 * chord before, with what the notes outline, or with `NO_CHORD`.
 */
export function barChords(
  grid: Grid,
  heard: readonly DraftChord[],
  tracks: readonly DraftTrack[],
  key: string | null = null,
): string[][] {
  const listen = listener(tracks);
  const chords = inKey(
    steadyChords(heard.filter(({ chord }) => isChord(chord))),
    listen,
    key,
  );
  let cursor = 0;

  const chordAt = (from: number, to: number): BeatChord => {
    while ((chords[cursor]?.endBeat ?? Infinity) <= from) {
      cursor++;
    }
    let best: BeatChord = null;
    let longest = 0;
    for (let i = cursor; i < chords.length; i++) {
      const entry = chords[i] as DraftChord;
      if (entry.startBeat >= to) {
        break;
      }
      const length =
        Math.min(entry.endBeat, to) - Math.max(entry.startBeat, from);
      if (length > longest) {
        longest = length;
        best = { chord: entry.chord, weight: 0.3 + 0.7 * entry.confidence };
      }
    }
    return longest >= (to - from) / 2 ? best : null;
  };

  const heardBeats = grid.bars.map((bar) =>
    Array.from({ length: bar.beats }, (_, i) =>
      chordAt(bar.from + i, bar.from + i + 1),
    ),
  );
  // A song that changes chords inside of bars does it often; once or twice is a slip of the ear.
  const split = heardBeats.filter(
    (beats) => spread(beats, divisions(beats.length)).length > 1,
  ).length;
  const strictness = split < RARE_SPLITS * heardBeats.length ? 2 : 1;

  const common = commonChords(chords);
  const result: string[][] = [];
  let previous: string | null = null;
  for (const [index, bar] of grid.bars.entries()) {
    const beats = heardBeats[index] ?? [];
    const silent = beats.filter((beat) => beat === null).length;
    const halves = bar.beats % 2 === 0 ? 2 : 1;
    const size = bar.beats / halves;
    const harmony = Array.from({ length: halves }, (_, i) =>
      listen(bar.from + i * size, bar.from + (i + 1) * size),
    );
    let chosen: string[];
    if (silent > beats.length / 2) {
      const isEmpty = harmony.every(({ chroma }) =>
        chroma.every((weight) => weight === 0),
      );
      const near = beats.find((beat) => beat !== null)?.chord;
      // A lone unclear bar goes on with the chord it stands in.
      chosen = near
        ? [near]
        : (chordsOfBar(harmony) ?? [
            isEmpty ? NO_CHORD : (previous ?? NO_CHORD),
          ]);
    } else {
      chosen = corrected(
        spread(beats, divisions(bar.beats), strictness, previous),
        harmony,
        common,
        strictness,
      );
    }
    result.push(chosen);
    previous = chosen.at(-1) ?? previous;
  }
  return result;
}

/** Chords the song is made of, without the ones heard once. */
function commonChords(chords: readonly DraftChord[]): string[] {
  const lengths = new Map<string, number>();
  let total = 0;
  for (const { chord, startBeat, endBeat } of chords) {
    lengths.set(chord, (lengths.get(chord) ?? 0) + endBeat - startBeat);
    total += endBeat - startBeat;
  }
  return [...lengths]
    .filter(([, length]) => length > COMMON_SHARE * total)
    .map(([chord]) => chord);
}

/**
 * The ear holds a chord too long when the next one shares notes with it. Where the notes of the
 * parts plainly say another chord of the song, they are right.
 */
function corrected(
  heard: string[],
  halves: readonly Harmony[],
  common: readonly string[],
  strictness: number,
): string[] {
  if (heard.length > halves.length) {
    return heard;
  }
  const better = (notes: Harmony, own: string, margin: number): string => {
    let best = {
      chord: own,
      score: (chordScore(notes, own) ?? Infinity) + margin,
    };
    for (const chord of common) {
      const score = chordScore(notes, chord) ?? 0;
      if (score > best.score && chordFamily(chord) !== chordFamily(own)) {
        best = { chord, score };
      }
    }
    return best.chord;
  };
  const [first = ""] = heard;
  if (heard.length === 1) {
    const whole = better(joined(halves), first, OVERRULE);
    if (whole !== first) {
      return [whole];
    }
  }
  const chords = halves.map((notes, i) =>
    better(
      notes,
      heard[Math.floor((i * heard.length) / halves.length)] ?? first,
      OVERRULE_HALF * strictness,
    ),
  );
  return chords.every((chord) => chord === chords[0])
    ? chords.slice(0, 1)
    : chords;
}

/** The number of evenly spread chords, and the chords, that explain the beats best. */
function spread(
  beats: readonly BeatChord[],
  counts: number[],
  strictness = 1,
  previous: string | null = null,
): string[] {
  let best: { chords: string[]; cost: number } | null = null;
  for (const count of counts) {
    const size = beats.length / count;
    const chords: string[] = [];
    let cost = (SPLIT_COST[count] ?? 0) * strictness;
    for (let part = 0; part < count; part++) {
      const weights = new Map<string, number>();
      let total = 0;
      beats.forEach((beat, i) => {
        // A beat may lie in two parts: three beats split in two.
        const share =
          Math.min(i + 1, (part + 1) * size) - Math.max(i, part * size);
        if (beat && share > 0) {
          const weight = beat.weight * share;
          weights.set(beat.chord, (weights.get(beat.chord) ?? 0) + weight);
          total += weight;
        }
      });
      // When a bar is half and half, the change most likely came early.
      const pull = (chord: string) =>
        count === 1 && chord === previous ? INERTIA : 0;
      const [top] = [...weights].sort(
        (a, b) => b[1] + pull(b[0]) - a[1] - pull(a[0]),
      );
      chords.push(top?.[0] ?? chords.at(-1) ?? "");
      cost += Math.min(total / 2, total - (top?.[1] ?? 0));
    }
    if (chords.includes("")) {
      continue;
    }
    if (!best || cost < best.cost - 1e-9) {
      best = { chords, cost };
    }
  }
  const chords = best?.chords ?? [NO_CHORD];
  return chords.every((chord) => chord === chords[0])
    ? chords.slice(0, 1)
    : chords;
}
