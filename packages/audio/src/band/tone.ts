import type { BandNote } from "./types";

/** Sound of one recording or one rendered note, kept once for everything that plays it. */
export type Sample = {
  key: string;
  rate: number;
  /** Seconds between which it repeats for as long as the note is held. */
  loop: readonly [number, number] | null;
  read(): Float32Array<ArrayBuffer>;
};

/** One voice of a note. A piano key is one, a layered pad may be more. */
export type Tone = {
  sample: Sample;
  /** Playback rate that brings the sample to the pitch of the note. */
  rate: number;
  gain: number;
  attack: number;
  /** Time constant of the fall from full level to `sustain` after the attack. */
  decay: number;
  sustain: number;
  /** Time in which a released note is gone. */
  release: number;
  /** Lowpass for softer hits; `null` leaves the sound alone. */
  cutoff: number | null;
  /** Plays to its own end, however short the note is written. */
  oneShot: boolean;
  /** Only one voice of a group sounds at a time, as an open and a closed hi-hat. */
  choke: string | null;
};

export type Instrument = {
  /** `hit` counts the hits of a track, to rotate takes. */
  tones(note: BandNote, hit: number): Tone[];
  /** Held notes are picked up in the middle when playback starts inside them. */
  sustained: boolean;
};

export const PLAIN: Omit<Tone, "sample" | "rate" | "gain"> = {
  attack: 0.002,
  decay: 0,
  sustain: 1,
  release: 0.04,
  cutoff: null,
  oneShot: false,
  choke: null,
};
