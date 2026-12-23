import { describe, expect, test } from "bun:test";

import {
  type AnalyzerSettings,
  DEFAULT_ANALYZER_SETTINGS,
  TunerAnalyzer,
  type TunerFrame,
} from "./analyzer";
import { centsBetween, midiToHz } from "./pitch";
import {
  listNoteFixtures,
  noteFromFilename,
  readNoteFixture,
  sineWave,
} from "./test-utils/wav";
import {
  addHum,
  addNoise,
  addPluck,
  type Pluck,
  pluckTruth,
} from "./tuner-bench/synth";
import { findTuning, getInstrument, nearestString } from "./tunings";

const CHUNK = 512;

function feed(analyzer: TunerAnalyzer, samples: Float32Array): TunerFrame[] {
  const frames: TunerFrame[] = [];
  for (let i = 0; i < samples.length; i += CHUNK) {
    frames.push(...analyzer.push(samples.subarray(i, i + CHUNK)));
  }
  return frames;
}

function pluck(string: Pluck, seconds: number): Float32Array {
  const samples = new Float32Array(Math.round(seconds * 48000));
  addPluck(samples, string);
  return samples;
}

/** Runs a scene and answers what was on the screen at a moment. */
function tune(samples: Float32Array, range: Partial<AnalyzerSettings> = {}) {
  const analyzer = new TunerAnalyzer(48000, {
    ...DEFAULT_ANALYZER_SETTINGS,
    ...range,
  });
  const frames: { at: number; frame: TunerFrame }[] = [];
  for (let i = 0; i < samples.length; i += CHUNK) {
    for (const frame of analyzer.push(samples.subarray(i, i + CHUNK))) {
      frames.push({ at: (i + CHUNK) / 48000, frame });
    }
  }
  const last = (at: number) =>
    frames.findLast((entry) => entry.at <= at)?.frame ?? null;
  return {
    frames,
    reading: (at: number) => {
      const note = last(at)?.note;
      return note ? `${note.name}${note.octave}` : null;
    },
    cents: (at: number, hz: number) =>
      centsBetween(last(at)?.frequency ?? 1, hz),
  };
}

describe("TunerAnalyzer", () => {
  test("emits one frame per hop", () => {
    const analyzer = new TunerAnalyzer(48000);
    const frames = feed(analyzer, sineWave(440, 48000, analyzer.hopSize * 5));
    expect(frames.length).toBe(5);
  });

  test("tracks a continuous 440 Hz sine fed in worklet-sized chunks", () => {
    const analyzer = new TunerAnalyzer(48000);
    const frames = feed(analyzer, sineWave(440, 48000, 48000));
    const voiced = frames.filter((frame) => frame.frequency != null);
    expect(voiced.length).toBeGreaterThan(5);
    for (const frame of voiced) {
      expect(frame.note?.name).toBe("A");
      expect(Math.abs(frame.note?.cents ?? 99)).toBeLessThan(1);
    }
  });

  test("reports cents against a calibrated A4", () => {
    const analyzer = new TunerAnalyzer(48000, {
      ...DEFAULT_ANALYZER_SETTINGS,
      a4: 432,
    });
    const frames = feed(analyzer, sineWave(432, 48000, 48000));
    const last = frames.at(-1);
    expect(last?.note?.name).toBe("A");
    expect(Math.abs(last?.note?.cents ?? 99)).toBeLessThan(1);
  });

  test("hears the low B of a bass", () => {
    const { reading } = tune(pluck({ hz: midiToHz(23), at: 0.3 }, 1.5), {
      minHz: getInstrument("bass").minHz,
      maxHz: getInstrument("bass").maxHz,
    });
    expect(reading(1.4)).toBe("B0");
  });

  test("reads a pluck within a fifth of a second and to a fraction of a cent", () => {
    for (const midi of [40, 45, 50, 55, 59, 64]) {
      const string = { hz: midiToHz(midi) * 2 ** (17 / 1200), at: 0.5 };
      const { cents, frames } = tune(pluck(string, 2.5));
      const first = frames.find(({ frame }) => frame.frequency != null);
      expect(first?.at).toBeLessThan(0.7);
      expect(Math.abs(cents(2.4, pluckTruth(string, 0)))).toBeLessThan(0.5);
    }
  });

  test("follows a peg being turned", () => {
    const string = { hz: midiToHz(45), at: 0.3, turnCents: -50, turnSec: 1 };
    const { cents } = tune(pluck(string, 3));
    expect(cents(0.8, midiToHz(45))).toBeLessThan(-40);
    expect(Math.abs(cents(2.4, midiToHz(45)))).toBeLessThan(1);
  });

  test("the next string takes over while the last one rings", () => {
    const samples = pluck({ hz: midiToHz(40), at: 0.3 }, 3);
    addPluck(samples, { hz: midiToHz(45), at: 1.6, seed: 4 });
    const { reading, frames } = tune(samples);
    expect(reading(1.5)).toBe("E2");
    expect(reading(2)).toBe("A2");
    expect(frames.filter(({ frame }) => frame.attack)).toHaveLength(2);
  });

  test("a dying note never turns into its own octave", () => {
    const samples = pluck({ hz: midiToHz(55), at: 0.3, level: 0.02 }, 8);
    addNoise(samples, 0.0004);
    const names = new Set(
      tune(samples).frames.flatMap(({ frame }) =>
        frame.note ? [`${frame.note.name}${frame.note.octave}`] : [],
      ),
    );
    expect([...names]).toEqual(["G3"]);
  });

  test("stays silent in a noisy room and next to humming mains", () => {
    const noise = new Float32Array(48000 * 4);
    addNoise(noise, 0.01);
    const hum = new Float32Array(48000 * 4);
    addNoise(hum, 0.0002);
    addHum(hum, 0.002);
    for (const samples of [noise, hum]) {
      const voiced = tune(samples).frames.filter(
        ({ frame }) => frame.frequency != null,
      );
      expect(voiced).toHaveLength(0);
    }
  });

  test("includes debug data only when asked", () => {
    const plain = new TunerAnalyzer(48000);
    expect(feed(plain, sineWave(220, 48000, 8192)).at(-1)?.debug).toBeNull();

    const debug = new TunerAnalyzer(48000, {
      ...DEFAULT_ANALYZER_SETTINGS,
      debug: true,
    });
    const frame = feed(debug, sineWave(220, 48000, 8192)).at(-1);
    expect(frame?.debug?.spectrum.length).toBeGreaterThan(0);
    expect(frame?.debug?.waveform.length).toBeGreaterThan(0);
    expect(frame?.debug?.strongestHz).toBeCloseTo(220, -1);
  });

  const standard = findTuning("guitar", "standard");
  for (const file of listNoteFixtures()) {
    const expected = noteFromFilename(file);

    test(`${file}: nearest standard string is ${expected} while it rings`, async () => {
      const { sampleRate, samples } = await readNoteFixture(file);
      const analyzer = new TunerAnalyzer(sampleRate);
      const voiced = feed(analyzer, samples).filter(
        (frame) => frame.frequency != null,
      );
      expect(voiced.length).toBeGreaterThan(100);

      const matches = voiced.filter((frame) => {
        const match = nearestString(
          frame.frequency as number,
          standard.strings,
        );
        const label = `${frame.note?.name}${frame.note?.octave}`;
        return (
          match != null && label === expected && Math.abs(match.cents) < 50
        );
      });
      expect(matches.length / voiced.length).toBe(1);
    });
  }
});
