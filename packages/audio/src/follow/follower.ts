import { CHORD_COSTS, ChordEar } from "./chord-ear";
import type { FollowFrame } from "./features";
import { NOTE_COSTS, NoteEar } from "./note-ear";
import { Tracker } from "./tracker";
import type { FollowEvent, FollowMode, FollowState } from "./types";

export type FollowerOptions = {
  events: readonly FollowEvent[];
  mode: FollowMode;
  /**
   * Semitones the chords sound above what is written: the capo, less for a guitar tuned down.
   * `pitches` of an event already include it.
   */
  capo?: number;
  /** Open strings that chord shapes are read against, thickest first. */
  tuning?: readonly number[];
  /** Tempo to start from; the follower learns the player's own within a few chords. */
  bpm?: number;
  /** 0…1, 0.5 by default: higher hears quieter playing and softer strokes. */
  sensitivity?: number;
};

export type Follower = {
  push(frame: FollowFrame): FollowState;
  seek(eventId: number): void;
  reset(): void;
};

/** Finds where in a known song the player is, one frame at a time. */
export function createFollower({
  events,
  mode,
  capo,
  tuning,
  bpm,
  sensitivity,
}: FollowerOptions): Follower {
  return mode === "notes"
    ? new Tracker({
        events,
        ear: new NoteEar(capo, tuning),
        costs: NOTE_COSTS,
        bpm,
      })
    : new Tracker({
        events,
        ear: new ChordEar(capo, tuning),
        costs: CHORD_COSTS,
        bpm,
        sensitivity,
      });
}
