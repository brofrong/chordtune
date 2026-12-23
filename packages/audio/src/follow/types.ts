export type FollowMode = "chords" | "notes";

/** One thing the player is about to play: a chord or the notes struck together. */
export type FollowEvent = {
  id: number;
  /** Start and length in beats (quarter notes) from the start of the song. */
  beat: number;
  beats: number;
  /** As written in the song: the capo raises it. */
  chord?: string;
  /** Sounding pitches as MIDI notes, the capo included. */
  pitches?: number[];
  section?: number;
  line?: number;
};

/**
 * `silent`: nothing is heard. `waiting`: something sounds but the song stands still, before the
 * first chord or in a pause. `lost`: the player plays something that fits nowhere.
 */
export type FollowStatus = "waiting" | "following" | "lost" | "silent";

export type FollowState = {
  eventId: number;
  /** Runs on between events and stops at the next one until it is heard. */
  beat: number;
  confidence: number;
  status: FollowStatus;
  heard: { chord: string | null; pitches: number[] };
};
