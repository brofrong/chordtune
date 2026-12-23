import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import { parse, type SongPart, songTuning } from "@chordtune/chord-sheet";

import type { BandSong } from "../band/types";
import { type BandPlayer, createBandPlayer } from "./band-player";

/** Any audio node: remembers nothing but takes every call. */
const param = () => ({
  value: 1,
  setValueAtTime() {},
  linearRampToValueAtTime() {},
  setTargetAtTime() {},
  cancelScheduledValues() {},
});

type Source = { start: number; dropped: boolean; node: { buffer: Sound } };
type Sound = { duration: number } | null;
/** The metronome is always planned, only not always heard. */
const CLICK_SEC = 0.12;

class FakeContext {
  sampleRate = 8000;
  currentTime = 10;
  outputLatency = 0;
  state = "running";
  destination = {};
  sources: Source[] = [];
  private node<T extends object>(more: T = {} as T) {
    const node = {
      connect: (to: unknown) => to,
      disconnect() {},
      gain: param(),
      frequency: param(),
      pan: param(),
      threshold: param(),
      knee: param(),
      ratio: param(),
      attack: param(),
      release: param(),
      playbackRate: param(),
    };
    return Object.assign(node, more);
  }
  createGain = () => this.node();
  createBiquadFilter = () => this.node();
  createConvolver = () => this.node();
  createWaveShaper = () => this.node();
  createStereoPanner = () => this.node();
  createDynamicsCompressor = () => this.node();
  createOscillator = () => this.node({ start() {}, stop() {} });
  createBuffer = (_channels: number, length: number, rate: number) => ({
    length,
    duration: length / rate,
    copyToChannel() {},
  });
  createBufferSource = () => {
    const node = this.node({
      buffer: null as Sound,
      start: (at: number) => {
        source.start = at;
        this.sources.push(source);
      },
      stop: (at?: number) => {
        source.dropped ||= at === undefined;
      },
    });
    const source: Source = { start: NaN, dropped: false, node };
    return node;
  };
  onStateChange: (() => void) | null = null;
  addEventListener(_type: string, listener: () => void) {
    this.onStateChange = listener;
  }
  removeEventListener() {
    this.onStateChange = null;
  }
  async resume() {}
}

const context = new FakeContext();
const saved = {
  document: globalThis.document,
  BiquadFilterNode: globalThis.BiquadFilterNode,
  fetch: globalThis.fetch,
};

const part: SongPart = {
  id: "guitar-1",
  name: "Guitar",
  instrument: "guitar",
  program: 25,
  strings: [40, 45, 50, 55, 59, 64],
  capo: 0,
  volume: 0.8,
  pan: 0,
  preset: null,
  source:
    ":4 0.6 1.6 2.6 3.6 | 0.5 1.5 2.5 3.5 | 0.4 1.4 2.4 3.4 | 5.4 6.4 7.4 8.4",
};
/** Bars of two seconds with a note on every half. */
const song: BandSong = {
  doc: parse("${Am}").doc,
  rhythms: [],
  parts: [part],
  bpm: 120,
  sound: { capo: 0, tuning: songTuning("standard"), voicings: {} },
};

let player: BandPlayer;

function advance(seconds: number) {
  for (let left = seconds; left > 1e-9; left -= 0.05) {
    context.currentTime += Math.min(left, 0.05);
    jest.advanceTimersByTime(50);
  }
}
/** Starts of the notes that were left to sound, from `since`. */
const heard = (since = 0) =>
  context.sources
    .filter(
      ({ start, dropped, node }) =>
        !dropped &&
        start >= since - 1e-6 &&
        (node.buffer?.duration ?? 0) > CLICK_SEC,
    )
    .map(({ start }) => start);

beforeEach(async () => {
  jest.useFakeTimers();
  context.sources = [];
  context.outputLatency = 0;
  context.state = "running";
  Object.assign(globalThis, {
    document: {
      hidden: false,
      addEventListener() {},
      removeEventListener() {},
    },
    BiquadFilterNode: function () {
      return context.createBiquadFilter();
    },
    fetch: () => Promise.reject(new Error("offline")),
  });
  player = createBandPlayer(() =>
    Promise.resolve(context as unknown as AudioContext),
  );
  await player.load(song);
});

afterEach(() => {
  player.dispose();
  jest.useRealTimers();
  Object.assign(globalThis, saved);
});

describe("band player", () => {
  test("plays the notes at even times and stops at the end", async () => {
    await player.play();
    advance(8.2);
    const starts = heard();
    expect(starts).toHaveLength(16);
    starts.forEach((start, i) =>
      expect(start - starts[0]).toBeCloseTo(i * 0.5, 1),
    );
    expect(player.state).toMatchObject({ playing: false, bar: 4 });
  });

  test("a seek drops what was planned and goes on from the new place", async () => {
    await player.play();
    advance(1);
    const at = context.currentTime;
    player.seek(3);
    advance(0.45);
    // The second is planned ahead.
    const [first, second, ...more] = heard(at);
    expect(first - at).toBeLessThan(0.05);
    expect(second - first).toBeCloseTo(0.5, 1);
    expect(more).toEqual([]);
    expect(player.position().bar).toBeCloseTo(3.22, 1);
  });

  test("a loop comes round without a gap", async () => {
    player.setLoop({ from: 1, to: 2 });
    await player.play(1);
    advance(4.9);
    const starts = heard();
    expect(starts.length).toBeGreaterThanOrEqual(10);
    starts.forEach((start, i) =>
      expect(start - starts[0]).toBeCloseTo(i * 0.5, 1),
    );
    expect(player.position().bar).toBeGreaterThanOrEqual(1);
    expect(player.position().bar).toBeLessThan(2);
  });

  test("another speed never moves the place back or far ahead", async () => {
    context.outputLatency = 0.15;
    await player.play();
    advance(1);
    let last = player.position().bar;
    player.setSpeed(0.5);
    for (let i = 0; i < 20; i++) {
      const { bar, countIn } = player.position();
      expect(bar - last).toBeGreaterThanOrEqual(0);
      expect(bar - last).toBeLessThanOrEqual(0.026);
      expect(countIn).toBe(0);
      last = bar;
      advance(0.05);
    }
  });

  test("a muted track plans nothing and joins in when it is back", async () => {
    player.setTrack("guitar-1", { muted: true });
    await player.play();
    advance(1);
    expect(heard()).toHaveLength(0);
    player.setTrack("guitar-1", { muted: false });
    advance(1);
    expect(heard().length).toBeGreaterThanOrEqual(2);
  });

  test("counts in before the first note", async () => {
    player.setCountIn(1);
    const at = context.currentTime;
    await player.play(2);
    expect(player.position()).toMatchObject({ bar: 2 });
    expect(player.position().countIn).toBeCloseTo(2, 0);
    advance(2.2);
    expect(heard()[0] - at).toBeCloseTo(2, 0);
    expect(player.position().countIn).toBe(0);
  });

  test("a seek while the sounds are on their way is where it starts", async () => {
    const started = player.play(1);
    expect(player.position().bar).toBe(1);
    player.seek(3);
    await started;
    expect(player.position().bar).toBeCloseTo(3, 1);
    advance(0.5);
    expect(player.position().bar).toBeGreaterThan(3);
  });

  test("a seek during the count-in ends it", async () => {
    player.setCountIn(1);
    await player.play(2);
    player.seek(1);
    expect(player.position().countIn).toBe(0);
  });

  test("says when the system took the sound away, until it plays again", async () => {
    await player.play();
    advance(1);
    context.state = "interrupted";
    context.onStateChange?.();
    expect(player.state).toMatchObject({ playing: false, interrupted: true });
    context.state = "running";
    await player.play();
    expect(player.state).toMatchObject({ playing: true, interrupted: false });
    player.pause();
    expect(player.state.interrupted).toBe(false);
  });
});
