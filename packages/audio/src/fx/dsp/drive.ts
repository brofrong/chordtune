import type { FxParams } from "../modules";
import { Biquad } from "./biquad";
import { Effect, type EffectContext } from "./effect";
import { dbToGain, Ramp } from "./math";
import { Oversampler } from "./oversampler";
import { DcBlocker, oversamplingFor, Stage, type StageSpec } from "./stage";

type DriveType = "overdrive" | "distortion" | "fuzz";

type DriveVoice = {
  stages: readonly StageSpec[];
  /** Which stage the drive knob feeds, and its gain at 0 and 10. */
  driven: number;
  gain: readonly [min: number, max: number];
  /** Untouched signal mixed under the clipped one. */
  clean?: number;
  /** A filter in front, for pedals that push part of the range into the clipping. */
  before?: (filter: Biquad) => void;
  /** `tone` is 0…1. */
  after: (filters: readonly [Biquad, Biquad, Biquad], tone: number) => void;
  /** Brings the pedal at its default settings near the level of the bypassed signal. */
  level: number;
};

const VOICES: { [T in DriveType]: Record<FxParams<T>["voice"], DriveVoice> } = {
  overdrive: {
    // Tube Screamer: only what is above 720 Hz is clipped, the bass stays clean and tight.
    screamer: {
      stages: [{ highpass: 720, lowpass: 5600, gain: 1 }],
      driven: 0,
      gain: [8, 220],
      clean: 1.6,
      after: ([a, b, c], tone) => {
        a.lowpass(900 * 9 ** tone, 0.6);
        b.highpass(60);
        c.peak(750, 0.6, 2);
      },
      level: 0.145,
    },
    // Blues Driver: two open stages that follow the picking hand.
    blues: {
      stages: [
        { highpass: 60, lowpass: 9000, gain: 3, bias: 0.15, floor: 0.8 },
        { highpass: 90, lowpass: 7500, gain: 1, bias: -0.1 },
      ],
      driven: 1,
      gain: [0.7, 45],
      after: ([a, b, c], tone) => {
        a.highShelf(1600, (tone - 0.5) * 22);
        b.lowShelf(140, 2);
        c.lowpass(9000);
      },
      level: 0.2,
    },
  },
  distortion: {
    // Boss DS-1: a transistor into hard clipping, then a tone control with a hole at 500 Hz.
    orange: {
      stages: [
        { highpass: 45, lowpass: 9000, gain: 7, bias: 0.25, floor: 0.85 },
        { highpass: 90, lowpass: 6500, gain: 1, hard: true },
      ],
      driven: 1,
      gain: [2, 90],
      after: ([a, b, c], tone) => {
        a.peak(520, 0.6, -7);
        b.lowShelf(260, (0.5 - tone) * 18);
        c.highShelf(1300, (tone - 0.5) * 20 + 1);
      },
      level: 0.146,
    },
    // ProCo Rat: one stage with enormous gain that loses its top, then a lowpass.
    rodent: {
      stages: [{ highpass: 160, lowpass: 3800, gain: 1, hard: true }],
      driven: 0,
      gain: [6, 1400],
      after: ([a, b, c], tone) => {
        a.lowpass(650 * 24 ** tone, 0.6);
        b.highpass(50);
        c.peak(1100, 0.7, 2);
      },
      level: 0.096,
    },
    // Boss Metal Zone: a mid peak into two stages, then lows and highs with nothing between.
    metal: {
      stages: [
        { highpass: 120, lowpass: 8000, gain: 9, bias: 0.1 },
        { highpass: 120, lowpass: 6500, gain: 1, hard: true },
      ],
      driven: 1,
      gain: [3, 260],
      before: (filter) => filter.peak(950, 0.7, 9),
      after: ([a, b, c], tone) => {
        a.peak(105, 1, 7);
        b.peak(600, 0.7, -9);
        c.highShelf(2400, (tone - 0.5) * 20 + 2);
      },
      level: 0.114,
    },
  },
  fuzz: {
    // Big Muff: two clipping stages with the top cut inside, and a scooped tone control.
    muff: {
      stages: [
        { highpass: 60, lowpass: 6000, gain: 6 },
        { highpass: 85, lowpass: 2400, gain: 1, bias: 0.05 },
        { highpass: 100, lowpass: 2600, gain: 9 },
      ],
      driven: 1,
      gain: [2, 110],
      after: ([a, b, c], tone) => {
        a.peak(950, 0.6, -6);
        b.lowShelf(400, (0.5 - tone) * 18);
        c.highShelf(1200, (tone - 0.5) * 22 + 2);
      },
      level: 0.12,
    },
    // Fuzz Face: two transistors, the first starved, so the halves of the wave barely match.
    face: {
      stages: [
        { highpass: 45, lowpass: 7000, gain: 9, bias: 0.4, floor: 0.35 },
        { highpass: 30, lowpass: 6500, gain: 1, bias: -0.3, floor: 0.8 },
      ],
      driven: 1,
      gain: [1.5, 80],
      after: ([a, b, c], tone) => {
        a.lowpass(1500 * 8 ** tone, 0.6);
        b.lowShelf(180, 2);
        c.peak(700, 0.7, 1);
      },
      level: 0.1,
    },
  },
};

const OVERSAMPLING = 8;

class DriveChannel {
  readonly oversampler: Oversampler;
  readonly stages: Stage[];
  readonly before: Biquad | null = null;
  readonly after: readonly [Biquad, Biquad, Biquad];
  readonly dc: DcBlocker;
  readonly clean: Float64Array;

  constructor(voice: DriveVoice, sampleRate: number) {
    this.oversampler = new Oversampler(
      oversamplingFor(OVERSAMPLING, sampleRate),
    );
    const rate = sampleRate * this.oversampler.factor;
    this.stages = voice.stages.map((spec) => new Stage(spec, rate));
    if (voice.before) {
      this.before = new Biquad(sampleRate);
      voice.before(this.before);
    }
    this.after = [
      new Biquad(sampleRate),
      new Biquad(sampleRate),
      new Biquad(sampleRate),
    ];
    this.dc = new DcBlocker(sampleRate);
    this.clean = new Float64Array(this.oversampler.buffer.length);
  }

  reset() {
    this.oversampler.reset();
    for (const stage of this.stages) stage.reset();
    for (const filter of this.after) filter.reset();
    this.before?.reset();
    this.dc.reset();
  }
}

/** Overdrive, distortion and fuzz pedals: the same parts in different amounts. */
export class DriveEffect<T extends DriveType> extends Effect<T> {
  private readonly voice: DriveVoice;
  private readonly channels: DriveChannel[];
  private gain = 0;
  private level = 0;
  private readonly gainRamp = new Ramp();
  private readonly levelRamp = new Ramp();

  constructor(type: T, params: FxParams<T>, context: EffectContext) {
    super(type, params, context);
    const voices: Record<string, DriveVoice> = VOICES[type];
    this.voice = voices[params.voice as string];
    this.channels = [0, 1].map(
      () => new DriveChannel(this.voice, context.sampleRate),
    );
  }

  protected update() {
    const knobs = this.knobs as Record<
      "drive" | "tone" | "level",
      { value: number }
    >;
    const [min, max] = this.voice.gain;
    const drive = knobs.drive.value / 10;
    this.gain = min * (max / min) ** drive;
    // More gain is mostly more dirt; take back part of the loudness it also brings.
    this.level =
      this.voice.level * dbToGain(knobs.level.value + (0.5 - drive) * 5);
    for (const channel of this.channels) {
      this.voice.after(channel.after, knobs.tone.value / 10);
    }
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    const gain = this.gainRamp.from(this.gain, length);
    const level = this.levelRamp.from(this.level, length);
    this.shape(this.channels[0], left, length, gain, level);
    if (right) this.shape(this.channels[1], right, length, gain, level);
  }

  private shape(
    channel: DriveChannel,
    samples: Float32Array,
    length: number,
    gain: number,
    level: number,
  ) {
    const { voice } = this;
    channel.before?.run(samples, length);
    const n = channel.oversampler.up(samples, length);
    const { buffer } = channel.oversampler;
    const { clean } = channel;
    if (voice.clean) {
      for (let i = 0; i < n; i++) clean[i] = buffer[i];
    }
    for (let s = 0; s < channel.stages.length; s++) {
      const stage = channel.stages[s];
      const own = stage.spec.gain;
      if (s === voice.driven) {
        stage.run(buffer, n, own * gain, own * this.gain);
      } else {
        stage.run(buffer, n, own, own);
      }
    }
    if (voice.clean) {
      for (let i = 0; i < n; i++) buffer[i] += clean[i] * voice.clean;
    }
    channel.oversampler.down(samples, length);
    for (let f = 0; f < 3; f++) {
      channel.after[f].run(samples, length);
    }
    channel.dc.run(samples, length);
    for (let i = 0; i < length; i++) {
      level += this.levelRamp.step;
      samples[i] *= level;
    }
  }

  reset() {
    for (const channel of this.channels) channel.reset();
    this.gainRamp.reset();
    this.levelRamp.reset();
  }
}
