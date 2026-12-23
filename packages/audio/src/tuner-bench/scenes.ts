import { readdirSync } from "node:fs";
import { join } from "node:path";

import { midiToHz } from "../pitch";
import { mulberry32 } from "../random";
import {
  decodeWavPcm16Mono,
  listNoteFixtures,
  noteFromFilename,
  readNoteFixture,
} from "../test-utils/wav";
import { referencePitch } from "./reference";
import {
  addClip,
  addHum,
  addNoise,
  addPluck,
  BENCH_RATE,
  type Pluck,
  pluckTruth,
} from "./synth";

export type SceneNote = {
  from: number;
  to: number;
  midi: number;
  /**
   * What the tuner should show, every TRUTH_STEP_SEC from the pluck; null once the note is lost
   * in the noise.
   */
  truth: (number | null)[];
};

const TRUTH_STEP_SEC = 0.05;

export function truthAt(note: SceneNote, at: number): number | null {
  const index = Math.round((at - note.from) / TRUTH_STEP_SEC);
  return (
    note.truth[Math.min(note.truth.length - 1, Math.max(0, index))] ?? null
  );
}

export type Scene = {
  group: string;
  name: string;
  rate: number;
  samples: Float32Array;
  /** Empty: nothing should be read in this scene. */
  notes: SceneNote[];
  range: { minHz: number; maxHz: number };
};

const GUITAR = { minHz: 60, maxHz: 1200 };
const STANDARD = [40, 45, 50, 55, 59, 64];
/** Below this the reference itself is a guess. */
const AUDIBLE_SNR_DB = 26;

/** Loud onsets at least two seconds apart, seconds. */
function findOnsets(samples: Float32Array, rate: number): number[] {
  const hop = Math.round(0.02 * rate);
  const db: number[] = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let sum = 0;
    for (let j = i; j < i + hop; j++) {
      sum += samples[j] ** 2;
    }
    db.push(10 * Math.log10(sum / hop + 1e-12));
  }
  const onsets: number[] = [];
  for (let i = 5; i < db.length; i++) {
    const before = Math.max(...db.slice(i - 4, i - 1));
    const at = i * 0.02;
    if (db[i] > -42 && db[i] - before > 18 && at - (onsets.at(-1) ?? -9) > 2) {
      onsets.push(at);
    }
  }
  return onsets;
}

/** Not built until it is needed: the synthesis and the reference take most of the bench. */
export type LazyScene = { group: string; name: string; build: () => Scene };

/** A recording of one string after another, with the offline estimate as the truth. */
function recorded(
  group: string,
  name: string,
  samples: Float32Array,
  rate: number,
  strings: number[],
): Scene {
  const onsets = findOnsets(samples, rate).slice(0, strings.length);
  if (onsets.length !== strings.length) {
    throw new Error(`${name}: ${onsets.length} plucks, not ${strings.length}`);
  }
  const notes = onsets.map((from, i): SceneNote => {
    const midi = strings[i];
    const to = onsets[i + 1] ?? samples.length / rate;
    const points: (number | null)[] = [];
    for (let at = from; at < to; at += TRUTH_STEP_SEC) {
      const span = at - from < 0.35 ? 0.35 : 0.8;
      const point = referencePitch(
        samples,
        rate,
        Math.max(at, from + span / 2 + 0.03),
        midiToHz(midi),
        span,
        Math.round((from + 0.03) * rate),
        Math.round((to - 0.02) * rate),
      );
      points.push(point && point.snrDb > AUDIBLE_SNR_DB ? point.hz : null);
    }
    return { from, to, midi, truth: points };
  });
  return { group, name, rate, samples, notes, range: GUITAR };
}

function plucked(
  group: string,
  name: string,
  plucks: (Pluck & { midi: number; ringSec?: number })[],
  seconds: number,
  dress: (samples: Float32Array) => void,
  range = GUITAR,
  before?: (samples: Float32Array) => void,
): Scene {
  const samples = new Float32Array(Math.round(seconds * BENCH_RATE));
  before?.(samples);
  for (const pluck of plucks) {
    addPluck(samples, pluck);
  }
  dress(samples);
  return {
    group,
    name,
    rate: BENCH_RATE,
    samples,
    range,
    notes: plucks.map((pluck, i) => {
      const to = plucks[i + 1]?.at ?? seconds;
      const ring = pluck.ringSec ?? to - pluck.at;
      return {
        from: pluck.at,
        to,
        midi: pluck.midi,
        truth: Array.from(
          { length: Math.ceil((to - pluck.at) / TRUTH_STEP_SEC) + 1 },
          (_, step) =>
            step * TRUTH_STEP_SEC <= ring
              ? pluckTruth(pluck, step * TRUTH_STEP_SEC)
              : null,
        ),
      };
    }),
  };
}

function nothing(
  group: string,
  name: string,
  seconds: number,
  dress: (samples: Float32Array) => void,
): Scene {
  const samples = new Float32Array(Math.round(seconds * BENCH_RATE));
  dress(samples);
  return { group, name, rate: BENCH_RATE, samples, notes: [], range: GUITAR };
}

function detuned(
  strings: number[],
  seed: number,
  spread: number,
  level: number,
  gap = 4,
) {
  const random = mulberry32(seed);
  return strings.map((midi, i) => ({
    midi,
    hz: midiToHz(midi) * 2 ** (((random() * 2 - 1) * spread) / 1200),
    at: 1 + i * gap,
    level: level * (0.6 + 0.8 * random()),
    inharmonicity: 3e-5 + 1.2e-4 * random(),
    seed: seed * 10 + i,
  }));
}

async function readWav(path: string) {
  return decodeWavPcm16Mono(await Bun.file(path).bytes());
}

export type SceneSources = {
  /** Folder with strings-*.wav and silence-*.wav takes. */
  takes?: string;
  /** Folder with 48 kHz recordings of people talking. */
  speech?: string;
};

export async function listScenes(sources: SceneSources): Promise<LazyScene[]> {
  const scenes: LazyScene[] = [];
  const add = <Rest extends unknown[]>(
    make: (group: string, name: string, ...rest: Rest) => Scene,
    group: string,
    name: string,
    ...rest: Rest
  ) => scenes.push({ group, name, build: () => make(group, name, ...rest) });

  for (const file of listNoteFixtures()) {
    const { sampleRate, samples } = await readNoteFixture(file);
    const label = noteFromFilename(file);
    const midi = { E2: 40, A2: 45, D3: 50, G3: 55, B3: 59, E4: 64 }[label];
    if (midi != null) {
      add(recorded, "fixtures", file, samples, sampleRate, [midi]);
    }
  }

  let room: Float32Array | null = null;
  if (sources.takes) {
    const files = readdirSync(sources.takes).sort();
    for (const file of files.filter((name) => name.endsWith(".wav"))) {
      const path = join(sources.takes, file);
      if (file.startsWith("strings-")) {
        const { sampleRate, samples } = await readWav(path);
        add(recorded, "takes", file, samples, sampleRate, STANDARD);
      } else if (file.startsWith("silence-")) {
        const { sampleRate, samples } = await readWav(path);
        room = samples;
        add(nothing, "silence", file, samples.length / sampleRate, (out) =>
          out.set(samples),
        );
      }
    }
  }

  const quiet = (samples: Float32Array) => addNoise(samples, 0.0002);
  for (const seed of [1, 2, 3]) {
    add(
      plucked,
      "synth clean",
      `seed ${seed}`,
      detuned(STANDARD, seed, 40, 0.05),
      25,
      quiet,
    );
    add(
      plucked,
      "synth faint",
      `seed ${seed}`,
      detuned(STANDARD, seed + 10, 40, 0.008),
      25,
      quiet,
    );
    add(
      plucked,
      "synth noise",
      `seed ${seed}`,
      detuned(STANDARD, seed + 20, 40, 0.04).map((pluck) => ({
        ...pluck,
        ringSec: 3,
      })),
      25,
      (samples) => addNoise(samples, 0.0025, seed),
    );
    add(
      plucked,
      "synth hum",
      `seed ${seed}`,
      detuned(STANDARD, seed + 30, 40, 0.04).map((pluck) => ({
        ...pluck,
        ringSec: 3,
      })),
      25,
      (samples) => {
        quiet(samples);
        addHum(samples, 0.0015, seed === 2 ? 60 : 50);
      },
    );
    add(
      plucked,
      "synth neighbours",
      `seed ${seed}`,
      detuned(STANDARD, seed + 40, 25, 0.05).map((pluck) => ({
        ...pluck,
        ringSec: 2.5,
      })),
      25,
      quiet,
      GUITAR,
      // The other strings answer in sympathy, a quarter as loud and no better in tune.
      (samples) => {
        for (let i = 0; i < STANDARD.length; i++) {
          for (const other of detuned(STANDARD, seed + 50 + i, 25, 0.007)) {
            if (other.midi !== STANDARD[i]) {
              addPluck(samples, { ...other, at: 1 + i * 4 });
            }
          }
        }
      },
    );
    add(
      plucked,
      "synth far detuned",
      `seed ${seed}`,
      detuned(STANDARD, seed + 60, 230, 0.05),
      25,
      quiet,
    );
    add(
      plucked,
      "synth quick",
      `seed ${seed}`,
      detuned([40, 45, 50, 55, 59, 64, 59, 55], seed + 70, 25, 0.05, 1),
      10,
      quiet,
    );
    add(
      plucked,
      "synth turning peg",
      `seed ${seed}`,
      detuned(STANDARD, seed + 100, 5, 0.05).map((pluck, i) => ({
        ...pluck,
        turnCents: i % 2 ? 45 : -60,
        turnSec: 1.5,
      })),
      25,
      quiet,
    );
    add(
      plucked,
      "synth bass",
      `seed ${seed}`,
      detuned([23, 28, 33, 38, 43], seed + 80, 40, 0.05),
      21,
      quiet,
      { minHz: 28, maxHz: 600 },
    );
    add(
      plucked,
      "synth ukulele",
      `seed ${seed}`,
      detuned([67, 60, 64, 69], seed + 90, 40, 0.05).map((pluck) => ({
        ...pluck,
        decay: 0.5,
        ringSec: 1.5,
      })),
      17,
      quiet,
      { minHz: 120, maxHz: 1400 },
    );
  }

  add(nothing, "noise only", "quiet", 20, (samples) =>
    addNoise(samples, 0.0003),
  );
  add(nothing, "noise only", "loud", 20, (samples) => addNoise(samples, 0.01));
  add(nothing, "hum only", "50 Hz", 20, (samples) => {
    addNoise(samples, 0.0002);
    addHum(samples, 0.002);
  });
  add(nothing, "hum only", "60 Hz", 20, (samples) => {
    addNoise(samples, 0.0002);
    addHum(samples, 0.002, 60);
  });

  if (sources.speech) {
    for (const file of readdirSync(sources.speech).sort()) {
      const { samples } = await readWav(join(sources.speech, file));
      add(nothing, "speech", file, samples.length / BENCH_RATE, (out) => {
        addNoise(out, 0.0003);
        addClip(out, samples, 0.1);
      });
      add(
        plucked,
        "notes + speech",
        file,
        detuned(STANDARD, 101, 30, 0.08).map((pluck) => ({
          ...pluck,
          ringSec: 2,
        })),
        25,
        (out) => {
          quiet(out);
          addClip(out, samples, 0.015);
        },
      );
    }
  }
  if (room) {
    const background = room;
    add(
      plucked,
      "synth in room",
      "room noise",
      detuned(STANDARD, 111, 40, 0.03),
      25,
      (out) => {
        for (let i = 0; i < out.length; i++) {
          out[i] += background[i % background.length];
        }
      },
    );
  }
  return scenes;
}
