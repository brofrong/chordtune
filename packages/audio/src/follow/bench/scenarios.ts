import { mulberry32 } from "../../random";
import type { FollowEvent, FollowMode } from "../types";
import type { PerformOptions, Played } from "./perform";
import { riffOf, RIFFS, songOf, SONGS } from "./songs";

export type Scenario = {
  name: string;
  mode: FollowMode;
  songs: readonly string[];
  /** Order of play; straight through when missing. */
  play?: (events: FollowEvent[], rng: () => number) => Played[];
  options?: Partial<PerformOptions>;
  /** Tempo of the song the follower is told, against the one that is played. */
  toldBpm?: number;
};

const straight = (events: readonly FollowEvent[]): Played[] =>
  events.map((_, event) => ({ event }));

const WRONG = ["A", "Em", "G#m", "A#", "F#", "Cm", "D", "C"];

function lineStarts(events: readonly FollowEvent[]): number[] {
  return events.flatMap((event, i) =>
    i === 0 || events[i - 1].line !== event.line ? [i] : [],
  );
}

/** Plays into line `line`, stops after `after` events and goes on from event `to`. */
function broken(
  events: readonly FollowEvent[],
  stops: { at: number; to: number; pause: number }[],
): Played[] {
  const played: Played[] = [];
  let from = 0;
  let pause = 0;
  for (const stop of [...stops, null]) {
    for (let event = from; event < (stop?.at ?? events.length); event++) {
      played.push({ event, pause });
      pause = 0;
    }
    if (stop) {
      from = stop.to;
      pause = stop.pause;
    }
  }
  return played;
}

const restarts = (pause: number) => (events: FollowEvent[]) => {
  const starts = lineStarts(events);
  const half = Math.ceil((starts[2] - starts[1]) / 2);
  return broken(events, [
    { at: starts[1] + half + 1, to: starts[1], pause },
    { at: starts[3] + half, to: starts[3], pause },
  ]);
};

const CHORD_SONGS = Object.keys(SONGS);
const DISTINCT = ["common", "close", "rich"];

export const SCENARIOS: Scenario[] = [
  { name: "steady", mode: "chords", songs: CHORD_SONGS },
  {
    name: "tempo drift ±15%",
    mode: "chords",
    songs: CHORD_SONGS,
    options: { drift: 0.15, jitter: 0.04 },
  },
  {
    name: "practice at 60% tempo",
    mode: "chords",
    songs: CHORD_SONGS,
    options: { bpm: 60 },
    toldBpm: 100,
  },
  {
    name: "one strum a bar",
    mode: "chords",
    songs: ["common", "close", "held", "rich"],
    options: { pattern: "bar" },
  },
  {
    name: "chords picked",
    mode: "chords",
    songs: CHORD_SONGS,
    options: { pattern: "pick" },
  },
  {
    name: "muted strums",
    mode: "chords",
    songs: CHORD_SONGS,
    options: { pattern: "muted" },
  },
  {
    name: "pauses 4 s",
    mode: "chords",
    songs: CHORD_SONGS,
    play: (events) =>
      events.map((_, event) => ({ event, pause: event % 7 === 5 ? 4 : 0 })),
  },
  {
    name: "wrong chords 12%",
    mode: "chords",
    songs: DISTINCT,
    play: (events, rng) =>
      events.map((_, event) =>
        event > 1 && rng() < 0.12
          ? { event, wrong: WRONG[Math.floor(rng() * WRONG.length)] }
          : { event },
      ),
  },
  {
    name: "restart line, pause",
    mode: "chords",
    songs: DISTINCT,
    play: restarts(1.5),
  },
  {
    name: "restart line, no pause",
    mode: "chords",
    songs: DISTINCT,
    play: restarts(0),
  },
  {
    name: "skip a line",
    mode: "chords",
    songs: DISTINCT,
    play: (events) => {
      const starts = lineStarts(events);
      return broken(events, [{ at: starts[2], to: starts[3], pause: 0 }]);
    },
  },
  {
    name: "repeat a section",
    mode: "chords",
    songs: DISTINCT,
    play: (events) => {
      const starts = lineStarts(events);
      return broken(events, [{ at: starts[4], to: starts[2], pause: 0 }]);
    },
  },
  {
    name: "detuned −35 cents",
    mode: "chords",
    songs: CHORD_SONGS,
    options: { detuneCents: -35 },
  },
  {
    name: "capo 3",
    mode: "chords",
    songs: CHORD_SONGS,
    options: { capo: 3 },
  },
  {
    name: "noisy room",
    mode: "chords",
    songs: CHORD_SONGS,
    options: { noise: 0.006 },
  },
  {
    name: "singing",
    mode: "chords",
    songs: CHORD_SONGS,
    options: { voice: 0.06 },
  },
  {
    name: "singing, everything",
    mode: "chords",
    songs: DISTINCT,
    options: {
      voice: 0.06,
      noise: 0.002,
      drift: 0.1,
      jitter: 0.03,
      detuneCents: 20,
    },
    play: restarts(1.5),
  },
];

const ALL_RIFFS = Object.keys(RIFFS);
const midBreaks = (pause: number) => (events: FollowEvent[]) => {
  const starts = lineStarts(events);
  return broken(events, [
    { at: starts[1] + 4, to: starts[1], pause },
    { at: starts[3], to: starts[2], pause },
  ]);
};

export const NOTE_SCENARIOS: Scenario[] = [
  { name: "steady", mode: "notes", songs: ALL_RIFFS },
  {
    name: "fast, 8 notes a second",
    mode: "notes",
    songs: ALL_RIFFS,
    options: { bpm: 240, jitter: 0.02 },
  },
  {
    name: "drift, half tempo",
    mode: "notes",
    songs: ALL_RIFFS,
    options: { bpm: 55, drift: 0.15, jitter: 0.05 },
    toldBpm: 100,
  },
  {
    name: "pauses 4 s",
    mode: "notes",
    songs: ALL_RIFFS,
    play: (events) =>
      events.map((_, event) => ({ event, pause: event % 11 === 9 ? 4 : 0 })),
  },
  {
    name: "wrong notes 10%",
    mode: "notes",
    songs: ALL_RIFFS,
    play: (events, rng) =>
      events.map(({ pitches }, event) =>
        event > 1 && rng() < 0.1
          ? {
              event,
              wrong: String((pitches?.[0] ?? 45) + (rng() < 0.5 ? 1 : 2)),
            }
          : { event },
      ),
  },
  {
    name: "missed notes 8%",
    mode: "notes",
    songs: ALL_RIFFS,
    play: (events, rng) =>
      events.flatMap((_, event) =>
        event > 1 && rng() < 0.08 ? [] : [{ event }],
      ),
  },
  {
    name: "notes struck twice 8%",
    mode: "notes",
    songs: ALL_RIFFS,
    play: (events, rng) =>
      events.flatMap((_, event) =>
        event > 1 && rng() < 0.08 ? [{ event }, { event }] : [{ event }],
      ),
  },
  {
    name: "restart, pause",
    mode: "notes",
    songs: ALL_RIFFS,
    play: midBreaks(1.5),
  },
  {
    name: "restart, no pause",
    mode: "notes",
    songs: ALL_RIFFS,
    play: midBreaks(0),
  },
  {
    name: "detuned, noisy",
    mode: "notes",
    songs: ALL_RIFFS,
    options: { detuneCents: -30, noise: 0.004 },
  },
  {
    name: "singing",
    mode: "notes",
    songs: ALL_RIFFS,
    options: { voice: 0.03 },
  },
];

export function songEvents(scenario: Scenario, song: string): FollowEvent[] {
  return scenario.mode === "notes"
    ? riffOf(RIFFS[song as keyof typeof RIFFS])
    : songOf(SONGS[song as keyof typeof SONGS]);
}

export function playedOf(
  scenario: Scenario,
  events: FollowEvent[],
  seed: number,
): Played[] {
  return (scenario.play ?? straight)(events, mulberry32(seed * 101));
}
