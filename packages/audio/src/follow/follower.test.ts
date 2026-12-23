import { describe, expect, test } from "bun:test";

import { mulberry32 } from "../random";
import { followTake, recordTake, scoreTake, summarize } from "./bench/run";
import { NOTE_SCENARIOS, type Scenario, SCENARIOS } from "./bench/scenarios";
import { songOf, SONGS } from "./bench/songs";
import { createFollower } from "./follower";
import { createListener } from "./listener";

function measure(list: readonly Scenario[], name: string, songs?: string[]) {
  const scenario = list.find((candidate) => candidate.name === name);
  if (!scenario) {
    throw new Error(`no scenario ${name}`);
  }
  return summarize(
    (songs ?? scenario.songs).map((song) =>
      scoreTake(recordTake(scenario, song, 1)),
    ),
  );
}

describe("following chords", () => {
  test("keeps up with steady strumming", () => {
    const result = measure(SCENARIOS, "steady", ["common", "close"]);
    expect(result.near).toBeGreaterThan(0.98);
    expect(result.medianLatencyMs).toBeLessThan(350);
  });

  test("counts bars of the same chord by the clock", () => {
    const result = measure(SCENARIOS, "tempo drift ±15%", ["held"]);
    expect(result.near).toBeGreaterThan(0.95);
  });

  test("waits in a pause and goes on after it", () => {
    const result = measure(SCENARIOS, "pauses 4 s", ["common", "held"]);
    expect(result.near).toBeGreaterThan(0.95);
    expect(result.silentMoves).toBe(0);
  });

  test("hears the guitar under a voice", () => {
    const result = measure(SCENARIOS, "singing", ["common", "rich"]);
    expect(result.near).toBeGreaterThan(0.95);
  });

  test("finds a line played again within two bars", () => {
    const result = measure(SCENARIOS, "restart line, pause", ["common"]);
    expect(result.lost).toBe(0);
    expect(result.recoveryEvents).toBeLessThan(2);
  });
});

describe("following notes", () => {
  test("skips a missed note instead of going back", () => {
    const missed = 18;
    const take = recordTake(
      {
        name: "one note missed",
        mode: "notes",
        songs: ["picking"],
        play: (events) =>
          events.flatMap((_, event) => (event === missed ? [] : [{ event }])),
      },
      "picking",
      1,
    );
    const places = followTake(take).map((state) => state.eventId);
    const backwards = places.filter((id, i) => id < (places[i - 1] ?? 0));
    expect(backwards).toEqual([]);
    expect(scoreTake(take).recoveries[0]?.seconds).toBeLessThan(0.4);
  });

  test("starts with the first note, not with the hiss before it", () => {
    const result = measure(NOTE_SCENARIOS, "detuned, noisy", ["picking"]);
    expect(result.near).toBeGreaterThan(0.98);
    expect(result.silentMoves).toBe(0);
  });

  test("goes note by note through a riff", () => {
    const result = measure(NOTE_SCENARIOS, "steady", ["low", "picking"]);
    expect(result.near).toBeGreaterThan(0.98);
  });
});

test("a song without events does not break the follower", () => {
  const follower = createFollower({ events: [], mode: "chords" });
  const state = follower.push({
    time: 0.02,
    level: 0,
    silent: true,
    flux: 0,
    pitches: new Float32Array(60),
    strength: 0,
    steady: 0,
    tuning: 0,
  });
  expect(state.eventId).toBe(-1);
});

describe("listening to samples", () => {
  const RATE = 48000;
  const events = songOf(SONGS.common);
  const chunks = (samples: Float32Array) =>
    Array.from({ length: Math.ceil(samples.length / 2048) }, (_, i) =>
      samples.subarray(i * 2048, (i + 1) * 2048),
    );

  test("tells the place about 20 times a second", () => {
    const listener = createListener(RATE, { events, mode: "chords" });
    const states = chunks(new Float32Array(RATE * 2)).flatMap((chunk) =>
      listener.push(chunk),
    );
    expect(states.length).toBeGreaterThan(36);
    expect(states.length).toBeLessThan(62);
    expect(states.at(-1)?.status).toBe("silent");
  });

  test("a noisy room does not move the song", () => {
    const listener = createListener(RATE, { events, mode: "chords" });
    const rng = mulberry32(5);
    const noise = Float32Array.from(
      { length: RATE * 6 },
      () => (rng() - 0.5) * 0.03,
    );
    for (const state of chunks(noise).flatMap((chunk) =>
      listener.push(chunk),
    )) {
      expect(state.eventId).toBe(events[0].id);
      expect(state.heard.pitches).toEqual([]);
    }
  });

  test("goes where it is told", () => {
    const listener = createListener(RATE, { events, mode: "chords" });
    listener.seek(events[5].id);
    const [state] = listener.push(new Float32Array(2048));
    expect(state.eventId).toBe(events[5].id);
    expect(state.beat).toBe(events[5].beat);
    listener.reset();
    expect(listener.push(new Float32Array(2048))[0].eventId).toBe(events[0].id);
  });
});
