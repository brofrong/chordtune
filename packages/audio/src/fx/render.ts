/**
 * Listening and levelling: plays the synthesised guitar, or recordings of a real one, through
 * every preset.
 *
 *   bun src/fx/render.ts --out <dir> [--take <file.wav>:<from sec>:<sec>]… [--only <id>,…]
 *
 * Prints for each preset how loud it is and how much its `level` is off. Without `--out` nothing
 * is written.
 */
import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";

import { decodeWavPcm16Mono } from "../test-utils/wav";
import { DEMO_TRACKS, type DemoTrack } from "./demo-track";
import { RigEngine, type RigMeter } from "./dsp/engine";
import { loudness, spectrumDb } from "./dsp/measure";
import { REFERENCE_PEAK_DB } from "./level";
import { partOfPreset, RIG_PRESETS, type RigPreset } from "./presets";

export const TARGET_LUFS = -16;
const RATE = 48000;
const SPECTRUM = 8192;
const BANDS = [60, 200, 500, 1200, 2500, 5000, 10000];

/** What a preset is levelled on. */
export function trackFor(preset: RigPreset): DemoTrack {
  const part = partOfPreset(preset);
  return part === "bass"
    ? "bass"
    : part === "lead"
      ? "lead"
      : preset.group === "heavy"
        ? "riff"
        : "strums";
}

export type Rendered = {
  left: Float32Array;
  right: Float32Array;
  lufs: number;
  /** dB of full scale. */
  peak: number;
  limiting: number;
  /** Processing time as a share of the length of the sound. */
  load: number;
};

export function renderPreset(preset: RigPreset, input: Float32Array): Rendered {
  const engine = new RigEngine(RATE, preset.rig);
  const left = new Float32Array(input.length);
  const right = new Float32Array(input.length);
  const started = performance.now();
  for (let from = 0; from < input.length; from += 128) {
    const to = from + 128;
    engine.process(
      input.subarray(from, to),
      null,
      left.subarray(from, to),
      right.subarray(from, to),
    );
  }
  const seconds = (performance.now() - started) / 1000;
  const meter: RigMeter = { input: 0, output: 0, gateOpen: null, limiting: 0 };
  engine.readMeter(meter);
  return {
    left,
    right,
    lufs: loudness([left, right], RATE),
    peak: 20 * Math.log10(meter.output + 1e-9),
    limiting: meter.limiting,
    load: seconds / (input.length / RATE),
  };
}

/** Share of the power in each band, dB. */
function bands(samples: Float32Array): string {
  const power = new Float64Array(BANDS.length - 1);
  for (let from = 0; from + SPECTRUM <= samples.length; from += SPECTRUM) {
    spectrumDb(samples.subarray(from, from + SPECTRUM)).forEach((db, bin) => {
      const hz = (bin * RATE) / SPECTRUM;
      const band = BANDS.findIndex((edge) => edge > hz) - 1;
      if (band >= 0) power[band] += 10 ** (db / 10);
    });
  }
  const total = power.reduce((sum, p) => sum + p, 0);
  return [...power]
    .map((p) => (10 * Math.log10(p / total)).toFixed(0).padStart(4))
    .join("");
}

function wav(left: Float32Array, right: Float32Array): Uint8Array {
  const bytes = new Uint8Array(44 + left.length * 4);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("RIFF    WAVEfmt "));
  view.setUint32(4, bytes.length - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  bytes.set(new TextEncoder().encode("data"), 36);
  view.setUint32(40, left.length * 4, true);
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + i * 4, Math.round(left[i] * 32767), true);
    view.setInt16(46 + i * 4, Math.round(right[i] * 32767), true);
  }
  return bytes;
}

/** A stretch of a recording with its hard strums at the reference level. */
async function readTake(spec: string): Promise<[string, Float32Array]> {
  const [path, from = "0", length = "20"] = spec.split(":");
  const { samples, sampleRate } = decodeWavPcm16Mono(
    await Bun.file(path).bytes(),
  );
  if (sampleRate !== RATE) throw new Error(`${path} is not at ${RATE} Hz`);
  const start = Number(from) * RATE;
  const cut = samples.slice(start, start + Number(length) * RATE);
  // One stray knock must not decide the level.
  const peaks: number[] = [];
  for (let i = 0; i < cut.length; i += RATE / 20) {
    peaks.push(
      cut
        .subarray(i, i + RATE / 20)
        .reduce((most, x) => Math.max(most, Math.abs(x)), 0),
    );
  }
  peaks.sort((a, b) => a - b);
  const loud = peaks[Math.floor(peaks.length * 0.97)];
  const gain = 10 ** (REFERENCE_PEAK_DB / 20) / loud;
  return [basename(path, ".wav"), cut.map((x) => x * gain)];
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      out: { type: "string" },
      take: { type: "string", multiple: true },
      only: { type: "string" },
    },
  });
  const only = values.only?.split(",");
  const presets = RIG_PRESETS.filter(({ id }) => !only || only.includes(id));
  const takes = await Promise.all((values.take ?? []).map(readTake));
  if (values.out) mkdirSync(values.out, { recursive: true });
  const dry = new Map<string, Float32Array>();
  for (const preset of presets) {
    const track = trackFor(preset);
    let demo = dry.get(track);
    if (!demo) {
      demo = DEMO_TRACKS[track](RATE);
      dry.set(track, demo);
    }
    const inputs: [string, Float32Array][] = takes.length
      ? takes
      : [[track, demo]];
    for (const [name, input] of inputs) {
      const sound = renderPreset(preset, input);
      console.log(
        [
          preset.id.padEnd(28),
          name.padEnd(12),
          `${sound.lufs.toFixed(1)} LUFS`,
          `off ${(TARGET_LUFS - sound.lufs).toFixed(1)}`,
          `peak ${sound.peak.toFixed(1)}`,
          `load ${(sound.load * 100).toFixed(1)}%`,
          `bands ${bands(sound.left)}`,
        ].join("  "),
      );
      if (values.out) {
        await Bun.write(
          join(values.out, `${preset.id}--${name}.wav`),
          wav(sound.left, sound.right),
        );
      }
    }
  }
}
