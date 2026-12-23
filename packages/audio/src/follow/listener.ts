import { FeatureExtractor } from "./features";
import { createFollower, type FollowerOptions } from "./follower";
import type { FollowState } from "./types";

/** Two analysis frames make 21–24 states a second, enough for a screen to move smoothly. */
const FRAMES_PER_STATE = 2;

export type Listener = {
  /** Feeds captured sound; returns the states worth showing, usually none or one. */
  push(chunk: Float32Array): FollowState[];
  seek(eventId: number): void;
  reset(): void;
};

/** The whole way from microphone samples to the place in the song. */
export function createListener(
  sampleRate: number,
  options: FollowerOptions,
): Listener {
  const extractor = new FeatureExtractor(sampleRate, options);
  const follower = createFollower(options);
  let waiting = 0;
  let last: FollowState | null = null;
  return {
    push(chunk) {
      const states: FollowState[] = [];
      for (const frame of extractor.push(chunk)) {
        const state = follower.push(frame);
        waiting += 1;
        // News does not wait for its turn.
        const news =
          last?.eventId !== state.eventId || last.status !== state.status;
        if (news || waiting >= FRAMES_PER_STATE) {
          states.push(state);
          last = state;
          waiting = 0;
        }
      }
      return states;
    },
    seek: (eventId) => follower.seek(eventId),
    reset: () => follower.reset(),
  };
}
