import { OPEN_STRING_MIDI } from "../guitar-synth";
import { voicingFor } from "../voicing";
import { type FollowFrame, LOWEST_MIDI, PITCH_COUNT } from "./features";
import type { Costs, Ear } from "./tracker";
import type { FollowEvent } from "./types";

/** Harmonics of a string in semitones above it, and how strong they are in `pitches`. */
const HARMONICS = [
  [0, 0.8],
  [12, 1],
  [19, 0.7],
  [24, 0.5],
  [28, 0.35],
  [31, 0.3],
  [34, 0.2],
  [36, 0.2],
] as const;
/** Share of the score that comes from what a stroke added to the notes still ringing. */
const NEW_WEIGHT = 0.6;
const FULL_MISMATCH = 0.45;
const UNCLEAR_SCORE = 0.3;
const CLEAR_RANGE = 0.3;
/** The window is half filled with the new note from here on… */
const LISTEN_FROM_SEC = 0.04;
/** …and a note has said what it is by here. */
const LISTEN_TO_SEC = 0.13;
/** Weight of the rest of a long note, per second. */
const RINGING_PER_SEC = 0.4;
const LOWEST_NOTE = 38;
const HIGHEST_NOTE = 86;
const MEMORY = 4;

export const NOTE_COSTS: Costs = {
  next: 0,
  early: 0.5,
  noOnset: 0.6,
  stay: 0.35,
  overstay: 0,
  skip: 0.7,
  line: 1.7,
  section: 1.7,
  anywhere: 2.5,
  showJump: 0.4,
  mergeEqual: false,
  lost: 7,
};

/** Compares the sound with the notes of a tab and with every other single note. */
export class NoteEar implements Ear {
  mismatch = new Float64Array(0);
  private readonly sounds: Float32Array[] = [];
  private readonly known = new Map<string, number>();
  private readonly notes = Array.from(
    { length: HIGHEST_NOTE - LOWEST_NOTE + 1 },
    (_, i) => template([LOWEST_NOTE + i]),
  );
  /** Pitches of the last frames in absolute terms, the newest at `at`. */
  private readonly recent = Array.from(
    { length: MEMORY },
    () => new Float32Array(PITCH_COUNT),
  );
  private at = 0;
  private readonly ringing = new Float32Array(PITCH_COUNT);
  private readonly added = new Float32Array(PITCH_COUNT);
  private readonly whole = new Float32Array(PITCH_COUNT);
  private onsetAge = Infinity;

  constructor(
    private readonly capo = 0,
    private readonly strings: readonly number[] = OPEN_STRING_MIDI,
  ) {}

  soundOf({ pitches: written, chord }: FollowEvent): number {
    const pitches = written ?? (chord ? this.shapeOf(chord) : []);
    if (pitches.length === 0) {
      return -1;
    }
    const key = pitches.join();
    let index = this.known.get(key);
    if (index === undefined) {
      index = this.sounds.push(template(pitches)) - 1;
      this.known.set(key, index);
      this.mismatch = new Float64Array(this.sounds.length);
    }
    return index;
  }

  private shapeOf(chord: string): number[] {
    return (voicingFor(chord, this.strings) ?? []).flatMap((fret, i) =>
      fret === null ? [] : [this.strings[i] + fret + this.capo],
    );
  }

  listen(
    frame: FollowFrame,
    { sinceOnset, dt }: { sinceOnset: number; dt: number },
  ): { weight: number; clarity: number; chord: string | null } {
    const { recent, ringing, added, whole, sounds, notes, mismatch } = this;
    if (sinceOnset < this.onsetAge) {
      // A new stroke: remember what rang before it, from before the window saw it.
      ringing.set(recent[(this.at + 1) % MEMORY]);
    }
    this.onsetAge = sinceOnset;
    this.at = (this.at + 1) % MEMORY;
    const now = recent[this.at];
    for (let i = 0; i < PITCH_COUNT; i++) {
      now[i] = frame.pitches[i] * frame.strength;
      whole[i] = now[i];
      added[i] = Math.max(0, now[i] - ringing[i]);
    }
    if (frame.silent || sinceOnset < LISTEN_FROM_SEC) {
      return { weight: 0, clarity: 0, chord: null };
    }
    unit(whole);
    unit(added);
    let best = 0;
    for (const note of notes) {
      best = Math.max(best, this.match(note));
    }
    for (let i = 0; i < sounds.length; i++) {
      mismatch[i] = this.match(sounds[i]);
      best = Math.max(best, mismatch[i]);
    }
    for (let i = 0; i < sounds.length; i++) {
      mismatch[i] = Math.min(1, (best - mismatch[i]) / FULL_MISMATCH);
    }
    const clarity = Math.max(
      0,
      Math.min(1, (best - UNCLEAR_SCORE) / CLEAR_RANGE),
    );
    const rate =
      sinceOnset < LISTEN_TO_SEC
        ? 1 / (LISTEN_TO_SEC - LISTEN_FROM_SEC)
        : RINGING_PER_SEC;
    return { weight: dt * rate * clarity, clarity, chord: null };
  }

  private match(sound: Float32Array): number {
    let whole = 0;
    let added = 0;
    for (let i = 0; i < PITCH_COUNT; i++) {
      whole += this.whole[i] * sound[i];
      added += this.added[i] * sound[i];
    }
    return (1 - NEW_WEIGHT) * whole + NEW_WEIGHT * added;
  }
}

function template(pitches: readonly number[]): Float32Array {
  const out = new Float32Array(PITCH_COUNT);
  for (const pitch of pitches) {
    for (const [interval, strength] of HARMONICS) {
      const index = pitch + interval - LOWEST_MIDI;
      if (index >= 0 && index < PITCH_COUNT) {
        out[index] = Math.max(out[index], strength);
      }
    }
  }
  unit(out);
  return out;
}

function unit(values: Float32Array) {
  let sum = 0;
  for (const value of values) {
    sum += value * value;
  }
  const norm = Math.sqrt(sum);
  if (norm > 1e-9) {
    for (let i = 0; i < values.length; i++) {
      values[i] /= norm;
    }
  }
}
