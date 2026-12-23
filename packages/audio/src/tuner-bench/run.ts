/**
 * Scores the tuner's analyzer on recordings and made-up plucks:
 *
 *   bun packages/audio/src/tuner-bench/run.ts --takes <folder> --speech <folder>
 *
 * Takes are `strings-*.wav` (E A D G B E, one after another) and `silence-*.wav`, mono 16-bit;
 * speech is anything spoken at 48 kHz. Both are optional and stay out of the repository.
 * `--analyzer <module>` scores another TunerAnalyzer, `--verbose` prints every note, `--only`
 * keeps the groups whose name contains the text, `--cache <folder>` keeps built scenes between
 * runs (empty it after changing the synth or the reference).
 */
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { deserialize, serialize } from "node:v8";

import { DEFAULT_ANALYZER_SETTINGS, TunerAnalyzer } from "../analyzer";
import { centsBetween, midiToHz } from "../pitch";
import {
  type LazyScene,
  listScenes,
  type Scene,
  type SceneNote,
  truthAt,
} from "./scenes";

const CHUNK = 512;
/** Closer than this to the truth counts as the right reading. */
const CLOSE_CENTS = 5;
const STABLE_SEC = 0.2;

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    takes: { type: "string" },
    speech: { type: "string" },
    analyzer: { type: "string" },
    only: { type: "string" },
    cache: { type: "string" },
    verbose: { type: "boolean", default: false },
  },
});

const Analyzer: typeof TunerAnalyzer = values.analyzer
  ? (await import(resolve(values.analyzer))).TunerAnalyzer
  : TunerAnalyzer;

type Reading = { at: number; hz: number | null };

let audioSec = 0;
let cpuMs = 0;

function read(scene: Scene): Reading[] {
  const analyzer = new Analyzer(scene.rate, {
    ...DEFAULT_ANALYZER_SETTINGS,
    ...scene.range,
  });
  const readings: Reading[] = [];
  const started = performance.now();
  for (let i = 0; i + CHUNK <= scene.samples.length; i += CHUNK) {
    for (const frame of analyzer.push(scene.samples.subarray(i, i + CHUNK))) {
      readings.push({ at: (i + CHUNK) / scene.rate, hz: frame.frequency });
    }
  }
  cpuMs += performance.now() - started;
  audioSec += scene.samples.length / scene.rate;
  return readings;
}

type NoteScore = {
  /** Shares of the readings: another string's pitch, and exactly an octave or more away. */
  wrong: number;
  octave: number;
  errors: number[];
  jitter: number;
  stableMs: number | null;
  readable: number;
};

function scoreNote(note: SceneNote, readings: Reading[]): NoteScore {
  const own = readings.filter(
    ({ at }) => at >= note.from + 0.05 && at < note.to - 0.03,
  );
  const target = midiToHz(note.midi);
  let voiced = 0;
  let wrong = 0;
  let octave = 0;
  let audible = 0;
  let readable = 0;
  let closeSince: number | null = null;
  let stableMs: number | null = null;
  const errors: number[] = [];
  const settled: number[] = [];
  for (const { at, hz } of own) {
    const truth = truthAt(note, at);
    if (hz != null) {
      voiced += 1;
      const off = centsBetween(hz, truth ?? target);
      if (Math.abs(off) > 60) {
        wrong += 1;
        const folded = off - 1200 * Math.round(off / 1200);
        if (Math.abs(off) > 600 && Math.abs(folded) < 60) {
          octave += 1;
        }
      }
    }
    if (truth == null) {
      continue;
    }
    audible += 1;
    const error = hz == null ? null : centsBetween(hz, truth);
    if (error != null && Math.abs(error) < 60) {
      readable += 1;
      if (at - note.from > 0.3) {
        errors.push(Math.abs(error));
        settled.push(error);
      }
    }
    if (error != null && Math.abs(error) <= CLOSE_CENTS) {
      closeSince ??= at;
      if (stableMs == null && at - closeSince >= STABLE_SEC) {
        stableMs = (closeSince - note.from) * 1000;
      }
    } else {
      closeSince = null;
    }
  }
  // Frame to frame, so a slow honest drift does not count.
  let sum = 0;
  for (let i = 1; i < settled.length; i++) {
    sum += (settled[i] - settled[i - 1]) ** 2;
  }
  return {
    wrong: voiced ? wrong / voiced : 0,
    octave: voiced ? octave / voiced : 0,
    errors,
    jitter: settled.length > 1 ? Math.sqrt(sum / (settled.length - 1)) : 0,
    stableMs,
    readable: audible ? readable / audible : 0,
  };
}

const quantile = (list: number[], q: number) => {
  const sorted = [...list].sort((a, b) => a - b);
  return (
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
  );
};
const mean = (list: number[]) =>
  list.reduce((sum, value) => sum + value, 0) / Math.max(1, list.length);
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

async function build(lazy: LazyScene): Promise<Scene> {
  if (!values.cache) {
    return lazy.build();
  }
  const name = `${lazy.group} ${lazy.name}`.replaceAll(/[^\w.]+/g, "-");
  const file = Bun.file(join(values.cache, `${name}.bin`));
  if (await file.exists()) {
    return deserialize(await file.bytes()) as Scene;
  }
  const scene = lazy.build();
  await Bun.write(file, serialize(scene));
  return scene;
}

const scenes = (await listScenes(values)).filter(
  ({ group }) => !values.only || group.includes(values.only),
);
const groups = new Map<string, { notes: NoteScore[]; false: number[] }>();
for (const lazy of scenes) {
  const scene = await build(lazy);
  const readings = read(scene);
  const group = groups.get(scene.group) ?? { notes: [], false: [] };
  groups.set(scene.group, group);
  if (scene.notes.length === 0) {
    const share =
      readings.filter(({ hz }) => hz != null).length / readings.length;
    group.false.push(share);
    if (values.verbose) {
      console.log(`${scene.group} / ${scene.name}: read ${percent(share)}`);
    }
  }
  for (const note of scene.notes) {
    const score = scoreNote(note, readings);
    group.notes.push(score);
    if (values.verbose) {
      console.log(
        `${scene.group} / ${scene.name} / ${note.midi}: wrong ${percent(score.wrong)}, ` +
          `p50 ${quantile(score.errors, 0.5).toFixed(2)} p95 ${quantile(score.errors, 0.95).toFixed(2)} c, ` +
          `jitter ${score.jitter.toFixed(2)}, stable ${score.stableMs?.toFixed(0) ?? "never"} ms, ` +
          `readable ${percent(score.readable)}`,
      );
    }
  }
}

console.table(
  Object.fromEntries(
    [...groups].map(([name, group]) => {
      if (group.notes.length === 0) {
        return [name, { "false readings": percent(mean(group.false)) }];
      }
      const errors = group.notes.flatMap((note) => note.errors);
      const stable = group.notes.map((note) => note.stableMs ?? 9999);
      return [
        name,
        {
          "wrong note": percent(mean(group.notes.map((n) => n.wrong))),
          octave: percent(mean(group.notes.map((n) => n.octave))),
          "error p50": quantile(errors, 0.5).toFixed(2),
          "error p95": quantile(errors, 0.95).toFixed(2),
          jitter: mean(group.notes.map((n) => n.jitter)).toFixed(2),
          "stable p50 ms": quantile(stable, 0.5).toFixed(0),
          "stable p90 ms": quantile(stable, 0.9).toFixed(0),
          readable: percent(mean(group.notes.map((n) => n.readable))),
        },
      ];
    }),
  ),
);
console.log(
  `CPU: ${((cpuMs / 1000 / audioSec) * 100).toFixed(2)}% of real time`,
);
