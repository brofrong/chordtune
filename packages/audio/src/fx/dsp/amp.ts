import type { FxParams } from "../modules";
import { Biquad } from "./biquad";
import { Effect, type EffectContext } from "./effect";
import { Ramp, SLICE, smoothing, softClip } from "./math";
import { Oversampler } from "./oversampler";
import { DcBlocker, oversamplingFor, Stage, type StageSpec } from "./stage";
import { type StackParts, STACKS, ToneStack } from "./tone-stack";

type AmpVoice = {
  /**
   * The small capacitor over the gain pot lets the top around it: a shelf from this frequency
   * that is strongest with the gain down.
   */
  bright: readonly [hz: number, db: number];
  stages: readonly StageSpec[];
  /** Which stage the gain knob feeds, and its gain at 0 and 10. */
  driven: number;
  gain: readonly [min: number, max: number];
  /** `active` is a modern three-band equaliser instead of the passive network. */
  stack: StackParts | "active";
  /** After which stage it stands: early keeps the breakup clear, late shapes the dirt. */
  stackAfter: number;
  /** Push of the power tubes with the master in the middle. */
  power: number;
  /** How much the supply gives in under load, 0…1. */
  sag: number;
  oversampling: 4 | 8;
  level: number;
};

const VOICES: Record<FxParams<"amp">["voice"], AmpVoice> = {
  // Fender Twin: the tone network right after the first tube, lots of headroom.
  american: {
    bright: [1500, 3],
    stages: [
      { highpass: 30, lowpass: 14000, gain: 1.6, bias: 0.12, floor: 0.85 },
      { highpass: 45, lowpass: 12000, gain: 1, bias: 0.15, floor: 0.8 },
    ],
    driven: 1,
    gain: [0.35, 28],
    stack: STACKS.american,
    stackAfter: 0,
    power: 0.7,
    sag: 0.12,
    oversampling: 8,
    level: 0.5,
  },
  // Roland JC-120: transistors, clean until it clips hard.
  jazz: {
    bright: [2000, 0],
    stages: [
      { highpass: 25, lowpass: 16000, gain: 1, hard: true },
      { highpass: 25, lowpass: 14000, gain: 1, hard: true },
    ],
    driven: 1,
    gain: [0.4, 9],
    stack: "active",
    stackAfter: 0,
    power: 0.35,
    sag: 0,
    oversampling: 4,
    level: 0.8,
  },
  // Vox AC30: no negative feedback, breaks up early and gives in under a chord.
  chime: {
    bright: [1000, 5],
    stages: [
      { highpass: 60, lowpass: 14000, gain: 2.2, bias: 0.15, floor: 0.8 },
      { highpass: 80, lowpass: 12000, gain: 1, bias: 0.2, floor: 0.75 },
    ],
    driven: 1,
    gain: [0.5, 60],
    stack: STACKS.chime,
    stackAfter: 1,
    power: 1.3,
    sag: 0.25,
    oversampling: 8,
    level: 0.4,
  },
  // Marshall JCM800: three stages in a row, the network after them.
  british: {
    bright: [800, 9],
    stages: [
      { highpass: 90, lowpass: 12000, gain: 3.5, bias: 0.12, floor: 0.85 },
      { highpass: 130, lowpass: 9000, gain: 1, bias: 0.25, floor: 0.7 },
      { highpass: 60, lowpass: 9000, gain: 3, bias: 0.1, floor: 0.9 },
    ],
    driven: 1,
    gain: [0.12, 75],
    stack: STACKS.british,
    stackAfter: 2,
    power: 1,
    sag: 0.18,
    oversampling: 8,
    level: 0.4,
  },
  // Mesa Rectifier: four stages with the lows held back in front so palm mutes stay tight.
  highgain: {
    bright: [900, 4],
    stages: [
      { highpass: 140, lowpass: 11000, gain: 4, bias: 0.12, floor: 0.85 },
      { highpass: 160, lowpass: 7500, gain: 1, bias: 0.2, floor: 0.75 },
      { highpass: 100, lowpass: 7500, gain: 6, bias: -0.15, floor: 0.85 },
      { highpass: 60, lowpass: 7500, gain: 3, bias: 0.1, floor: 0.9 },
    ],
    driven: 1,
    gain: [0.1, 130],
    stack: STACKS.highgain,
    stackAfter: 3,
    power: 0.9,
    sag: 0.1,
    oversampling: 8,
    level: 0.4,
  },
  // Ampeg SVT: big clean lows, the push comes from the power tubes.
  bass: {
    bright: [2000, 0],
    stages: [
      { highpass: 18, lowpass: 9000, gain: 1.8, bias: 0.15, floor: 0.8 },
      { highpass: 22, lowpass: 8000, gain: 1, bias: 0.2, floor: 0.75 },
    ],
    driven: 1,
    gain: [0.35, 40],
    stack: "active",
    stackAfter: 0,
    power: 0.8,
    sag: 0.15,
    oversampling: 8,
    level: 0.5,
  },
};

const SAG_ATTACK_SEC = 0.012;
const SAG_RELEASE_SEC = 0.14;

/** Three bands with their own knobs, for amps without the passive network. */
class ActiveStack {
  private readonly low: Biquad;
  private readonly middle: Biquad;
  private readonly high: Biquad;

  constructor(
    rate: number,
    private readonly bassAmp: boolean,
  ) {
    this.low = new Biquad(rate);
    this.middle = new Biquad(rate);
    this.high = new Biquad(rate);
  }

  set(bass: number, middle: number, treble: number) {
    this.low.lowShelf(this.bassAmp ? 90 : 160, (bass - 0.5) * 24);
    this.middle.peak(this.bassAmp ? 700 : 550, 0.7, (middle - 0.5) * 22);
    // Solid-state cleans are known for their glass: noon is already bright.
    this.high.highShelf(
      this.bassAmp ? 2500 : 1800,
      (treble - 0.5) * 24 + (this.bassAmp ? 0 : 5),
    );
  }

  run(samples: Float64Array, length: number) {
    this.low.run(samples, length);
    this.middle.run(samples, length);
    this.high.run(samples, length);
  }

  reset() {
    this.low.reset();
    this.middle.reset();
    this.high.reset();
  }
}

class AmpChannel {
  readonly oversampler: Oversampler;
  readonly stages: Stage[];
  readonly stack: ToneStack | ActiveStack;
  readonly bright: Biquad;
  readonly presence: Biquad;
  readonly dc: DcBlocker;
  load = 0;
  give = 1;

  constructor(voice: AmpVoice, isBass: boolean, sampleRate: number) {
    this.oversampler = new Oversampler(
      oversamplingFor(voice.oversampling, sampleRate),
    );
    const rate = sampleRate * this.oversampler.factor;
    this.stages = voice.stages.map((spec) => new Stage(spec, rate));
    this.stack =
      voice.stack === "active"
        ? new ActiveStack(rate, isBass)
        : new ToneStack(voice.stack, rate);
    this.bright = new Biquad(sampleRate);
    this.presence = new Biquad(sampleRate);
    this.dc = new DcBlocker(sampleRate);
  }

  reset() {
    this.oversampler.reset();
    for (const stage of this.stages) stage.reset();
    this.stack.reset();
    this.bright.reset();
    this.presence.reset();
    this.dc.reset();
    this.load = 0;
    this.give = 1;
  }
}

/** Preamp tubes, tone network and power section at a raised rate, without the speaker. */
export class AmpEffect extends Effect<"amp"> {
  private readonly voice: AmpVoice;
  private readonly channels: AmpChannel[];
  private readonly attack: number;
  private readonly release: number;
  private gain = 0;
  private power = 0;
  private level = 0;
  private readonly gainRamp = new Ramp();
  private readonly powerRamp = new Ramp();
  private readonly levelRamp = new Ramp();

  constructor(params: FxParams<"amp">, context: EffectContext) {
    super("amp", params, context);
    this.voice = VOICES[this.choices.voice];
    this.channels = [0, 1].map(
      () =>
        new AmpChannel(
          this.voice,
          this.choices.voice === "bass",
          context.sampleRate,
        ),
    );
    this.attack = smoothing(SAG_ATTACK_SEC, context.sampleRate / SLICE);
    this.release = smoothing(SAG_RELEASE_SEC, context.sampleRate / SLICE);
  }

  protected update() {
    const { gain, bass, middle, treble, presence, master } = this.knobs;
    const [min, max] = this.voice.gain;
    this.gain = min * (max / min) ** (gain.value / 10);
    const push = 10 ** ((master.value - 5) * 0.12);
    this.power = this.voice.power * push;
    // The master is for saturation; of the loudness it brings only a third stays.
    this.level =
      (this.voice.level * push ** 0.33) / softClip(this.power * 0.8) || 0;
    const [brightHz, brightDb] = this.voice.bright;
    for (const channel of this.channels) {
      channel.bright.highShelf(brightHz, brightDb * (1 - gain.value / 14));
      channel.stack.set(bass.value / 10, middle.value / 10, treble.value / 10);
      channel.presence.highShelf(3000, (presence.value - 5) * 1.6);
    }
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    const gain = this.gainRamp.from(this.gain, length);
    const power = this.powerRamp.from(this.power, length);
    const level = this.levelRamp.from(this.level, length);
    this.amplify(this.channels[0], left, length, gain, power, level);
    if (right) {
      this.amplify(this.channels[1], right, length, gain, power, level);
    }
  }

  private amplify(
    channel: AmpChannel,
    samples: Float32Array,
    length: number,
    gain: number,
    power: number,
    level: number,
  ) {
    const { voice } = this;
    channel.bright.run(samples, length);
    const n = channel.oversampler.up(samples, length);
    const { buffer } = channel.oversampler;
    for (let s = 0; s < channel.stages.length; s++) {
      const stage = channel.stages[s];
      const own = stage.spec.gain;
      if (s === voice.driven) {
        stage.run(buffer, n, own * gain, own * this.gain);
      } else {
        stage.run(buffer, n, own, own);
      }
      if (s === voice.stackAfter) {
        channel.stack.run(buffer, n);
      }
    }

    // Loud playing pulls the supply down: the attack stands out, then the note swells back.
    const wasGiving = channel.give;
    channel.give = 1 - voice.sag * channel.load;
    let drive = power * wasGiving;
    const driveStep = (this.power * channel.give - drive) / n;
    level *= wasGiving;
    const levelStep = (this.level * channel.give - level) / n;
    let load = 0;
    for (let i = 0; i < n; i++) {
      drive += driveStep;
      level += levelStep;
      const y = softClip(buffer[i] * drive);
      load += Math.abs(y);
      buffer[i] = y * level;
    }
    load /= n;
    channel.load +=
      (load - channel.load) *
      (load > channel.load ? this.attack : this.release);

    channel.oversampler.down(samples, length);
    channel.presence.run(samples, length);
    channel.dc.run(samples, length);
  }

  reset() {
    for (const channel of this.channels) channel.reset();
    this.gainRamp.reset();
    this.powerRamp.reset();
    this.levelRamp.reset();
  }
}
