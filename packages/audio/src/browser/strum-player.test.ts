import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import type { ScheduledNote } from "../strum-schedule";
import { createStrumPlayer } from "./strum-player";

/** Just enough Web Audio to see when each pluck is started, on a clock the test moves. */
class FakeContext {
  sampleRate = 8000;
  currentTime = 10;
  state = "running";
  destination = {};
  starts: number[] = [];
  createGain() {
    const param = {
      value: 1,
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      setTargetAtTime() {},
    };
    return { gain: param, connect() {}, disconnect() {} };
  }
  createBuffer() {
    return { copyToChannel() {} };
  }
  createBufferSource() {
    return {
      buffer: null,
      onended: null,
      connect() {},
      stop() {},
      start: (when: number) => this.starts.push(when),
    };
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

const note = (time: number, string = 1): ScheduledNote => ({
  time,
  midi: 64,
  string,
  gain: 1,
  muted: false,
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
    const player = createStrumPlayer();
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
    const player = createStrumPlayer();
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
    const player = createStrumPlayer();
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
    const player = createStrumPlayer();
    const run = player.play([note(0)]);
    player.stop();
    await run;
    expect(context.starts).toEqual([]);
  });
});
