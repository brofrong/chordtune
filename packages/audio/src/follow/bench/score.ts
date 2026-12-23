import type { FollowState } from "../types";
import type { Performance } from "./perform";

export type Tracked = FollowState & { time: number };

export type Score = {
  /** Share of the playing time the position was within one event of the truth. */
  near: number;
  exact: number;
  /** Seconds from the first stroke of the next event to the position moving there. */
  latencies: number[];
  /** Changes never shown while the event lasted. */
  missed: number;
  /** Times the position moved to another event with nobody playing. */
  silentMoves: number;
  /** Seconds and events until the position is right again, for each jump; null if never. */
  recoveries: ({ seconds: number; events: number } | null)[];
};

/** Early by this much is the clock running into the next event of the same chord: no fault. */
const RING_SEC = 0.6;

export function score(
  { truth, pauses, end }: Pick<Performance, "truth" | "pauses" | "end">,
  states: readonly Tracked[],
  indexOf: (eventId: number) => number = (id) => id,
): Score {
  let near = 0;
  let exact = 0;
  let total = 0;
  let at = 0;
  for (const state of states) {
    if (state.time < truth[0].time + 0.3 || state.time > end) {
      continue;
    }
    while (at + 1 < truth.length && truth[at + 1].time <= state.time) {
      at += 1;
    }
    const off = Math.abs(indexOf(state.eventId) - truth[at].event);
    total += 1;
    near += off <= 1 ? 1 : 0;
    exact += off === 0 ? 1 : 0;
  }

  const latencies: number[] = [];
  const recoveries: Score["recoveries"] = [];
  let missed = 0;
  truth.forEach(({ time, event }, i) => {
    if (i === 0) {
      return;
    }
    const next = truth[i + 1]?.time ?? end;
    if (event !== truth[i - 1].event + 1) {
      recoveries.push(recovery(truth, i, end, states, indexOf));
      return;
    }
    const before = states.findLast((state) => state.time <= time);
    if (before && indexOf(before.eventId) === event) {
      latencies.push(0);
      return;
    }
    const seen = states.find(
      (state) =>
        state.time > time &&
        state.time < next &&
        indexOf(state.eventId) === event,
    );
    if (seen) {
      latencies.push(seen.time - time);
    } else {
      missed += 1;
    }
  });

  let silentMoves = 0;
  const gaps = [...pauses, { from: 0, to: truth[0].time }];
  for (const { from, to } of gaps) {
    let last: number | null = null;
    for (const state of states) {
      if (state.time < from + (from > 0 ? RING_SEC : 0) || state.time > to) {
        continue;
      }
      if (last !== null && state.eventId !== last) {
        silentMoves += 1;
      }
      last = state.eventId;
    }
  }
  return {
    near: near / Math.max(1, total),
    exact: exact / Math.max(1, total),
    latencies,
    missed,
    silentMoves,
    recoveries,
  };
}

/** Right again means right for the next second as well. */
function recovery(
  truth: Performance["truth"],
  from: number,
  end: number,
  states: readonly Tracked[],
  indexOf: (eventId: number) => number,
): { seconds: number; events: number } | null {
  const start = truth[from].time;
  let since: { time: number; events: number } | null = null;
  let at = from;
  for (const state of states) {
    if (state.time < start) {
      continue;
    }
    if (state.time > end) {
      break;
    }
    while (at + 1 < truth.length && truth[at + 1].time <= state.time) {
      at += 1;
      if (truth[at].event !== truth[at - 1].event + 1) {
        return since && { seconds: since.time - start, events: since.events };
      }
    }
    const right = Math.abs(indexOf(state.eventId) - truth[at].event) === 0;
    if (!right) {
      // A late change of chord is not a new loss.
      if (since && state.time - truth[at].time > 0.6) {
        since = null;
      }
      continue;
    }
    since ??= { time: state.time, events: at - from };
    if (state.time - since.time > 1.5) {
      break;
    }
  }
  return since && { seconds: since.time - start, events: since.events };
}

export function median(values: readonly number[]): number {
  if (values.length === 0) {
    return Number.NaN;
  }
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
