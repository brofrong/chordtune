import type { FollowFrame } from "./features";
import {
  chordProfile,
  COMMON_CHORDS,
  createProfile,
  matchProfiles,
  pitchesProfile,
  type Profile,
  profileOf,
} from "./templates";
import type { Costs, Ear } from "./tracker";
import type { FollowEvent } from "./types";

/** Score difference that counts as a completely different chord. */
const FULL_MISMATCH = 0.7;
/** The best score at which a frame starts to say something, and how far from there to certainty. */
const UNCLEAR_SCORE = 0.35;
const CLEAR_RANGE = 0.45;

export const CHORD_COSTS: Costs = {
  next: 0.04,
  early: 0.55,
  noOnset: 0.45,
  stay: 0,
  overstay: 0.12,
  skip: 1.3,
  line: 2.1,
  section: 2.3,
  anywhere: 3,
  showJump: 0.4,
  mergeEqual: true,
  lost: 7,
};

/** Compares the sound with the chords of the song and with every other major and minor chord. */
export class ChordEar implements Ear {
  mismatch = new Float64Array(0);
  private readonly profiles: Profile[] = [];
  private readonly labels: (string | null)[] = [];
  private readonly known = new Map<string, number>();
  private readonly heard = createProfile();

  constructor(
    private readonly capo = 0,
    private readonly strings?: readonly number[],
  ) {}

  soundOf({ chord, pitches }: FollowEvent): number {
    const key = chord ?? pitches?.join();
    if (!key) {
      return -1;
    }
    const known = this.known.get(key);
    if (known !== undefined) {
      return known;
    }
    const profile = chord
      ? chordProfile(chord, this.capo, this.strings)
      : pitchesProfile(pitches ?? []);
    const index = profile ? this.profiles.push(profile) - 1 : -1;
    if (profile) {
      this.labels.push(chord ?? null);
      this.mismatch = new Float64Array(this.profiles.length);
    }
    this.known.set(key, index);
    return index;
  }

  listen(
    frame: FollowFrame,
    { dt, beatSec }: { dt: number; beatSec: number },
  ): { weight: number; clarity: number; chord: string | null } {
    if (frame.silent) {
      return { weight: 0, clarity: 0, chord: null };
    }
    const { heard, profiles, mismatch } = this;
    profileOf(frame.pitches, heard);
    let best = 0;
    let chord: string | null = null;
    for (const common of COMMON_CHORDS) {
      const score = matchProfiles(heard, common.profile);
      if (score > best) {
        best = score;
        chord = common.label;
      }
    }
    for (let i = 0; i < profiles.length; i++) {
      mismatch[i] = matchProfiles(heard, profiles[i]);
      if (mismatch[i] > best) {
        best = mismatch[i];
        chord = this.labels[i] ?? chord;
      }
    }
    for (let i = 0; i < profiles.length; i++) {
      mismatch[i] = Math.min(1, (best - mismatch[i]) / FULL_MISMATCH);
    }
    const clarity = Math.max(
      0,
      Math.min(1, (best - UNCLEAR_SCORE) / CLEAR_RANGE),
    );
    return { weight: (dt / beatSec) * clarity, clarity, chord };
  }
}
