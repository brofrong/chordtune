/**
 * Cuts the guitars out of two recorded libraries, both CC0, and writes them to
 * `apps/web/public/band`:
 *
 *   bun packages/audio/src/band/pack/build-guitars.ts <steel> <green>
 *
 * `steel`: the WAV files of Meta Steel Guitar 1.0.1 in one folder
 *   https://github.com/facebookincubator/Meta-open-sound/releases
 * `green`: `Samples/green` of Black And Green Guitars
 *   https://github.com/sfzinstruments/karoryfer.black-and-green-guitars
 */
import { join } from "node:path";

import { detectPitchYin, hzToMidiFloat } from "../../pitch";
import type { PackZone } from "./pack";
import {
  fadeOut,
  noteLoudness,
  resample,
  round,
  savePacks,
  type Sound,
} from "./save";

const LOWEST = 40;
const PEAK = 0.96;
const LEVEL = -16;
/** The pick touches the string a moment before it lets go. */
const LEAD_SEC = 0.003;

const NOTES = ["c", "db", "d", "eb", "e", "f", "gb", "g", "ab", "a", "bb", "b"];
const SHARPS = [
  "C",
  "Cs",
  "D",
  "Ds",
  "E",
  "F",
  "Fs",
  "G",
  "Gs",
  "A",
  "As",
  "B",
];
const STRINGS = [
  [40, "LowE"],
  [45, "A"],
  [50, "D"],
  [55, "G"],
  [59, "B"],
  [64, "HighE"],
] as const;

type Cut = {
  file: string;
  midi: number;
  touch: NonNullable<PackZone["touch"]>;
  hard: boolean;
  rate: number;
  seconds: number;
};

async function readWav(path: string) {
  const bytes = await Bun.file(path).bytes();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let [channels, rate, bits] = [1, 0, 24];
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = String.fromCharCode(...bytes.subarray(at, at + 4));
    const size = view.getUint32(at + 4, true);
    const from = at + 8;
    if (id === "fmt ") {
      channels = view.getUint16(from + 2, true);
      rate = view.getUint32(from + 4, true);
      bits = view.getUint16(from + 14, true);
    }
    if (id === "data") {
      if (bits !== 24) throw new Error(`${path}: ${bits} bits`);
      const samples = new Float32Array(Math.floor(size / 3 / channels));
      for (let i = 0; i < samples.length; i++) {
        for (let c = 0; c < channels; c++) {
          const p = from + (i * channels + c) * 3;
          samples[i] +=
            (view.getUint16(p, true) + view.getInt8(p + 2) * 65536) /
            8388608 /
            channels;
        }
      }
      return { rate, samples };
    }
    at = from + size + (size & 1);
  }
  throw new Error(`${path}: no sound`);
}

/** The key it really sounds at: a string is rarely in tune to a cent. */
function rootOf(samples: Float32Array, rate: number, midi: number): number {
  const found = [0.2, 0.3, 0.4]
    .map((sec) => {
      const from = Math.round(sec * rate);
      const { frequency } = detectPitchYin(
        samples.subarray(from, from + 4096),
        rate,
      );
      const off = frequency ? hzToMidiFloat(frequency) - midi : NaN;
      return off - Math.round(off / 12) * 12;
    })
    .filter((off) => Math.abs(off) < 0.5)
    .sort((a, b) => a - b);
  return midi + (found[found.length >> 1] ?? 0);
}

/** The heel of the hand on the bridge: treble goes first, the rest soon after. */
function palm(samples: Float32Array, rate: number, midi: number) {
  const life = 0.13 * 2 ** ((LOWEST - midi) / 24);
  let [a, b] = [0, 0];
  return samples.map((x, i) => {
    const t = i / rate;
    const cutoff = 450 + 3800 * Math.exp(-t / 0.028);
    const k = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
    a += k * (x - a);
    b += k * (a - b);
    return b * Math.exp(-t / life);
  });
}

async function cut({ file, midi, touch, hard, rate, seconds }: Cut) {
  const wav = await readWav(file);
  let samples = resample(wav.samples, wav.rate, rate);
  const peakOf = (x: Float32Array) =>
    x.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const loud = peakOf(samples) * 0.08;
  const lead = Math.round(LEAD_SEC * rate);
  const start = Math.max(
    0,
    samples.findIndex((x) => Math.abs(x) > loud) - lead,
  );
  samples = samples.slice(start);
  const root = rootOf(samples, rate, midi);
  // A muted note is measured by the open one: the hand takes its loudness away, not the player.
  const level = LEVEL - noteLoudness(samples, rate);
  if (touch === "palm") {
    samples = palm(samples, rate, midi);
  }
  const length = Math.min(samples.length, Math.round(seconds * rate));
  samples = fadeOut(samples.slice(0, length), Math.round(length * 0.35));
  const rise = Math.round(rate * 0.001);
  for (let i = 0; i < rise; i++) {
    samples[i] *= i / rise;
  }
  const peak = peakOf(samples);
  samples = samples.map((x) => (x * PEAK) / peak);
  const sound: Sound = {
    samples,
    zone: {
      keys: [midi, midi],
      root: round(root),
      rate,
      offset: 0,
      length: samples.length,
      loop: null,
      gain: round((10 ** (level / 20) * peak) / PEAK),
      attack: 0,
      decay: 0,
      sustain: 1,
      release: 0.06,
      oneShot: false,
      choke: null,
      touch,
      hard,
    },
  };
  return sound;
}

const every = (step: number, from: number, to: number) =>
  Array.from(
    { length: Math.floor((to - from) / step) + 1 },
    (_, i) => from + i * step,
  );
/** Low strings ring longer. */
const between = (midi: number, low: number, high: number) =>
  low + (high - low) * Math.min(1, (midi - LOWEST) / 40);

/** Every note on the string a hand in the open position would take. */
function acoustic(folder: string): Cut[] {
  const rate = 32000;
  const file = (midi: number, layer: number) => {
    const [, string] = STRINGS.findLast(([open]) => open <= midi) ?? STRINGS[0];
    const note = SHARPS[midi % 12] + (Math.floor(midi / 12) - 1);
    return join(
      folder,
      `INSGuitarSteel_String${string}_Vel0${layer}_${note}_01.wav`,
    );
  };
  // Two neighbours of every three: each stands in as another take of the other.
  const picked = every(1, 40, 84).filter((midi) => (midi - 40) % 3 !== 2);
  return [
    ...picked.flatMap((midi) =>
      [3, 2].map((layer) => ({
        file: file(midi, layer),
        midi,
        touch: "pick" as const,
        hard: layer === 3,
        rate,
        seconds: between(midi, 3.4, 1.8),
      })),
    ),
    ...every(2, 40, 66).map((midi) => ({
      file: file(midi, 3),
      midi,
      touch: "palm" as const,
      hard: true,
      rate: 24000,
      seconds: 0.5,
    })),
  ];
}

/** The library counts octaves from one higher than usual: `e3` is the low E. */
function electric(folder: string): Cut[] {
  const rate = 24000;
  const file = (midi: number, name: string, end: string) =>
    join(
      folder,
      `${name}_${NOTES[midi % 12]}${Math.floor(midi / 12)}_${end}.wav`,
    );
  return [
    ...every(3, 40, 85).flatMap((midi) =>
      ["f_rr1", "f_rr2", "mf_rr1", "mf_rr2"].map((end) => ({
        file: file(midi, "ord/twang", end),
        midi,
        touch: "pick" as const,
        hard: end.startsWith("f"),
        rate,
        seconds: between(midi, 4.5, 2.2),
      })),
    ),
    ...every(4, 41, 85).map((midi) => ({
      file: file(midi, "hammer/hammer", "rr1"),
      midi,
      touch: "legato" as const,
      hard: false,
      rate,
      seconds: between(midi, 2.6, 1.6),
    })),
    ...every(3, 40, 67).flatMap((midi) =>
      ["f_rr3", "f_rr4", "mf_rr3"].map((end) => ({
        file: file(midi, "ord/twang", end),
        midi,
        touch: "palm" as const,
        hard: true,
        rate,
        seconds: 0.5,
      })),
    ),
  ];
}

if (import.meta.main) {
  const [steel, green] = process.argv.slice(2);
  if (!steel || !green) {
    throw new Error("usage: build-guitars.ts <steel> <green>");
  }
  await savePacks([
    ["guitar", await Promise.all(acoustic(steel).map(cut))],
    ["electric", await Promise.all(electric(green).map(cut))],
  ]);
}
