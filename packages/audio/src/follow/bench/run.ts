import { FeatureExtractor, type FollowFrame } from "../features";
import { createFollower } from "../follower";
import { perform, type Performance } from "./perform";
import { playedOf, type Scenario, songEvents } from "./scenarios";
import { median, type Score, score, type Tracked } from "./score";

const CHUNK = 512;

export type Take = {
  scenario: Scenario;
  song: string;
  seed: number;
  performance: Omit<Performance, "samples">;
  frames: FollowFrame[];
};

/** Plays a scenario and analyses the sound; the slow part, independent of the follower. */
export function recordTake(
  scenario: Scenario,
  song: string,
  seed: number,
): Take {
  const events = songEvents(scenario, song);
  const { samples, ...performance } = perform({
    events,
    played: playedOf(scenario, events, seed),
    bpm: 100,
    seed,
    ...scenario.options,
  });
  const extractor = new FeatureExtractor(performance.sampleRate);
  const frames: FollowFrame[] = [];
  for (let i = 0; i < samples.length; i += CHUNK) {
    frames.push(...extractor.push(samples.subarray(i, i + CHUNK)));
  }
  return { scenario, song, seed, performance, frames };
}

export function followTake({ scenario, song, frames }: Take): Tracked[] {
  const follower = createFollower({
    events: songEvents(scenario, song),
    mode: scenario.mode,
    capo: scenario.options?.capo,
    bpm: scenario.toldBpm ?? scenario.options?.bpm ?? 100,
  });
  return frames.map((frame) => ({
    ...follower.push(frame),
    time: frame.time,
  }));
}

export function scoreTake(take: Take): Score {
  return score(take.performance, followTake(take));
}

export type Summary = {
  near: number;
  exact: number;
  medianLatencyMs: number;
  p90LatencyMs: number;
  missed: number;
  silentMoves: number;
  /** Median seconds and events to recover, and how many jumps never did. */
  recoverySec: number;
  recoveryEvents: number;
  lost: number;
  jumps: number;
};

export function summarize(scores: readonly Score[]): Summary {
  const latencies = scores.flatMap((s) => s.latencies);
  const missed = scores.reduce((sum, s) => sum + s.missed, 0);
  const recoveries = scores.flatMap((s) => s.recoveries);
  const found = recoveries.filter((r) => r !== null);
  return {
    near: scores.reduce((sum, s) => sum + s.near, 0) / scores.length,
    exact: scores.reduce((sum, s) => sum + s.exact, 0) / scores.length,
    medianLatencyMs: Math.round(median(latencies) * 1000),
    p90LatencyMs: Math.round(
      (latencies.toSorted((a, b) => a - b)[
        Math.floor(latencies.length * 0.9)
      ] ?? Number.NaN) * 1000,
    ),
    missed: missed / Math.max(1, missed + latencies.length),
    silentMoves: scores.reduce((sum, s) => sum + s.silentMoves, 0),
    recoverySec: median(found.map((r) => r.seconds)),
    recoveryEvents: median(found.map((r) => r.events)),
    lost: recoveries.length - found.length,
    jumps: recoveries.length,
  };
}
