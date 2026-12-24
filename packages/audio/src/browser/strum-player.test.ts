import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import { acousticGuitar } from "../band/synth-instruments";
import { scheduleChord, type ScheduledNote } from "../strum-schedule";
import { createStrumPlayer } from "./strum-player";

const madeUp = async () => acousticGuitar;

type Event = { kind: string; value: number; at: number };

/** An AudioParam that remembers what it was told. */
class FakeParam {
  value = 1;
  events: Event[] = [];
  setValueAtTime(value: number, at: number) {
    this.events.push({ kind: "set", value, at });
  }
  linearRampToValueAtTime(value: number, at: number) {
    this.events.push({ kind: "ramp", value, at });
  }
  setTargetAtTime(value: number, at: number) {
    this.events.push({ kind: "target", value, at });
  }
  cancelScheduledValues() {}
}

const node = () => ({ connect() {}, disconnect() {} });

/** Just enough Web Audio to see what is started and how, on a clock the test moves. */
class FakeContext {
  sampleRate = 8000;
  currentTime = 10;
  state = "running";
  destination = {};
  starts: number[] = [];
  stops: (number | undefined)[] = [];
  voices: {
    buffer: object | null;
    length: number;
    rate: FakeParam;
    cutoff: number;
  }[] = [];
  filters: { frequency: FakeParam }[] = [];
  gains: FakeParam[] = [];
  /** Stands in for the time it takes to render a buffer. */
  renderSec = 0;
  createGain() {
    const gain = new FakeParam();
    this.gains.push(gain);
    return { ...node(), gain };
  }
  createBiquadFilter() {
    const filter = { ...node(), type: "", frequency: new FakeParam() };
    this.filters.push(filter);
    return filter;
  }
  createConvolver() {
    return { ...node(), buffer: null };
  }
  createWaveShaper() {
    return { ...node(), curve: null, oversample: "none" };
  }
  createBuffer(_channels: number, length: number) {
    this.currentTime += this.renderSec;
    return { length, copyToChannel() {} };
  }
  createBufferSource() {
    const source = {
      ...node(),
      buffer: null as { length: number } | null,
      playbackRate: new FakeParam(),
      onended: null,
      stop: (when?: number) => this.stops.push(when),
      start: (when: number) => {
        this.starts.push(when);
        this.voices.push({
          buffer: source.buffer,
          length: source.buffer?.length ?? 0,
          rate: source.playbackRate,
          cutoff: this.filters.at(-1)?.frequency.value ?? 0,
        });
      },
    };
    return source;
  }
  async resume() {}
}

// The module keeps one context for its lifetime, so the tests share it too.
const context = new FakeContext();
const START_DELAY = 0.05;
let frames: (() => void)[] = [];
const saved = {
  window: globalThis.window,
  AudioContext: globalThis.AudioContext,
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
};

const note = (
  time: number,
  string = 1,
  more: Partial<ScheduledNote> = {},
): ScheduledNote => ({
  time,
  midi: 64,
  string,
  gain: 1,
  muted: false,
  ...more,
});

/** Moves the audio clock and lets the player's timer and animation frame run. */
function advance(seconds: number) {
  context.currentTime += seconds;
  jest.advanceTimersByTime(50);
  for (const frame of frames.splice(0)) {
    frame();
  }
}
const ready = async () => {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
};

beforeEach(() => {
  jest.useFakeTimers();
  context.starts = [];
  context.stops = [];
  context.voices = [];
  context.gains = [];
  context.renderSec = 0;
  frames = [];
  Object.assign(globalThis, {
    window: globalThis,
    AudioContext: function () {
      return context;
    },
    requestAnimationFrame: (run: () => void) => frames.push(run),
    cancelAnimationFrame: () => {
      frames = [];
    },
  });
});
afterEach(() => {
  jest.useRealTimers();
  Object.assign(globalThis, saved);
});

describe("createStrumPlayer", () => {
  test("starts partway: earlier notes are skipped, the clock begins at the place", async () => {
    const player = createStrumPlayer(madeUp);
    const ticks: number[] = [];
    const from = context.currentTime + START_DELAY;
    void player.play([note(0), note(1), note(1.1)], {
      startSec: 1,
      durationSec: 2,
      onTick: (sec) => ticks.push(sec),
    });
    await ready();
    expect(context.starts).toEqual([from, expect.closeTo(from + 0.1, 9)]);
    advance(0);
    expect(ticks.at(-1)).toBe(1);
    advance(0.5 + START_DELAY);
    expect(ticks.at(-1)).toBeCloseTo(1.5, 9);
    player.stop();
  });

  test("a score of rests still runs for its length and ends on it", async () => {
    const player = createStrumPlayer(madeUp);
    const ticks: number[] = [];
    let ended = false;
    const run = player
      .play([], { durationSec: 1, onTick: (sec) => ticks.push(sec) })
      .then(() => {
        ended = true;
      });
    await ready();
    advance(0.5 + START_DELAY);
    expect(ticks.at(-1)).toBeCloseTo(0.5, 9);
    expect(ended).toBe(false);
    advance(0.6);
    await run;
    expect(ticks.at(-1)).toBe(1);
  });

  test("a loop entered partway comes back to its beginning", async () => {
    const player = createStrumPlayer(madeUp);
    const ticks: number[] = [];
    const zero = context.currentTime + START_DELAY - 1.5;
    void player.play([note(0), note(1)], {
      startSec: 1.5,
      durationSec: 2,
      loopSec: 2,
      onTick: (sec) => ticks.push(sec),
    });
    await ready();
    expect(context.starts).toEqual([]);
    advance(0.4);
    expect(context.starts).toEqual([expect.closeTo(zero + 2, 9)]);
    advance(0.35);
    expect(ticks.at(-1)).toBeCloseTo(0.2, 9);
    player.stop();
  });

  test("stopped before the sound is ready, it never starts", async () => {
    const player = createStrumPlayer(madeUp);
    const run = player.play([note(0)]);
    player.stop();
    await run;
    expect(context.starts).toEqual([]);
  });

  test("a harder hit is brighter, not only louder", async () => {
    const player = createStrumPlayer(madeUp);
    void player.play([
      note(0, 1, { gain: 0.6 }),
      note(0, 2, { gain: 1 }),
      note(0, 3, { gain: 1.3 }),
    ]);
    await ready();
    const [soft, plain, hard] = context.voices.map((voice) => voice.cutoff);
    expect(plain).toBeGreaterThan((soft ?? 0) * 1.3);
    expect(hard).toBeGreaterThan((plain ?? 0) * 1.3);
    player.stop();
  });

  test("palm-muted and dead strings are short", async () => {
    const player = createStrumPlayer(madeUp);
    void player.play([
      note(0, 1),
      note(0, 2, { muted: true }),
      note(0, 3, { muted: true, dead: true }),
    ]);
    await ready();
    const [open, palm, dead] = context.voices.map((voice) => voice.length);
    expect(palm).toBeLessThan((open ?? 0) / 2);
    expect(dead).toBeLessThan(palm ?? 0);
    player.stop();
  });

  test("a bend moves the pitch from the moment of the attack", async () => {
    const player = createStrumPlayer(madeUp);
    const from = context.currentTime + START_DELAY;
    void player.play([
      note(0, 1, {
        bend: [
          { time: 0, semitones: 0 },
          { time: 0.3, semitones: 12 },
        ],
      }),
      note(0.1, 2),
    ]);
    await ready();
    const [bent, plain] = context.voices.map((voice) => voice.rate.events);
    expect(bent?.[0]).toEqual({
      kind: "set",
      value: 1,
      at: expect.closeTo(from, 9),
    });
    expect(bent?.at(-1)).toEqual({
      kind: "ramp",
      value: 2,
      at: expect.closeTo(from + 0.3, 9),
    });
    expect(plain).toEqual([]);
    player.stop();
  });

  test("stopping fades out instead of cutting the wave", async () => {
    const player = createStrumPlayer(madeUp);
    void player.play([note(0)]);
    await ready();
    advance(0.5);
    const now = context.currentTime;
    player.stop();
    expect(context.stops).toHaveLength(1);
    expect(context.stops[0]).toBeGreaterThan(now + 0.01);
    expect(
      context.gains.some((gain) =>
        gain.events.some(
          (event) =>
            event.value === 0 &&
            event.at > now &&
            event.at <= (context.stops[0] ?? 0),
        ),
      ),
    ).toBe(true);
  });

  test("rendering the first strum does not make it late", async () => {
    context.renderSec = 0.02;
    const player = createStrumPlayer(madeUp);
    // Pitches no other test has rendered yet.
    void player.play(
      [1, 2, 3, 4, 5, 6].map((n) => note(0, n, { midi: 70 + n })),
    );
    await ready();
    expect(context.starts).toHaveLength(6);
    expect(Math.min(...context.starts)).toBeGreaterThanOrEqual(
      context.currentTime,
    );
    player.stop();
  });

  test("a string hit again lets the old sound go", async () => {
    const player = createStrumPlayer(madeUp);
    const from = context.currentTime + START_DELAY;
    void player.play([note(0, 1), note(0.1, 1), note(0.1, 2)]);
    await ready();
    expect(context.stops).toHaveLength(1);
    expect(context.stops[0]).toBeGreaterThan(from + 0.1);
    expect(context.stops[0]).toBeLessThan(from + 0.3);
    player.stop();
  });

  test("a slap cuts every ringing string at once, including basses left by an upstroke", async () => {
    const player = createStrumPlayer(madeUp);
    const at = context.currentTime + START_DELAY + 0.1;
    void player.play([
      note(0, 6),
      note(0, 4),
      note(0, 1),
      note(0.1, 6, { muted: true, dead: true, dampAll: true }),
    ]);
    await ready();
    expect(context.stops).toHaveLength(3);
    expect(new Set(context.stops).size).toBe(1);
    expect(context.stops[0]).toBeGreaterThan(at);
    expect(context.stops[0]).toBeLessThan(at + 0.03);
    player.stop();
  });

  test("a single dead tab note leaves other strings ringing", async () => {
    const player = createStrumPlayer(madeUp);
    void player.play([
      note(0, 6),
      note(0, 1),
      note(0.1, 1, { muted: true, dead: true }),
    ]);
    await ready();
    expect(context.stops).toHaveLength(1);
    player.stop();
  });

  test("a loop keeps alternating the takes of a slap", async () => {
    const player = createStrumPlayer(madeUp);
    void player.play([note(0, 6, { muted: true, dead: true, dampAll: true })], {
      loopSec: 0.5,
    });
    await ready();
    advance(0.5);
    advance(0.5);
    expect(context.voices).toHaveLength(3);
    expect(new Set(context.voices.map(({ buffer }) => buffer)).size).toBe(3);
    player.stop();
  });

  test("changing to Am stops a stray low E but keeps the common high E until picked", async () => {
    const player = createStrumPlayer(madeUp);
    const [first] = scheduleChord(
      {
        kind: "chord",
        chord: "Am",
        rhythm: null,
        tempo: null,
        bar: 0,
        start: 0,
        length: 1,
        section: 0,
        line: 0,
        item: 0,
      },
      [],
      { bpm: 90 },
      0.1,
    ).steps[0].notes;
    void player.play([note(0, 6, { midi: 40 }), note(0, 1), first]);
    await ready();
    expect(context.stops).toHaveLength(1);
    player.stop();
  });
});
