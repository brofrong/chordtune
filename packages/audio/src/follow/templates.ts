import {
  type ChordTones,
  chordTones,
  parseChord,
} from "@chordtune/chord-sheet";

import { pitchClassNames } from "../chords";
import { OPEN_STRING_MIDI } from "../guitar-synth";
import { voicingFor } from "../voicing";
import { LOWEST_MIDI, PITCH_COUNT } from "./features";

/** Up to here a pitch counts as the bass, from here up as the harmony; the edge is both. */
const BASS_TOP = 50;
const BASS_WEIGHT = 0.4;
/** How much the shape's doubled notes matter against the bare set of chord tones. */
const SHAPE_WEIGHT = 0.3;
/** Third and fifth harmonics of a string land on the fifth and the major third. */
const OVERTONES = [
  [0, 1],
  [7, 0.35],
  [4, 0.15],
] as const;

/** Pitch-class profiles with the mean removed, so noise spread over all classes scores zero. */
export type Profile = { harmony: Float32Array; bass: Float32Array };

export function createProfile(): Profile {
  return { harmony: new Float32Array(12), bass: new Float32Array(12) };
}

/** Folds the pitches of a frame into a profile. */
export function profileOf(pitches: Float32Array, out: Profile): void {
  out.harmony.fill(0);
  out.bass.fill(0);
  for (let i = 0; i < PITCH_COUNT; i++) {
    const midi = i + LOWEST_MIDI;
    if (midi >= BASS_TOP) {
      out.harmony[midi % 12] += pitches[i];
    }
    if (midi <= BASS_TOP) {
      out.bass[midi % 12] += pitches[i];
    }
  }
  normalize(out.harmony);
  normalize(out.bass);
}

/** Profile of a chord as written, `shift` semitones up; null when it is not a chord. */
export function chordProfile(
  raw: string,
  shift = 0,
  strings: readonly number[] = OPEN_STRING_MIDI,
): Profile | null {
  const chord = parseChord(raw);
  if (!chord) {
    return null;
  }
  const frets = voicingFor(raw, strings);
  const shape = frets
    ? frets.flatMap((fret, i) => (fret === null ? [] : [strings[i] + fret]))
    : [];
  return tonesProfile(chordTones(chord), shape, shift);
}

/** Profile of notes struck together, for a tab in the middle of a song with chords. */
export function pitchesProfile(pitches: readonly number[]): Profile {
  const lowest = Math.min(...pitches);
  const intervals = new Set(pitches.map((pitch) => (pitch - lowest) % 12));
  return tonesProfile(
    { root: lowest % 12, bass: null, intervals: [...intervals] },
    [],
    0,
  );
}

function tonesProfile(
  { root, bass, intervals }: ChordTones,
  shape: number[],
  shift: number,
): Profile {
  const profile = createProfile();
  const move = ((shift % 12) + 12) % 12;
  const shapeWeight = shape.length > 0 ? SHAPE_WEIGHT : 0;
  for (const interval of intervals) {
    addTone(profile.harmony, root + interval + move, 1 - shapeWeight);
  }
  for (const midi of shape) {
    addTone(
      profile.harmony,
      midi + move,
      (shapeWeight * intervals.length) / shape.length,
    );
  }
  addTone(profile.bass, (bass ?? root) + move, 1);
  normalize(profile.harmony);
  normalize(profile.bass);
  return profile;
}

/** Every major and minor chord: what the player may be playing instead of the song. */
export const COMMON_CHORDS: readonly { label: string; profile: Profile }[] =
  pitchClassNames.flatMap((name, root) =>
    ["", "m"].map((suffix) => ({
      label: name + suffix,
      profile: tonesProfile(
        { root, bass: null, intervals: suffix ? [0, 3, 7] : [0, 4, 7] },
        [],
        0,
      ),
    })),
  );

/** Similarity of two profiles, about −0.5…1.4. */
export function matchProfiles(a: Profile, b: Profile): number {
  let harmony = 0;
  let bass = 0;
  for (let i = 0; i < 12; i++) {
    harmony += a.harmony[i] * b.harmony[i];
    bass += a.bass[i] * b.bass[i];
  }
  return harmony + BASS_WEIGHT * bass;
}

function addTone(out: Float32Array, tone: number, weight: number) {
  for (const [interval, strength] of OVERTONES) {
    out[(tone + interval) % 12] += weight * strength;
  }
}

function normalize(values: Float32Array) {
  let mean = 0;
  for (const value of values) {
    mean += value / values.length;
  }
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    values[i] -= mean;
    sum += values[i] * values[i];
  }
  const norm = Math.sqrt(sum);
  if (norm > 1e-9) {
    for (let i = 0; i < values.length; i++) {
      values[i] /= norm;
    }
  }
}
