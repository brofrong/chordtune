import type { FxParams } from "../modules";
import { Biquad } from "./biquad";
import { cabImpulse } from "./cab-ir";
import { Convolver } from "./convolver";
import { Effect, type EffectContext } from "./effect";
import { dbToGain, Ramp } from "./math";

/** Speaker, box and microphone. `user` without a loaded response passes for `direct`. */
export class CabinetEffect extends Effect<"cabinet"> {
  private readonly convolver: Convolver;
  private readonly tone: Biquad;
  private readonly low: Biquad;
  private readonly high: Biquad;
  private level = 0;
  private readonly ramp = new Ramp();

  constructor(params: FxParams<"cabinet">, context: EffectContext) {
    super("cabinet", params, context);
    const { sampleRate, impulse } = context;
    const { cab } = this.choices;
    this.convolver = new Convolver(
      cab === "user"
        ? (impulse ?? cabImpulse("direct", sampleRate))
        : cabImpulse(cab, sampleRate),
    );
    this.tone = new Biquad(sampleRate);
    this.low = new Biquad(sampleRate);
    this.high = new Biquad(sampleRate);
  }

  protected update() {
    const { mic, lowCut, highCut, level } = this.knobs;
    this.tone.highShelf(2200, (mic.value - 50) * 0.16);
    this.low.highpass(lowCut.value);
    this.high.lowpass(highCut.value);
    this.level = dbToGain(level.value);
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    this.convolver.process(left, right, length);
    const level = this.ramp.from(this.level, length);
    this.filter(left, length, 0, !right, level);
    if (right) this.filter(right, length, 1, true, level);
  }

  private filter(
    samples: Float32Array,
    length: number,
    channel: 0 | 1,
    last: boolean,
    level: number,
  ) {
    this.tone.run(samples, length, channel, last);
    this.low.run(samples, length, channel, last);
    this.high.run(samples, length, channel, last);
    for (let i = 0; i < length; i++) {
      level += this.ramp.step;
      samples[i] *= level;
    }
  }

  reset() {
    this.convolver.reset();
    this.tone.reset();
    this.low.reset();
    this.high.reset();
    this.ramp.reset();
  }
}
