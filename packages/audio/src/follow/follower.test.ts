import { describe, expect, test } from "bun:test";

import { recordTake, scoreTake, summarize } from "./bench/run";
import { NOTE_SCENARIOS, type Scenario, SCENARIOS } from "./bench/scenarios";
import { createFollower } from "./follower";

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
