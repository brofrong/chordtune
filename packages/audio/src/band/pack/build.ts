/**
 * Cuts the sounds of the band out of MuseScore General (MIT) and writes them to
 * `apps/web/public/band` with the list of files the app loads:
 *
 *   bun packages/audio/src/band/pack/build.ts <MuseScore_General.sf2>
 *
 * The SoundFont is 206 MB: https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/
 */
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { loudness } from "../../fx/dsp/measure";
import { decodeAdpcm, encodeAdpcm } from "./adpcm";
import { type PackZone, ROCK_KIT, writePack } from "./pack";
import { readSoundFont, type SoundFont, type Zone } from "./soundfont";

const PUBLIC = join(import.meta.dir, "../../../../../apps/web/public/band");
const LIST = join(import.meta.dir, "../packs.generated.ts");
/** A SoundFont's fall is written as the time to −100 dB, ours as a time constant. */
const HUNDRED_DB = Math.log(1e5);
/** And a release here is four time constants. */
const RELEASE = 4 / HUNDRED_DB;
const PEAK = 0.96;
const FADE_SEC = 0.02;

type Source = {
  bank?: number;
  program: number;
  keys: readonly [number, number];
  /** Recordings closer than this, in semitones, are left out. */
  step?: number;
  velocity?: number;
  /** Longest stretch of a recording to keep, at the lowest and at the highest key. */
  seconds: readonly [number, number];
  /** No recording is kept at a higher rate. */
  rate: number;
  /** The recording dies away inside of `seconds`; its loop is not needed. */
  fades?: boolean;
  /** The filter of the preset is part of its sound. */
  filter?: boolean;
  attack?: number;
  release?: number;
  /** Where a recording that comes in slowly is started, as a share of its peak. */
  onset?: number;
  saturation?: number;
  level?: number;
};

const SOUNDS: Record<string, Source> = {
  piano: {
    program: 0,
    keys: [21, 108],
    step: 4,
    seconds: [5, 2],
    rate: 32000,
    fades: true,
  },
  epiano: {
    program: 4,
    keys: [28, 100],
    step: 6,
    seconds: [4, 1.5],
    rate: 22050,
  },
  clavinet: {
    program: 7,
    keys: [30, 96],
    step: 5,
    seconds: [1, 1],
    rate: 32000,
  },
  mallets: {
    program: 11,
    keys: [40, 103],
    step: 5,
    seconds: [1.5, 1.5],
    rate: 44100,
  },
  plucked: {
    program: 46,
    keys: [28, 103],
    step: 6,
    seconds: [1.5, 1],
    rate: 32000,
    release: 0.5,
  },
  organ: {
    program: 18,
    keys: [36, 96],
    step: 6,
    seconds: [2.4, 2.4],
    rate: 32000,
  },
  accordion: {
    program: 21,
    keys: [36, 96],
    step: 6,
    seconds: [3.2, 2],
    rate: 22050,
    onset: 0.2,
    attack: 0.012,
  },
  harmonica: {
    program: 22,
    keys: [48, 96],
    step: 4,
    seconds: [1.5, 1.2],
    rate: 32000,
    onset: 0.2,
    attack: 0.012,
  },
  bass: {
    program: 33,
    keys: [23, 67],
    seconds: [4, 3],
    rate: 22050,
    onset: 0.1,
    attack: 0.003,
  },
  "bass-pick": {
    program: 34,
    keys: [23, 67],
    seconds: [4, 3],
    rate: 22050,
    onset: 0.1,
    attack: 0.003,
  },
  "bass-synth": {
    program: 38,
    keys: [23, 72],
    step: 10,
    seconds: [1, 1],
    rate: 32000,
  },
  contrabass: {
    program: 32,
    keys: [23, 67],
    seconds: [2.2, 1],
    rate: 32000,
    onset: 0.05,
    attack: 0.002,
  },
  strings: {
    program: 48,
    keys: [28, 96],
    step: 5,
    seconds: [2.6, 2],
    rate: 32000,
    attack: 0.03,
    release: 0.35,
    onset: 0.2,
  },
  voice: {
    program: 53,
    keys: [36, 96],
    seconds: [2.2, 1.3],
    rate: 28000,
    onset: 0.25,
    attack: 0.02,
    release: 0.18,
  },
  brass: {
    program: 61,
    keys: [36, 96],
    step: 6,
    seconds: [2.4, 2],
    rate: 32000,
    release: 0.12,
    onset: 0.15,
    attack: 0.008,
  },
  reed: {
    program: 65,
    keys: [44, 92],
    step: 4,
    seconds: [1.3, 0.8],
    rate: 32000,
    onset: 0.2,
    attack: 0.012,
  },
  flute: {
    program: 73,
    keys: [55, 100],
    step: 5,
    seconds: [1.3, 1],
    rate: 32000,
    onset: 0.2,
    attack: 0.012,
  },
};

/**
 * How long each drum rings, twenty seconds of a crash help nobody, and how loud one hit is, LUFS.
 * The levels are those of a rock record: the snare on top, the hats well behind.
 */
const KIT: Record<number, readonly [sec: number, level: number]> = {
  35: [0.5, -14],
  36: [0.5, -14],
  37: [0.4, -19],
  38: [0.6, -12.5],
  39: [0.4, -16],
  40: [0.6, -12.5],
  41: [1, -14],
  42: [0.35, -23.5],
  43: [0.9, -14],
  44: [0.3, -26],
  45: [1, -14],
  46: [1.1, -21],
  47: [0.9, -14],
  48: [0.9, -14],
  49: [2.6, -17],
  50: [0.9, -14],
  51: [1.8, -22.5],
  52: [1.8, -18],
  53: [1.6, -20.5],
  54: [0.4, -21],
  55: [1.2, -19],
  56: [0.35, -20],
  57: [2.4, -17],
  59: [1.6, -22.5],
  62: [0.27, -19],
  63: [0.6, -16],
  64: [0.6, -16],
  69: [0.17, -24],
  70: [0.1, -25],
  75: [0.1, -20],
  76: [0.3, -20],
  82: [0.4, -25],
};
const HARD_KIT: typeof KIT = {
  35: [0.7, -14],
  36: [0.7, -14],
  38: [0.9, -12.5],
  40: [0.9, -12.5],
  41: [1.2, -13.5],
  43: [1.1, -13.5],
  45: [1.1, -13.5],
  47: [1, -13.5],
  48: [1, -13.5],
  50: [0.9, -13.5],
};
/** Drums with a skin hit hard into tape: the same loudness with less of a peak. */
const SKINS = new Set([35, 36, 38, 40, 41, 43, 45, 47, 48, 50]);
const SATURATION = 2.4;
/** Every recording of a pitched instrument is as loud as the next, LUFS. */
const LEVEL = -16;
const LEVEL_SEC = 0.4;

type Sound = { zone: PackZone; samples: Float32Array };

function mono(zone: Zone): Float32Array {
  return Float32Array.from(zone.sample.samples, (x) => x / 32768);
}

/** Windowed-sinc resampling: slow and clean. */
function resample(input: Float32Array, from: number, to: number) {
  if (from <= to) {
    return input;
  }
  const ratio = from / to;
  const width = Math.ceil(24 * ratio);
  const out = new Float32Array(Math.floor(input.length / ratio));
  const cutoff = 0.94 / ratio;
  for (let i = 0; i < out.length; i++) {
    const at = i * ratio;
    let sum = 0;
    let weights = 0;
    for (let j = Math.ceil(at - width); j <= at + width; j++) {
      const x = j - at;
      const window = 0.5 + 0.5 * Math.cos((Math.PI * x) / width);
      const angle = Math.PI * x * cutoff;
      const weight = window * (angle ? Math.sin(angle) / angle : 1);
      weights += weight;
      if (j >= 0 && j < input.length) {
        sum += input[j] * weight;
      }
    }
    out[i] = sum / weights;
  }
  return out;
}

/** The static filter of a preset: two poles, twice over the file. */
function lowpass(samples: Float32Array, rate: number, hz: number) {
  if (hz > rate * 0.4) {
    return samples;
  }
  const w = (2 * Math.PI * hz) / rate;
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b1 = (1 - cos) / a0;
  const [b0, a1, a2] = [b1 / 2, (-2 * cos) / a0, (1 - alpha) / a0];
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return samples.map((x) => {
    const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  });
}

/** Silence before the attack, or a slow swell, would make every note late. */
function onset(samples: Float32Array, threshold: number): number {
  const peak = samples.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
  const first = samples.findIndex((x) => Math.abs(x) > peak * threshold);
  return Math.max(0, first - 8);
}

/** Loudness of the beginning of a note, as if it were played on its own. */
function noteLoudness(samples: Float32Array, rate: number): number {
  const start = new Float32Array(Math.round(LEVEL_SEC * rate));
  start.set(samples.subarray(0, start.length));
  return loudness([start, start], rate);
}

/**
 * Moves the end of a loop to about `end`, where the sound best resembles what comes before the
 * loop's start, and fades one into the other.
 */
function shortenLoop(
  samples: Float32Array,
  start: number,
  end: number,
  rate: number,
): { samples: Float32Array; loop: [number, number] } {
  const fade = Math.min(start, Math.round(rate * 0.12), (end - start) >> 1);
  let best = { end, likeness: -Infinity };
  for (let to = end - Math.round(rate * 0.03); to <= end; to++) {
    let [product, a, b] = [0, 0, 0];
    for (let i = 1; i <= fade; i += 2) {
      const x = samples[to - i];
      const y = samples[start - i];
      product += x * y;
      a += x * x;
      b += y * y;
    }
    const likeness = product / Math.sqrt(a * b + 1e-12);
    if (likeness > best.likeness) {
      best = { end: to, likeness };
    }
  }
  const out = samples.slice(0, best.end + 1);
  // Alike waves add up as amplitudes, strangers as powers.
  const power = best.likeness > 0.6 ? 1 : 0.5;
  for (let i = 0; i < fade; i++) {
    const t = (i + 1) / fade;
    const at = best.end - fade + i;
    out[at] =
      samples[at] * (1 - t) ** power + samples[start - fade + i] * t ** power;
  }
  out[best.end] = out[start];
  return { samples: out, loop: [start, best.end] };
}

function fadeOut(samples: Float32Array, length: number) {
  const out = samples.slice();
  for (let i = 0; i < length; i++) {
    // Straight in decibels, as a sound dies by itself, then to nothing.
    const t = i / length;
    out[out.length - length + i] *= 10 ** (-1.5 * t) * (1 - t);
  }
  return out;
}

function cut(zone: Zone, source: Source, seconds: number): Sound {
  let samples = mono(zone);
  if (source.filter) {
    samples = lowpass(samples, zone.sample.rate, zone.filterHz);
  }
  const rate = Math.min(source.rate, zone.sample.rate);
  const ratio = zone.sample.rate / rate;
  samples = resample(samples, zone.sample.rate, rate);
  const skip = onset(samples, source.onset ?? 0.01);
  samples = samples.slice(skip);
  let loop: [number, number] | null = null;
  const limit = Math.round(seconds * rate);
  if (zone.sample.loop && !source.fades) {
    const [from, to] = zone.sample.loop.map(
      (at) => Math.round(at / ratio) - skip,
    );
    if (ratio === 1 && to <= limit) {
      loop = [from, to];
      samples = samples.slice(0, to + 1);
    } else {
      // Keep the start when enough of the loop is left after it.
      const start = Math.min(from, Math.round(limit * 0.6));
      const short = shortenLoop(samples, start, Math.min(to, limit), rate);
      ({ samples, loop } = short);
    }
  } else if (samples.length > limit) {
    samples = fadeOut(samples.slice(0, limit), Math.round(limit * 0.45));
  } else {
    samples = fadeOut(samples, Math.round(FADE_SEC * rate));
  }
  let peak = samples.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
  const { saturation } = source;
  if (saturation) {
    samples = samples.map((x) => Math.tanh((x * saturation) / peak));
    peak = Math.tanh(saturation);
  }
  samples = samples.map((x) => (x * PEAK) / peak);
  const level = (source.level ?? LEVEL) - noteLoudness(samples, rate);
  return {
    samples,
    zone: {
      keys: zone.keys,
      root: round(zone.root),
      rate,
      offset: 0,
      length: samples.length,
      loop,
      gain: round(10 ** (level / 20)),
      attack: round(source.attack ?? (zone.attack < 0.005 ? 0 : zone.attack)),
      decay: source.fades ? 0 : round(zone.decay / HUNDRED_DB),
      sustain: round(zone.sustain),
      release: round(source.release ?? Math.max(0.04, zone.release * RELEASE)),
      oneShot: false,
      choke: null,
    },
  };
}

const round = (x: number) => Math.round(x * 1e4) / 1e4;

/** The recordings of a preset thinned out, each taking over the keys around it. */
function choose(font: SoundFont, source: Source): Zone[] {
  const { bank = 0, program, keys, step = 0, velocity = 100 } = source;
  const zones = font
    .zones(bank, program)
    .filter(
      (zone) =>
        zone.velocities[0] <= velocity &&
        zone.velocities[1] >= velocity &&
        zone.attack < 1,
    )
    .sort((a, b) => a.root - b.root || a.pan - b.pan);
  const kept: Zone[] = [];
  for (const zone of zones) {
    const last = kept.at(-1);
    if (zone.root > keys[1] + 3 || zone.root < keys[0] - 3) {
      continue;
    }
    if (!last || zone.root - last.root >= Math.max(step, 0.5)) {
      kept.push(zone);
    }
  }
  return kept.map((zone, i) => {
    const before = kept[i - 1];
    const after = kept[i + 1];
    const middle = (a: Zone, b: Zone) => Math.floor((a.root + b.root) / 2);
    return {
      ...zone,
      keys: [
        before ? middle(before, zone) + 1 : 0,
        after ? middle(zone, after) : 127,
      ] as const,
    };
  });
}

function drums(font: SoundFont): Sound[] {
  const hit = (
    program: number,
    key: number,
    [sec, level]: readonly [number, number],
    shift: number,
  ) => {
    const velocity = 110;
    const zone = font
      .zones(128, program)
      .find(
        ({ keys, velocities }) =>
          keys[0] <= key &&
          keys[1] >= key &&
          velocities[0] <= velocity &&
          velocities[1] >= velocity,
      );
    if (!zone) throw new Error(`no drum ${key}`);
    const cymbal = key === 42 || key === 44 || key === 46 || key >= 49;
    const sound = cut(
      zone,
      {
        program,
        keys: [key, key],
        seconds: [sec, sec],
        rate: cymbal && key !== 50 ? 44100 : 32000,
        fades: true,
        filter: true,
        level,
        saturation: SKINS.has(key) ? SATURATION : undefined,
      },
      sec,
    );
    Object.assign(sound.zone, {
      keys: [key + shift, key + shift],
      root: round(zone.root + shift),
      attack: 0,
      decay: 0,
      sustain: 1,
      oneShot: true,
      choke: key === 42 || key === 44 || key === 46 ? "hat" : null,
    });
    return sound;
  };
  const kit = (program: number, drumsOf: typeof KIT, shift = 0) =>
    Object.entries(drumsOf).map(([key, how]) =>
      hit(program, Number(key), how, shift),
    );
  return [...kit(0, KIT), ...kit(16, HARD_KIT, ROCK_KIT)];
}

/** Noise of the encoding against the sound, dB. */
function fidelity(samples: Float32Array, bytes: Uint8Array): number {
  const back = decodeAdpcm(bytes, samples.length);
  let [signal, noise] = [0, 0];
  samples.forEach((x, i) => {
    signal += x * x;
    noise += (x - back[i]) ** 2;
  });
  return 10 * Math.log10(signal / noise);
}

if (import.meta.main) {
  const [path] = process.argv.slice(2);
  if (!path) throw new Error("usage: build.ts <MuseScore_General.sf2>");
  const font = readSoundFont(await Bun.file(path).bytes());
  mkdirSync(PUBLIC, { recursive: true });
  for (const name of readdirSync(PUBLIC)) {
    if (name.endsWith(".bin")) rmSync(join(PUBLIC, name));
  }
  const files: string[] = [];
  let total = 0;
  const sounds: [string, Sound[]][] = [
    ...Object.entries(SOUNDS).map(([name, source]): [string, Sound[]] => [
      name,
      choose(font, source).map((zone) => {
        const [low, high] = source.keys;
        const place = Math.min(
          1,
          Math.max(0, (zone.root - low) / (high - low)),
        );
        const [long, short] = source.seconds;
        return cut(zone, source, long + (short - long) * place);
      }),
    ]),
    ["drums", drums(font)],
  ];
  for (const [name, notes] of sounds) {
    let offset = 0;
    let worst = Infinity;
    const data = notes.map(({ zone, samples }) => {
      const bytes = encodeAdpcm(samples);
      worst = Math.min(worst, fidelity(samples, bytes));
      zone.offset = offset;
      offset += bytes.length;
      return bytes;
    });
    const bytes = writePack(
      notes.map(({ zone }) => zone),
      data,
    );
    const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
    const file = `${name}.${hash.slice(0, 8)}.bin`;
    await Bun.write(join(PUBLIC, file), bytes);
    files.push(`  ${JSON.stringify(name)}: ${JSON.stringify(file)},`);
    total += bytes.length;
    console.log(
      name.padEnd(12),
      `${notes.length} recordings`.padEnd(15),
      `${(bytes.length / 1024).toFixed(0)} KB`.padEnd(8),
      `noise −${worst.toFixed(0)} dB at worst`,
    );
  }
  await Bun.write(
    LIST,
    `// Generated by pack/build.ts, do not edit.
export const PACK_FILES = {
${files.join("\n")}
} as const;

export type PackName = keyof typeof PACK_FILES;
`,
  );
  await Bun.$`bun fmt ${LIST}`.quiet();
  console.log(`${(total / 1024 / 1024).toFixed(2)} MB in all`);
}
